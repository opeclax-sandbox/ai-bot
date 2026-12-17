for (const video of document.querySelectorAll('video[data-hls]')) {
  const source = video.dataset.hls;
  const error = video.nextElementSibling;
  const showError = () => { error.hidden = false; };
  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = source;
    video.addEventListener('error', showError);
  } else if (window.Hls?.isSupported()) {
    const player = new window.Hls();
    player.loadSource(source);
    player.attachMedia(video);
    player.on(window.Hls.Events.ERROR, (_event, details) => {
      if (details.fatal) { player.destroy(); showError(); }
    });
  } else showError();
}
