Dưới đây là trọn bộ khung code Python (FastAPI + python-telegram-bot + SQLite) gồm 3 phần chạy chung trong một project gọn nhẹ:
 * Telegram Bot: Nhận câu hỏi (gọi AI), nhận video trực tiếp (lưu file_id và tải bản local hoặc giữ link), nhận link URL.
 * Trang phát video (/watch/{id}): Trình phát web đơn giản cho người dùng bấm từ Telegram sang xem.
 * Trang quản lý bot (/admin): Xem danh sách video/link đã lưu, xóa mục, và xem nhật ký tin nhắn.
1. Cấu trúc thư mục
tele_video_bot/
├── .env                  # Lưu token bảo mật (không đẩy lên Git)
├── requirements.txt      # Các thư viện cần cài
├── database.py           # Khởi tạo & truy vấn SQLite
├── main.py               # FastAPI + Telegram Bot chạy song song
├── uploads/              # Thư mục lưu file video tải về từ Telegram (để web phát được)
└── templates/
    ├── admin.html        # Trang quản lý bot
    └── watch.html        # Trang phát video

2. Cài đặt môi trường
File requirements.txt:
fastapi
uvicorn
jinja2
python-dotenv
python-telegram-bot>=20.0
google-genai

Cài đặt bằng terminal:
pip install -r requirements.txt

File .env:
BOT_TOKEN=DAN_TOKEN_BOTFATHER_CUA_BAN_VAO_DAY
GEMINI_API_KEY=DAN_API_KEY_GEMINI_CUA_BAN_VAO_DAY
BASE_URL=http://127.0.0.1:8000

