const catalog = document.querySelector('#catalog');
const catalogStatus = document.querySelector('#catalog-status');
const watch = document.querySelector('#watch');
const watchTitle = document.querySelector('#watch-title');
const video = document.querySelector('#video');
const playerStatus = document.querySelector('#player-status');
let hlsPlayer;
let selection = 0;

function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function resetPlayer() {
  hlsPlayer?.destroy();
  hlsPlayer = null;
  video.pause();
  video.removeAttribute('src');
  video.load();
}

async function openVideo(item, licensedSample = false) {
  const current = ++selection;
  resetPlayer();
  watch.hidden = false;
  watchTitle.textContent = item.title;
  playerStatus.textContent = 'Đang tải nguồn phát…';
  watch.scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    let source;
    if (licensedSample) {
      source = { stream_url: 'https://media.w3.org/2010/05/bunny/trailer.mp4', stream_type: 'mp4' };
    } else {
      const response = await fetch('/api/video-sources/' + encodeURIComponent(item.id) + '/playback', { cache: 'no-store' });
      if (!response.ok) throw new Error('playback unavailable');
      source = await response.json();
    }
    if (current !== selection) return;
    const url = httpsUrl(source.stream_url);
    if (!url) throw new Error('invalid stream URL');
    const isHls = /^(hls|m3u8)$/i.test(source.stream_type || '') || /\.m3u8$/i.test(new URL(url).pathname);
    if (isHls && !video.canPlayType('application/vnd.apple.mpegurl')) {
      if (!window.Hls?.isSupported()) throw new Error('HLS unsupported');
      hlsPlayer = new window.Hls();
      hlsPlayer.on(window.Hls.Events.ERROR, (_event, details) => {
        if (current === selection && details.fatal) playerStatus.textContent = 'Không thể phát video từ nguồn này.';
      });
      hlsPlayer.loadSource(url);
      hlsPlayer.attachMedia(video);
    } else {
      video.src = url;
    }
    playerStatus.textContent = 'Nhấn phát để xem video.';
    video.play().catch(() => {});
  } catch {
    if (current === selection) playerStatus.textContent = 'Không thể tải nguồn phát. Video có thể không còn được phép phát.';
  }
}

document.querySelector('#play-demo').addEventListener('click', () => {
  openVideo({ title: 'Big Buck Bunny — trailer' }, true);
});

video.addEventListener('error', () => {
  playerStatus.textContent = 'Không thể phát video từ nguồn này.';
});

function renderItem(item) {
  const card = document.createElement('article');
  card.className = 'card';
  const poster = httpsUrl(item.thumbnail_url);
  if (poster) {
    const image = document.createElement('img');
    image.className = 'poster';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.alt = '';
    image.src = poster;
    image.addEventListener('error', () => image.remove(), { once: true });
    card.append(image);
  }
  const body = document.createElement('div');
  body.className = 'card-body';
  const title = document.createElement('h3');
  title.textContent = item.title;
  const category = document.createElement('p');
  category.className = 'muted';
  category.textContent = item.category || 'Video';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Xem video';
  button.addEventListener('click', () => openVideo(item));
  body.append(title, category, button);
  card.append(body);
  return card;
}

async function loadCatalog() {
  try {
    const response = await fetch('/api/video-catalog', { cache: 'no-store' });
    if (!response.ok) throw new Error('catalog unavailable');
    const data = await response.json();
    if (!Array.isArray(data.items)) throw new Error('invalid catalog');
    catalog.replaceChildren(...data.items.map(renderItem));
    catalogStatus.textContent = data.items.length ? `${data.items.length} video` : 'Chưa có video được duyệt công khai.';
  } catch {
    catalogStatus.textContent = 'Không thể tải danh mục. Vui lòng thử lại sau.';
  }
}

loadCatalog();
