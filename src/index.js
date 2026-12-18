import { onRequest as handleMacCMS } from "../functions/api/maccms.js";
import { handleVideoSources } from "../functions/api/video-sources.js";
import { externalVideos, safeExternalUrl } from './external-video.js';
import { catalogResponse } from './catalog.js';
import { moderationResponse } from './moderation.js';
const json = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const html = (body, status=200) => new Response(body,{status,headers:{"content-type":"text/html; charset=utf-8","x-content-type-options":"nosniff"}});
const id = () => crypto.randomUUID();
const esc = (s="") => String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function admin(request, env) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i,"") || new URL(request.url).searchParams.get("token");
  return Boolean(env.ADMIN_TOKEN && token && token === env.ADMIN_TOKEN);
}
async function log(env, user, content, reply) {
  await env.DB.prepare("INSERT INTO logs (telegram_user_id,user_name,content,reply) VALUES (?,?,?,?)")
    .bind(String(user?.id || ""), user?.first_name || "Telegram user", String(content).slice(0,4000), String(reply||"").slice(0,4000)).run();
}
async function askGemini(prompt, env) {
  if (!env.GEMINI_API_KEY) return "AI chưa được cấu hình.";
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key="+encodeURIComponent(env.GEMINI_API_KEY), {
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({contents:[{parts:[{text:prompt}]}]})
  });
  if (!r.ok) throw new Error("Gemini request failed: "+r.status);
  const data=await r.json();
  return data.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("") || "Không có phản hồi.";
}
async function telegram(method, env, payload) {
  if (!env.BOT_TOKEN) throw new Error("BOT_TOKEN is not configured");
  const r=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
  const data=await r.json();
  if(!data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}
async function saveUrl(url, user, env) {
  const videoId=id();
  await env.DB.prepare("INSERT INTO videos (id,title,source_type,external_url,moderation_status) VALUES (?,?,?,?,?)")
    .bind(videoId,"Link từ "+(user?.first_name||"Telegram"),"url",url,"pending").run();
  return new URL("/watch/"+videoId, env.PUBLIC_BASE_URL || "https://"+new URL("https://"+(env.PREVIEW_HOST||"")).host).toString();
}
async function handleTelegram(update, env, webhookUrl) {
  const msg=update.message;
  if(!msg) return;
  const user=msg.from||{};
  const text=msg.text||msg.caption||"";
  let reply="";
  if(text.startsWith("/start")) {
    reply="AI Bot đã sẵn sàng. Gửi câu hỏi, URL hoặc video (tối đa 20 MB).";
  } else if(msg.video) {
    const v=msg.video;
    const meta=await telegram("getFile",env,{file_id:v.file_id});
    const fileUrl="https://api.telegram.org/file/bot"+env.BOT_TOKEN+"/"+meta.file_path;
    const download=await fetch(fileUrl);
    if(!download.ok) throw new Error("Không tải được video từ Telegram");
    const bytes=await download.arrayBuffer();
    const limit=Number(env.MAX_UPLOAD_BYTES||20971520);
    if(bytes.byteLength>limit) throw new Error("Video vượt giới hạn upload Preview");
    const videoId=id(), key="videos/"+videoId;
    await env.VIDEOS.put(key,bytes,{httpMetadata:{contentType:v.mime_type||"video/mp4"}});
    await env.DB.prepare("INSERT INTO videos (id,title,source_type,object_key,telegram_file_id,content_type,size_bytes,moderation_status) VALUES (?,?,?,?,?,?,?,?)")
      .bind(videoId,msg.caption||"Video từ "+(user.first_name||"Telegram"),"telegram",key,v.file_id,v.mime_type||"video/mp4",bytes.byteLength,"pending").run();
    const base=(env.PUBLIC_BASE_URL||new URL(webhookUrl).origin).replace(/\/+$/, "");
    reply="Đã lưu video: "+base+"/watch/"+videoId;
  } else if (text) {
    const match=text.match(/https?:\/\/[^\s<>"']+/i);
    const entities=msg.text ? msg.entities : msg.caption_entities;
    // Telegram entity offsets and lengths use the same UTF-16 units as JS strings.
    const entity=match && Array.isArray(entities) && entities.find(item =>
      item?.type==="url" && item.offset===match.index && Number.isInteger(item.length)
      && item.length>0 && item.length<=text.length-item.offset);
    const candidate=entity ? text.slice(entity.offset,entity.offset+entity.length)
      : match?.[0].replace(/[),.;!?]+$/, "");
    const sourceUrl=candidate ? safeExternalUrl(candidate) : null;
    if(sourceUrl) {
      const videoId=id();
      await env.DB.prepare("INSERT INTO videos (id,title,source_type,external_url,moderation_status) VALUES (?,?,?,?,?)")
        .bind(videoId,"Link từ "+(user.first_name||"Telegram"),"url",sourceUrl,"pending").run();
      const base=(env.PUBLIC_BASE_URL||new URL(webhookUrl).origin).replace(/\/+$/, "");
      reply="Đã lưu liên kết. Trang xem: "+base+"/watch/"+videoId;
      const streams=await externalVideos(sourceUrl);
      if(streams.length) reply+="\nURL phát: "+streams[0].url;
    } else if(match) reply="URL không hợp lệ. Hãy gửi liên kết HTTP hoặc HTTPS không chứa thông tin đăng nhập.";
    else reply=await askGemini(text,env);
  } else return;
  await telegram("sendMessage",env,{chat_id:msg.chat.id,text:reply});
  await log(env,user,text,reply);
}
function publicPreview() {
 return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="theme-color" content="#101820"><title>HGXXX — Video công khai</title><style>
 *{box-sizing:border-box}body{margin:0;background:#101820;color:#f3f6f4;font:16px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{max-width:1080px;margin:auto;padding:24px 20px 64px}header{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:8px 0 20px;border-bottom:1px solid #34414a}.brand{font-size:18px;font-weight:750;letter-spacing:.08em}.preview-label{font:12px/1.4 ui-monospace,monospace;color:#40c4aa;border:1px solid #40c4aa;padding:6px 10px;border-radius:999px}.hero{padding:48px 0 24px;max-width:760px}h1{font-size:clamp(34px,6vw,58px);line-height:1.04;letter-spacing:-.04em;margin:0 0 18px}.muted{color:#a9b7b4}a{color:#80dfce}.catalog{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:16px}.card{overflow:hidden;border:1px solid #34414a;border-radius:12px;background:#15212a}.poster{width:100%;aspect-ratio:16/9;object-fit:cover;background:#25343b;display:block}.card-body{padding:16px}.card h3{font-size:18px;margin:0 0 8px;overflow-wrap:anywhere}.card p{margin:0 0 14px}.card button{width:100%;border:0;border-radius:6px;padding:12px;background:#40c4aa;color:#101820;font:inherit;font-weight:700;cursor:pointer}.player{margin-top:24px}.player video{display:block;width:100%;max-height:70vh;background:#000}.player[hidden]{display:none}footer{margin-top:36px;border-top:1px solid #34414a;padding-top:18px;color:#a9b7b4;font-size:14px}@media(max-width:720px){main{padding:18px 16px 40px}.hero{padding:40px 0 20px}.catalog{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:420px){.catalog{grid-template-columns:1fr}}
 </style><script defer src="/vendor/hls.min.js"></script><script defer src="/home.js"></script></head><body><main><header><div class="brand">HGXXX</div><span class="preview-label">PREVIEW</span></header><section class="hero"><h1>Khám phá video.</h1><p class="muted">Xem các video đã được duyệt công khai.</p></section><section id="watch" class="player" hidden aria-labelledby="watch-title"><h2 id="watch-title">Trình phát</h2><video id="video" controls playsinline preload="metadata"></video><p id="player-status" class="muted" role="status"></p></section><section aria-labelledby="demo-title"><h2 id="demo-title">Video thử nghiệm</h2><div class="catalog"><article class="card"><img class="poster" src="https://media.w3.org/2010/05/bunny/poster.png" alt="Cảnh trong phim Big Buck Bunny" loading="lazy" referrerpolicy="no-referrer"><div class="card-body"><h3>Big Buck Bunny — trailer</h3><p class="muted">Phim hoạt hình · nội dung thử nghiệm</p><button id="play-demo" type="button">Xem video</button><p class="muted">© 2008 Blender Foundation / <a href="https://peach.blender.org/">Big Buck Bunny</a> · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></p></div></article></div></section><section aria-labelledby="catalog-title"><h2 id="catalog-title">Video mới</h2><p id="catalog-status" class="muted" role="status">Đang tải video…</p><div id="catalog" class="catalog"></div></section><footer>HGXXX Preview</footer></main></body></html>`;
}
function dashboard() {
 return `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AI Bot Control</title><script>window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments);};</script><script defer src="/_vercel/insights/script.js"></script><style>
 *{box-sizing:border-box}body{margin:0;background:#08090b;color:#f5f5f5;font:14px system-ui}main{max-width:760px;margin:auto;padding:24px 16px}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #292b30;padding:12px 0 20px}h1{font-size:21px;margin:0}small,.muted{color:#8d929c}.panel{border:1px solid #303238;padding:16px;margin-top:16px}input,button{width:100%;background:#0d0e11;color:#fff;border:1px solid #454851;border-radius:0;padding:12px;margin-top:8px}button{cursor:pointer;background:#fff;color:#000;font-weight:650}.item{padding:12px 0;border-bottom:1px solid #292b30;overflow-wrap:anywhere}.row{display:flex;gap:8px}.row button{width:auto}.danger{color:#ff7777;background:transparent}.stat{font-size:24px;font-weight:700}</style><main><header><h1>AI BOT / CONTROL</h1><small>PREVIEW ENVIRONMENT</small></header><section class="panel"><label>Admin token</label><input id="token" type="password" placeholder="Nhập ADMIN_TOKEN"><button onclick="load()">Kết nối Dashboard</button></section><section class="panel"><div class="row"><div><small>VIDEOS</small><div class="stat" id="count">—</div></div><div><small>BOT</small><div class="stat" id="bot">—</div></div></div></section><section class="panel"><h2>Video & URL</h2><div id="videos" class="muted">Chưa tải dữ liệu.</div></section><section class="panel"><h2>Nhật ký Telegram</h2><div id="logs" class="muted">Chưa tải dữ liệu.</div></section></main><script>
 const api=async(path,opts={})=>{const t=document.querySelector('#token').value;const r=await fetch(path,{...opts,headers:{'authorization':'Bearer '+t,...opts.headers}});if(!r.ok)throw Error((await r.text())||r.status);return r.json()};
 async function load(){try{const d=await api('/api/admin/overview');document.querySelector('#count').textContent=d.videos.length;document.querySelector('#bot').textContent=d.botConfigured?'CONFIGURED':'OFFLINE';document.querySelector('#videos').innerHTML=d.videos.map(v=>'<div class="item"><b>'+esc(v.title)+'</b><div class="muted">'+esc(v.source_type)+' · '+esc(v.created_at)+'</div><div class="row"><a href="/watch/'+encodeURIComponent(v.id)+'">Open</a><button class="danger" onclick="removeVideo(\''+esc(v.id)+'\')">Delete</button></div></div>').join('')||'Chưa có video';document.querySelector('#logs').innerHTML=d.logs.map(l=>'<div class="item"><b>'+esc(l.user_name)+'</b><div>'+esc(l.content)+'</div><small>'+esc(l.created_at)+'</small></div>').join('')||'Chưa có log'}catch(e){alert('Không thể tải dữ liệu: '+e.message)}}
 function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
 async function removeVideo(id){if(!confirm('Xóa video này?'))return;try{await api('/api/admin/videos/'+encodeURIComponent(id),{method:'DELETE'});load()}catch(e){alert(e.message)}}
 </script></html>`;
}
// A malformed or multipart range is ignored; a valid but unsatisfiable one is rejected.
function byteRange(value, size) {
 const match=/^bytes=(\d*)-(\d*)$/i.exec(value.trim());
 if(!match || (!match[1] && !match[2])) return null;
 const start=match[1] ? Number(match[1]) : null;
 const end=match[2] ? Number(match[2]) : null;
 if(start!==null && end!==null && start>end) return null;
 if(size===0 || (start!==null && start>=size) || (start===null && end===0)) return false;
 const offset=start===null ? Math.max(0,size-end) : start;
 const last=start===null || end===null ? size-1 : Math.min(end,size-1);
 return {offset,length:last-offset+1};
}
function matchesIfRange(value, object) {
 if(!value) return true;
 if(value.startsWith('"')) return value===object.httpEtag;
 const date=Date.parse(value);
 return Number.isFinite(date) && object.uploaded && Math.floor(object.uploaded.getTime()/1000)<=Math.floor(date/1000);
}
async function media(request, id, env) {
 const v=await env.DB.prepare("SELECT object_key,content_type,moderation_status FROM videos WHERE id=?").bind(id).first();
 if(!v?.object_key || v.moderation_status !== "approved") return new Response("Not found",{status:404});
 const rangeHeader=request.method==="GET" && request.headers.get("range");
 let object, range=null;
 if(rangeHeader || request.method==="HEAD") {
   object=await env.VIDEOS.head(v.object_key);
   if(!object) return new Response("Not found",{status:404});
   if(rangeHeader && matchesIfRange(request.headers.get("if-range"),object)) range=byteRange(rangeHeader,object.size);
   if(range===false) return new Response(null,{status:416,headers:{"content-range":"bytes */"+object.size,"accept-ranges":"bytes"}});
 }
 if(request.method!=="HEAD") {
   if(range) {
     const metadata=object;
     object=await env.VIDEOS.get(v.object_key,{range,onlyIf:{etagMatches:metadata.etag}});
     // If the object changed between head and get, return its full current representation.
     if(object && !object.body) { range=null; object=await env.VIDEOS.get(v.object_key); }
   } else object=await env.VIDEOS.get(v.object_key);
   if(!object) return new Response("Not found",{status:404});
 }
 const headers=new Headers({"content-type":v.content_type||"video/mp4","cache-control":"public, max-age=3600","accept-ranges":"bytes"});
 if(object.httpEtag) headers.set("etag",object.httpEtag);
 if(object.uploaded) headers.set("last-modified",object.uploaded.toUTCString());
 if(range) {
   headers.set("content-range",`bytes ${range.offset}-${range.offset+range.length-1}/${object.size}`);
   headers.set("content-length",String(range.length));
 } else if(object.size!==undefined) headers.set("content-length",String(object.size));
 return new Response(request.method==="HEAD"?null:object.body,{status:range?206:200,headers});
}
async function watch(id, env) {
 const v=await env.DB.prepare("SELECT * FROM videos WHERE id=?").bind(id).first();
 if(!v || v.moderation_status !== "approved") return html("<h1>Không tìm thấy video</h1>",404);
 const source=v.object_key?null:safeExternalUrl(v.external_url);
 const videos=v.object_key?[{url:"/media/"+encodeURIComponent(id),hls:false}]:await externalVideos(source);
 const player=videos.map(video=>video.hls
   ? '<video controls playsinline preload="metadata" style="width:100%;background:#000" data-hls="'+esc(video.url)+'"></video><p hidden>Không thể phát video. Hãy thử mở tại nguồn.</p>'
   : '<video controls playsinline preload="metadata" style="width:100%;background:#000" src="'+esc(video.url)+'"></video>').join('');
 const link=source?'<p><a href="'+esc(source)+'" rel="noopener noreferrer">Mở video tại nguồn</a></p>':'';
 const analyticsScript='<script>window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments);};</script><script defer src="/_vercel/insights/script.js"></script>';
 const scripts=(videos.some(video=>video.hls)?'<script defer src="/vendor/hls.min.js"></script><script defer src="/player.js"></script>':'')+analyticsScript;
 return html(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(v.title)}</title><style>body{background:#090a0c;color:#eee;font:16px system-ui;margin:0;padding:24px}main{max-width:760px;margin:auto}video{margin-top:24px}a{color:#aaa}</style><main><a href="/">AI BOT</a><h1>${esc(v.title)}</h1>${player}${link}</main>${scripts}</html>`);
}
function reviewDashboard() {
 return `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>HGXXX · Review Queue</title><style>
 *{box-sizing:border-box}body{margin:0;background:#08090b;color:#f5f5f5;font:14px system-ui}main{max-width:760px;margin:auto;padding:22px 16px 48px}header{padding:12px 0 18px;border-bottom:1px solid #303238}h1{font-size:20px;margin:0}h2{font-size:16px;margin:0 0 12px}.muted,small{color:#9ba0aa}.panel{border:1px solid #303238;padding:14px;margin-top:14px}input,select,textarea,button{width:100%;border:1px solid #555b65;border-radius:0;background:#0d0e11;color:#fff;padding:11px;font:inherit;margin-top:8px}button{background:#fff;color:#000;font-weight:700;cursor:pointer}.actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}.actions .reject{background:#0d0e11;color:#fff}.item{display:flex;gap:10px;align-items:flex-start;padding:12px 0;border-bottom:1px solid #292b30}.item input{width:18px;min-width:18px;margin:3px 0}.item strong{display:block;overflow-wrap:anywhere}.meta{font-size:12px;color:#9ba0aa;margin-top:4px}.status{min-height:22px;margin-top:10px;color:#b9c3cc}button:disabled{opacity:.45;cursor:not-allowed}
 </style><main><header><h1>HGXXX / VIDEO REVIEW</h1><small>PREVIEW · BULK REVIEW</small></header><section class="panel"><h2>Admin authentication</h2><input id="token" type="password" autocomplete="off" placeholder="ADMIN_TOKEN"><button id="connect">Kết nối hàng đợi</button><p class="muted">Token chỉ giữ trong bộ nhớ trang hiện tại.</p></section><section class="panel"><h2>Hàng đợi chờ duyệt</h2><div class="actions"><button id="refresh">Làm mới</button><button id="selectAll">Chọn tất cả trang</button></div><p id="summary" class="muted">Chưa tải dữ liệu.</p><div id="items"></div><label for="reason">Lý do / ghi chú kiểm duyệt</label><textarea id="reason" rows="3" maxlength="1000" placeholder="Nhập lý do bắt buộc"></textarea><div class="actions"><button id="approve">Duyệt các mục đã chọn</button><button id="reject" class="reject">Từ chối các mục đã chọn</button></div><p id="status" class="status" role="status"></p></section></main><script>
 let token='',items=[],selected=new Set();
 const $=id=>document.getElementById(id);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function api(path,options={}){const r=await fetch(path,{...options,headers:{authorization:'Bearer '+token,'content-type':'application/json',...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||('HTTP '+r.status));return d}
 function render(){ $('summary').textContent=items.length+' mục đang chờ duyệt · đã chọn '+selected.size;
  $('items').innerHTML=items.map(v=>'<label class="item"><input type="checkbox" data-id="'+esc(v.id)+'" '+(selected.has(v.id)?'checked':'')+'><span><strong>'+esc(v.title||'Không có tiêu đề')+'</strong><span class="meta">'+esc(v.provider)+' · '+esc(v.category||'Chưa phân loại')+' · '+esc(v.status)+'</span></span></label>').join('')||'<p class="muted">Không có mục chờ duyệt.</p>';
  $('approve').disabled=!selected.size;$('reject').disabled=!selected.size;
 }
 async function load(){try{const d=await api('/api/admin/video-sources?status=pending_review');items=(d.items||[]).slice(0,50);selected=new Set([...selected].filter(id=>items.some(v=>v.id===id)));render();$('status').textContent='Đã tải hàng đợi.'}catch(e){$('status').textContent='Lỗi: '+e.message}}
 $('connect').onclick=()=>{token=$('token').value.trim();if(!token){$('status').textContent='Cần ADMIN_TOKEN.';return}load()};
 $('refresh').onclick=load;
 $('selectAll').onclick=()=>{selected=selected.size===items.length?new Set():new Set(items.map(v=>v.id));render()};
 $('items').addEventListener('change',e=>{const id=e.target.dataset.id;if(!id)return;e.target.checked?selected.add(id):selected.delete(id);render()});
 async function submit(action){const ids=[...selected],reason=$('reason').value.trim();if(!ids.length||!reason){$('status').textContent='Chọn video và nhập lý do trước khi thực hiện.';return}if(!confirm((action==='approve'?'Duyệt':'Từ chối')+' '+ids.length+' video đã chọn?'))return;
  $('approve').disabled=$('reject').disabled=true;$('status').textContent='Đang xử lý…';
  try{const d=await api('/api/admin/video-sources/review-bulk',{method:'POST',body:JSON.stringify({action,reason,source_ids:ids.slice(0,50)})});$('status').textContent='Đã xử lý '+d.applied+' mục.';selected.clear();await load()}catch(e){$('status').textContent='Không thay đổi hàng đợi: '+e.message;render()}
 }
 $('approve').onclick=()=>submit('approve');$('reject').onclick=()=>submit('reject');
 </script></html>`;
}
export default {
 async fetch(request,env) {
  const url=new URL(request.url), path=url.pathname;
  if (path === "/api/maccms" && request.method === "GET") return handleMacCMS({ request, env: { ...env, DB: env.RIGHTS_DB } });
  // KinoStream compatibility adapter; authoritative handler retains auth, audit and evidence checks.
  const kinoReview = path.match(/^\/api\/admin\/videos\/([^/]+)\/status$/);
  if (kinoReview && request.method === "PATCH") {
    if (!env.RIGHTS_DB) return json({ error: "database_unavailable" }, 503);
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    const status = String(body?.status || "");
    const reason = String(body?.reason || "").trim();
    if (!["approved", "rejected"].includes(status) || !reason) {
      return json({ error: "status_and_reason_required" }, 400);
    }
    const target = new URL(request.url);
    target.pathname = "/api/admin/video-sources/" + kinoReview[1] + "/review";
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    const adapted = new Request(target, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ action: status === "approved" ? "approve" : "reject", reason }),
    });
    return handleVideoSources({ request: adapted, env: { ...env, DB: env.RIGHTS_DB } });
  }
  // Preview-only, read-only diagnostic. Invoke the authoritative handler directly; do not self-fetch this Worker.
  if (path === "/api/admin/diagnostics/video-sources" && request.method === "GET") {
    if (env.APP_ENV !== "preview") return json({ error: "not_found" }, 404);
    const authorization = request.headers.get("authorization") || "";
    const supplied = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
    if (!env.ADMIN_TOKEN || supplied !== env.ADMIN_TOKEN) return json({ error: "unauthorized" }, 401);
    try {
      const internalRequest = new Request(new URL("/api/admin/video-sources", url.origin), {
        method: "GET", headers: { "authorization": "Bearer " + env.ADMIN_TOKEN, "accept": "application/json" }
      });
      const upstream = await handleVideoSources({ request: internalRequest, env: { ...env, DB: env.RIGHTS_DB } });
      let payload = {};
      try { payload = await upstream.json(); } catch { payload = {}; }
      if (!upstream.ok) return json({ status: upstream.status, ok: false, count: 0, items: [] }, upstream.status);
      const rows = Array.isArray(payload.items) ? payload.items : [];
      const items = rows.map(row => ({
        id: row.id ?? null,
        provider: row.provider ?? null,
        title: row.title ?? null,
        category: row.category ?? null,
        status: row.status ?? null,
        created_at: row.created_at ?? null,
        updated_at: row.updated_at ?? null
      }));
      return json({ status: upstream.status, ok: true, count: items.length, items });
    } catch {
      return json({ status: 502, ok: false, count: 0, items: [] }, 502);
    }
  }
  if (path.startsWith("/api/admin/video-sources") || path === "/api/video-catalog" || /^\/api\/video-sources\/[^/]+\/playback$/.test(path)) return handleVideoSources({ request, env: { ...env, DB: env.RIGHTS_DB } });
  if(request.method==="GET" && path==="/admin/review") return env.APP_ENV==="preview" ? html(reviewDashboard()) : new Response("Not found",{status:404});
  if(request.method==="GET" && path==="/api/health") return json({ok:true,service:"ai-bot",environment:env.APP_ENV||"unknown"});
  if(request.method==="GET" && path==="/api/catalog") return catalogResponse(request,env);
  if(path==="/api/admin/videos" && request.method==="GET") return moderationResponse(request,env);
  if(path.startsWith("/api/admin/videos/") && path.endsWith("/status") && request.method==="PATCH") return moderationResponse(request,env);
  if(request.method==="POST" && path==="/api/telegram/webhook") {
    if(env.TELEGRAM_WEBHOOK_SECRET && request.headers.get("x-telegram-bot-api-secret-token")!==env.TELEGRAM_WEBHOOK_SECRET) return json({error:"unauthorized"},401);
    try {await handleTelegram(await request.json(),env,request.url);return json({ok:true});} catch(e){return json({error:"webhook_failed"},500);}
  }
  if(request.method==="GET" && path==="/api/admin/overview") {
    if(!await admin(request,env)) return json({error:"unauthorized"},401);
    const [videos,logs]=await Promise.all([env.DB.prepare("SELECT id,title,source_type,external_url,size_bytes,created_at FROM videos ORDER BY created_at DESC LIMIT 100").all(),env.DB.prepare("SELECT user_name,content,reply,created_at FROM logs ORDER BY id DESC LIMIT 50").all()]);
    return json({videos:videos.results||[],logs:logs.results||[],botConfigured:Boolean(env.BOT_TOKEN)});
  }
  if(path.startsWith("/api/admin/videos/") && path.endsWith("/status") && request.method==="PATCH") return moderationResponse(request,env);
  if(path.startsWith("/api/admin/videos/") && request.method==="DELETE") {
    if(!await admin(request,env)) return json({error:"unauthorized"},401);
    const videoId=decodeURIComponent(path.split("/").pop()), v=await env.DB.prepare("SELECT object_key FROM videos WHERE id=?").bind(videoId).first();
    if(!v) return json({error:"not_found"},404);
    if(v.object_key) await env.VIDEOS.delete(v.object_key);
    await env.DB.prepare("DELETE FROM videos WHERE id=?").bind(videoId).run();
    return json({ok:true});
  }
  if(path.startsWith("/media/") && (request.method==="GET" || request.method==="HEAD"))
    return media(request,decodeURIComponent(path.slice(7)),env);
  if(path.startsWith("/watch/") && request.method==="GET") return watch(decodeURIComponent(path.slice(7)),env);
  if(request.method==="GET" && path==="/") return html(publicPreview());
  if(request.method==="GET" && path==="/admin") return html(dashboard());
  return env.ASSETS.fetch(request);
 }
};