(Khi đưa lên server thật/VPS có tên miền, đổi BASE_URL thành [https://ten-mien-cua-ban.com](https://ten-mien-cua-ban.com).)
3. Cơ sở dữ liệu (database.py)
import sqlite3
from datetime import datetime

DB_PATH = "bot_data.db"


def init_db():
  with sqlite3.connect(DB_PATH) as conn:
    conn.execute("""
            CREATE TABLE IF NOT EXISTS videos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT,
                source_type TEXT,   -- 'telegram' hoặc 'url'
                file_id TEXT,       -- file_id của Telegram (nếu có)
                local_path TEXT,    -- đường dẫn file trên server (nếu có)
                external_url TEXT,  -- link web ngoài (nếu có)
                created_at TEXT
            )
        """)
    conn.execute("""
            CREATE TABLE IF NOT EXISTS logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_name TEXT,
                content TEXT,
                reply TEXT,
                created_at TEXT
            )
        """)
    conn.commit()


def add_video(title, source_type, file_id=None, local_path=None, external_url=None):
  with sqlite3.connect(DB_PATH) as conn:
    cur = conn.execute(
        """
            INSERT INTO videos (title, source_type, file_id, local_path, external_url, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            title,
            source_type,
            file_id,
            local_path,
            external_url,
            datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        ),
    )
    conn.commit()
    return cur.lastrowid


def get_videos():
  with sqlite3.connect(DB_PATH) as conn:
    conn.row_factory = sqlite3.Row
    return conn.execute("SELECT * FROM videos ORDER BY id DESC").fetchall()


def get_video(video_id: int):
  with sqlite3.connect(DB_PATH) as conn:
    conn.row_factory = sqlite3.Row
    return conn.execute(
        "SELECT * FROM videos WHERE id = ?", (video_id,)
    ).fetchone()


def delete_video(video_id: int):
  with sqlite3.connect(DB_PATH) as conn:
    conn.execute("DELETE FROM videos WHERE id = ?", (video_id,))
    conn.commit()


def add_log(user_name, content, reply):
  with sqlite3.connect(DB_PATH) as conn:
    conn.execute(
        """
            INSERT INTO logs (user_name, content, reply, created_at)
            VALUES (?, ?, ?, ?)
        """,
        (
            user_name,
            content,
            reply,
            datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        ),
    )
    conn.commit()


def get_logs():
  with sqlite3.connect(DB_PATH) as conn:
    conn.row_factory = sqlite3.Row
    return conn.execute(
        "SELECT * FROM logs ORDER BY id DESC LIMIT 50"
    ).fetchall()

4. Backend + Telegram Bot (main.py)
import asyncio
from contextlib import asynccontextmanager
import os
import re

from database import add_log, add_video, delete_video, get_logs, get_video, get_videos, init_db
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from google import genai
from telegram import Update
from telegram.ext import Application, CommandHandler, ContextTypes, MessageHandler, filters

load_dotenv()

BOT_TOKEN = os.getenv("BOT_TOKEN", "")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
BASE_URL = os.getenv("BASE_URL", "http://127.0.0.1:8000").rstrip("/")
UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

ai_client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None
URL_PATTERN = re.compile(r"https?://\S+")


# --- Xử lý AI ---
def ask_ai(prompt: str) -> str:
  if not ai_client:
    return "Chưa cấu hình GEMINI_API_KEY trong file .env."
  try:
    resp = ai_client.models.generate_content(
        model="gemini-2.5-flash",
        contents=prompt,
    )
    return resp.text or "Không có phản hồi."
  except Exception as e:
    return f"Lỗi gọi AI: {e}"


# --- Handlers cho Telegram Bot ---
async def start_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE):
  await update.message.reply_text(
      "Chào bạn! Gửi cho mình:\n"
      "- Câu hỏi bất kỳ để AI trả lời\n"
      "- Link video (URL)\n"
      "- File video trực tiếp (bot sẽ lưu & gửi link trang phát)"
  )


async def handle_video(update: Update, context: ContextTypes.DEFAULT_TYPE):
  msg = update.message
  video = msg.video
  user_name = msg.from_user.first_name or "User"

  # Tải file về server (Telegram Bot API giới hạn tải ~20MB với bot thường)
  tg_file = await context.bot.get_file(video.file_id)
  filename = f"{video.file_unique_id}.mp4"
  save_path = os.path.join(UPLOAD_DIR, filename)
  await tg_file.download_to_drive(save_path)

  title = msg.caption or f"Video từ {user_name}"
  vid_id = add_video(
      title=title,
      source_type="telegram",
      file_id=video.file_id,
      local_path=f"/uploads/{filename}",
  )
  watch_url = f"{BASE_URL}/watch/{vid_id}"
  reply = f"Đã lưu video!\nXem tại web: {watch_url}"
  await msg.reply_text(reply)
  add_log(user_name, f"[Video] {title}", reply)


async def handle_text(update: Update, context: ContextTypes.DEFAULT_TYPE):
  msg = update.message
  text = msg.text.strip()
  user_name = msg.from_user.first_name or "User"

  # Kiểm tra nếu tin nhắn chứa URL
  match = URL_PATTERN.search(text)
  if match:
    url = match.group(0)
    vid_id = add_video(
        title=f"Link từ {user_name}",
        source_type="url",
        external_url=url,
    )
    watch_url = f"{BASE_URL}/watch/{vid_id}"
    reply = f"Đã lưu link:\n{url}\nTrang xem/chuyển tiếp: {watch_url}"
    await msg.reply_text(reply)
    add_log(user_name, text, reply)
    return

  # Nếu là câu hỏi văn bản -> gọi AI
  reply = ask_ai(text)
  await msg.reply_text(reply)
  add_log(user_name, text, reply[:200])


# --- Khởi chạy FastAPI + Bot song song ---
tg_app: Application | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
  global tg_app
  init_db()
  if BOT_TOKEN:
    tg_app = Application.builder().token(BOT_TOKEN).build()
    tg_app.add_handler(CommandHandler("start", start_cmd))
    tg_app.add_handler(MessageHandler(filters.VIDEO, handle_video))
    tg_app.add_handler(
        MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text)
    )
    await tg_app.initialize()
    await tg_app.start()
    await tg_app.updater.start_polling()
  yield
  if tg_app:
    await tg_app.updater.stop()
    await tg_app.stop()
    await tg_app.shutdown()


app = FastAPI(lifespan=lifespan)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")
templates = Jinja2Templates(directory="templates")


# --- Routes Web ---
@app.get("/", response_class=HTMLResponse)
async def home():
  return RedirectResponse("/admin")


@app.get("/admin", response_class=HTMLResponse)
async def admin_page(request: Request):
  return templates.TemplateResponse(
      "admin.html",
      {"request": request, "videos": get_videos(), "logs": get_logs()},
  )


@app.post("/admin/delete/{video_id}")
async def remove_video(video_id: int):
  delete_video(video_id)
  return RedirectResponse("/admin", status_code=303)


@app.get("/watch/{video_id}", response_class=HTMLResponse)
async def watch_page(request: Request, video_id: int):
  video = get_video(video_id)
  return templates.TemplateResponse(
      "watch.html", {"request": request, "video": video}
  )

5. Giao diện Web
File templates/admin.html (Trang quản lý):
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Quản lý Telegram Bot</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 960px; margin: 24px auto; padding: 0 16px; background: #f8fafc; color: #0f172a; }
    h1, h2 { margin-top: 24px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
    th, td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; text-align: left; font-size: 14px; }
    th { background: #f1f5f9; }
    a { color: #2563eb; text-decoration: none; }
    button { background: #ef4444; color: #fff; border: none; padding: 6px 10px; border-radius: 6px; cursor: pointer; }
  </style>
</head>
<body>
  <h1>Quản lý Telegram Video Bot</h1>

  <h2>Danh sách Video & Link</h2>
  <table>
    <thead>
      <tr>
        <th>ID</th><th>Tiêu đề</th><th>Nguồn</th><th>Thời gian</th><th>Hành động</th>
      </tr>
    </thead>
    <tbody>
      {% for v in videos %}
      <tr>
        <td>{{ v.id }}</td>
        <td>{{ v.title }}</td>
        <td>{{ v.source_type }}</td>
        <td>{{ v.created_at }}</td>
        <td>
          <a href="/watch/{{ v.id }}" target="_blank">Mở trang phát</a> |
          <form action="/admin/delete/{{ v.id }}" method="post" style="display:inline;">
            <button type="submit">Xóa</button>
          </form>
        </td>
      </tr>
      {% else %}
      <tr><td colspan="5">Chưa có video/link nào. Hãy gửi thử cho bot!</td></tr>
      {% endfor %}
    </tbody>
  </table>

  <h2>Nhật ký chat gần đây</h2>
  <table>
    <thead>
      <tr><th>Người dùng</th><th>Nội dung gửi</th><th>Bot trả lời</th><th>Thời gian</th></tr>
    </thead>
    <tbody>
      {% for l in logs %}
      <tr>
        <td>{{ l.user_name }}</td>
        <td>{{ l.content }}</td>
        <td>{{ l.reply }}</td>
        <td>{{ l.created_at }}</td>
      </tr>
      {% endfor %}
    </tbody>
  </table>
</body>
</html>

File templates/watch.html (Trang phát video):
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>{{ video.title if video else 'Không tìm thấy video' }}</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 800px; margin: 32px auto; padding: 0 16px; background: #0f172a; color: #f8fafc; }
    video { width: 100%; border-radius: 10px; background: #000; margin-top: 16px; }
    a { color: #38bdf8; }
    .card { background: #1e293b; padding: 20px; border-radius: 10px; margin-top: 16px; }
  </style>
</head>
<body>
  <a href="/admin">&larr; Về trang quản lý</a>
  {% if not video %}
    <div class="card">Video không tồn tại hoặc đã bị xóa.</div>
  {% elif video.source_type == 'telegram' and video.local_path %}
    <h1>{{ video.title }}</h1>
    <video controls playsinline>
      <source src="{{ video.local_path }}" type="video/mp4">
      Trình duyệt không hỗ trợ thẻ video.
    </video>
  {% else %}
    <div class="card">
      <h1>{{ video.title }}</h1>
      <p>Nguồn bên ngoài (mở trực tiếp tại website gốc):</p>
      <p><a href="{{ video.external_url }}" target="_blank" rel="noopener">{{ video.external_url }}</a></p>
    </div>
  {% endif %}
</body>
</html>

6. Cách chạy thử
uvicorn main:app --reload

 * Mở [http://127.0.0.1:8000/admin](http://127.0.0.1:8000/admin) để xem trang quản lý.
 * Mở Telegram chat với bot của bạn → gửi thử 1 câu hỏi, 1 link web, hoặc 1 video ngắn (< 20MB theo giới hạn tải mặc định của Bot API).
 * Bấm vào link [http://127.0.0.1:8000/watch/1](http://127.0.0.1:8000/watch/1) mà bot gửi lại để xem trên trình phát web.
> Lưu ý khi đưa lên production:
>  * Thêm đăng nhập (Basic Auth hoặc session) cho đường dẫn /admin để người lạ không xóa được dữ liệu.
>  * Bot API tiêu chuẩn giới hạn tải file khoảng 20MB; nếu cần video lớn hơn, giữ file_id để phát trực tiếp trong Telegram hoặc triển khai Local Bot API Server riêng.
> 
Bạn muốn mình thêm đăng nhập bảo vệ trang /admin hay cách đưa code này lên VPS/hosting?
