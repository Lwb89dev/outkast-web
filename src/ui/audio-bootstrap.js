// Keeps the audio player (src/ui/audio-player.js) and wavesurfer.js out of the startup bundle. The player module is
// fetched as soon as an audio attachment is on the page, so it is normally ready before the first press of play and
// playback can start inside the click itself (Safari drops the user gesture across an await). If someone is quicker
// than the download, the press is replayed once the module has arrived.
let loaded = false;
let loading = null;

function load() {
  return (loading ||= import("./audio-player.js").then(({ initAudioPlayers }) => {
    initAudioPlayers();
    loaded = true;
  }));
}

export function initAudioBootstrap() {
  if (document.querySelector("[data-audio-player]")) load();
  else if (globalThis.MutationObserver && document.body) {
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (!document.querySelector("[data-audio-player]")) return;
        observer.disconnect();
        load();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  document.addEventListener("click", (event) => {
    if (loaded) return;
    const control = event.target.closest?.("[data-audio-toggle], [data-audio-rate]");
    if (!control) return;
    event.preventDefault();
    event.stopPropagation();
    load().then(() => control.isConnected && control.click()).catch(() => {});
  });
}
