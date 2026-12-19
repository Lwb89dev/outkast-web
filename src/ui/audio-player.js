// Audio player for note attachments, built on wavesurfer.js (BSD-3-Clause).
//
// content.js renders a static shell ([data-audio-player]); nothing is fetched and wavesurfer.js is not loaded until
// the person presses play. Playback always goes through a native <audio> element, so it streams with range requests
// and starts at once; the waveform is drawn afterwards from a separate download that is decoded at a low sample rate
// and reduced to a few hundred peaks. When that download is too large, blocked by CORS, or the browser cannot decode
// the format, the waveform stays a flat line and seeking still works.

const WAVEFORM_MAX_BYTES = 25 * 1024 * 1024;
const PEAK_COUNT = 480;
const RATES = [1, 1.25, 1.5, 2, 0.75];
const players = new Map(); // shell element -> controller
let libraryPromise = null;
let observer = null;

const loadLibrary = () => (libraryPromise ||= import("./wavesurfer-lib.js").then((m) => m.default));

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds % 60), m = Math.floor(seconds / 60) % 60, h = Math.floor(seconds / 3600);
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
}

function colors(shell) {
  const style = getComputedStyle(shell);
  return {
    waveColor: style.getPropertyValue("--audio-wave").trim() || "#6b6f76",
    progressColor: style.getPropertyValue("--audio-progress").trim() || "#ff6a3d",
  };
}

const flatPeaks = () => [new Float32Array(PEAK_COUNT).fill(0.035)];
// Draws peaks without a load(): wavesurfer's replacePeaks re-renders and leaves the media element and playback alone
// (load() would fetch the whole file and swap the playing source). setOptions only stores them, hence the fallback.
function drawPeaks(ws, peaks, duration) {
  if (!ws || !(duration > 0)) return;
  if (typeof ws.replacePeaks === "function" && ws.replacePeaks(peaks, duration) !== false) return;
  ws.setOptions({ peaks, duration });
}

// Reads at most `limit` bytes; resolves null when the file is larger, so a huge link never fills memory.
async function boundedDownload(url, limit, signal) {
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", redirect: "follow", signal });
  if (!response.ok || !response.body) return null;
  const declared = Number(response.headers.get("content-length"));
  if (declared > limit) {
    response.body.cancel().catch(() => {});
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

async function decodePeaks(buffer) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) return null;
  let context;
  // A low sample rate keeps a long track's decoded PCM small; not every engine accepts 3 kHz.
  for (const rate of [3000, 8000, 22050, 44100]) {
    try {
      context = new Offline(1, 1, rate);
      break;
    } catch {}
  }
  if (!context) return null;
  const audio = await new Promise((resolve, reject) => {
    const result = context.decodeAudioData(buffer, resolve, reject);
    if (result?.then) result.then(resolve, reject);
  });
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  const step = Math.max(1, Math.floor(audio.length / PEAK_COUNT));
  const peaks = new Float32Array(Math.min(PEAK_COUNT, Math.ceil(audio.length / step)));
  let max = 0;
  for (let p = 0; p < peaks.length; p++) {
    let peak = 0;
    const end = Math.min(audio.length, (p + 1) * step);
    for (const data of channels)
      for (let i = p * step; i < end; i++) {
        const v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
    peaks[p] = peak;
    if (peak > max) max = peak;
  }
  if (!max) return null;
  for (let p = 0; p < peaks.length; p++) peaks[p] = Math.max(0.035, peaks[p] / max);
  return { peaks: [peaks], duration: audio.duration };
}

function createController(shell) {
  const src = shell.dataset.src;
  const toggle = shell.querySelector("[data-audio-toggle]");
  const wave = shell.querySelector("[data-audio-wave]");
  const time = shell.querySelector("[data-audio-time]");
  const status = shell.querySelector("[data-audio-status]");
  const rateButton = shell.querySelector("[data-audio-rate]");
  const audio = document.createElement("audio");
  audio.preload = "metadata";
  audio.hidden = true;
  const abort = new AbortController();
  let ws = null, peaksDrawn = false, rateIndex = 0, failed = false, mounted = false;

  const duration = () => (Number.isFinite(audio.duration) ? audio.duration : 0);
  const renderTime = () => {
    const total = duration();
    time.textContent = total ? `${formatTime(audio.currentTime)} / ${formatTime(total)}` : formatTime(audio.currentTime);
    wave.setAttribute("aria-valuemax", String(Math.round(total)));
    wave.setAttribute("aria-valuenow", String(Math.round(audio.currentTime)));
    wave.setAttribute("aria-valuetext", `${formatTime(audio.currentTime)} di ${formatTime(total)}`);
  };
  // "Buffering" comes from the element's own events: `waiting` until `playing`, never guessed from readyState.
  let buffering = false;
  const renderState = (event) => {
    if (event?.type === "waiting" || event?.type === "play") buffering = audio.readyState < 3;
    if (event && ["playing", "canplay", "pause", "ended"].includes(event.type)) buffering = false;
    const playing = !audio.paused && !audio.ended;
    shell.dataset.state = failed ? "error" : playing ? (buffering ? "loading" : "playing") : "paused";
    toggle.setAttribute("aria-label", playing ? "Metti in pausa l’audio" : "Riproduci l’audio");
    toggle.title = playing ? "Pausa" : "Riproduci";
  };
  const fail = () => {
    failed = true;
    status.textContent = "Formato non riproducibile in questo browser: scaricalo per ascoltarlo.";
    renderState();
    toggle.disabled = true;
  };

  audio.addEventListener("timeupdate", renderTime);
  audio.addEventListener("loadedmetadata", () => {
    renderTime();
    if (ws && duration() && !peaksDrawn) drawPeaks(ws, flatPeaks(), duration());
  });
  for (const name of ["play", "pause", "ended", "playing", "waiting", "canplay"]) audio.addEventListener(name, renderState);
  audio.addEventListener("error", fail);
  audio.addEventListener("play", () => {
    for (const [other, controller] of players) if (other !== shell) controller.pause();
  });

  async function drawWaveform() {
    const declared = Number(shell.dataset.size);
    if (navigator.connection?.saveData || declared > WAVEFORM_MAX_BYTES) return;
    try {
      const buffer = await boundedDownload(src, WAVEFORM_MAX_BYTES, abort.signal);
      if (!buffer || abort.signal.aborted) return;
      const decoded = await decodePeaks(buffer);
      if (!decoded || abort.signal.aborted || !ws) return;
      peaksDrawn = true;
      drawPeaks(ws, decoded.peaks, duration() || decoded.duration);
      shell.dataset.wave = "ready";
    } catch {
      // CORS refused, network error or a codec Web Audio cannot decode: the flat line stays.
    }
  }

  // Playback starts synchronously inside the click, so browsers that drop the user gesture across an `await`
  // (Safari) still play; the waveform library arrives afterwards and is attached to the already playing element.
  function mount() {
    mounted = true;
    shell.dataset.state = "loading";
    shell.append(audio);
    audio.src = src;
    loadLibrary()
      .then((WaveSurfer) => {
        if (abort.signal.aborted) return;
        wave.textContent = "";
        // Created on a source-less stand-in, then pointed at the real element: wavesurfer must never fetch the file
        // itself (it would download it whole and swap the source to a blob, restarting playback).
        ws = WaveSurfer.create({
          container: wave,
          media: document.createElement("audio"),
          height: 36,
          barWidth: 2,
          barGap: 2,
          barRadius: 2,
          cursorWidth: 0,
          normalize: false,
          interact: true,
          dragToSeek: true,
          hideScrollbar: true,
          ...colors(shell),
        });
        ws.setMediaElement(audio);
        // Peaks go in only after wavesurfer's own deferred init: present in its options at that moment, they would
        // make it call load(""), which strips the source from the playing element.
        setTimeout(() => {
          if (abort.signal.aborted || !ws) return;
          if (!peaksDrawn && duration()) drawPeaks(ws, flatPeaks(), duration());
          wave.tabIndex = 0;
          wave.setAttribute("role", "slider");
          wave.setAttribute("aria-valuemin", "0");
          renderTime();
          drawWaveform();
        }, 0);
      })
      .catch(() => {
        // The waveform is an enhancement: without it the native element still plays.
      });
  }

  return {
    toggle() {
      if (failed || abort.signal.aborted) return;
      if (!mounted) mount();
      else ws?.setOptions(colors(shell));
      if (audio.paused) audio.play().catch((error) => error?.name === "NotSupportedError" && fail());
      else audio.pause();
    },
    pause() {
      if (!audio.paused) audio.pause();
    },
    cycleRate() {
      rateIndex = (rateIndex + 1) % RATES.length;
      audio.playbackRate = RATES[rateIndex];
      audio.preservesPitch = true;
      const label = String(RATES[rateIndex]).replace(".", ",") + "×";
      rateButton.textContent = label;
      rateButton.setAttribute("aria-label", "Velocità di riproduzione: " + label);
    },
    seekBy(seconds) {
      if (!duration()) return;
      audio.currentTime = Math.min(duration(), Math.max(0, audio.currentTime + seconds));
    },
    seekTo(seconds) {
      if (duration()) audio.currentTime = Math.min(duration(), Math.max(0, seconds));
    },
    destroy() {
      abort.abort();
      audio.pause();
      ws?.destroy();
      audio.removeAttribute("src");
      audio.load();
    },
  };
}

function controllerFor(shell) {
  let controller = players.get(shell);
  if (!controller) {
    controller = createController(shell);
    players.set(shell, controller);
    watchRemovals();
  }
  return controller;
}

// A note re-rendered or scrolled out of a virtual list takes its player with it: stop the sound and free memory.
function watchRemovals() {
  if (observer || !globalThis.MutationObserver || !document.body) return;
  observer = new MutationObserver(() => {
    for (const [shell, controller] of players)
      if (!shell.isConnected) {
        controller.destroy();
        players.delete(shell);
      }
    if (!players.size) {
      observer.disconnect();
      observer = null;
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

export function initAudioPlayers(root = document) {
  // Warm the library up as soon as a pointer or focus reaches a player, so the waveform appears right after play.
  const warm = (event) => event.target.closest?.("[data-audio-player]") && loadLibrary().catch(() => {});
  root.addEventListener("pointerover", warm, { passive: true });
  root.addEventListener("focusin", warm);
  root.addEventListener("click", (event) => {
    const shell = event.target.closest?.("[data-audio-player]");
    if (!shell || event.button > 0) return;
    if (event.target.closest("[data-audio-toggle]")) {
      event.preventDefault();
      controllerFor(shell).toggle();
    } else if (event.target.closest("[data-audio-rate]")) {
      event.preventDefault();
      controllerFor(shell).cycleRate();
    }
  });
  root.addEventListener("keydown", (event) => {
    const wave = event.target.closest?.("[data-audio-wave][role=slider]");
    const shell = wave?.closest("[data-audio-player]");
    const controller = shell && players.get(shell);
    if (!controller) return;
    const keys = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -30, PageUp: 30 };
    if (event.key in keys) controller.seekBy(keys[event.key]);
    else if (event.key === "Home") controller.seekTo(0);
    else if (event.key === "End") controller.seekTo(Infinity);
    else if (event.key === " " || event.key === "Enter") controller.toggle();
    else return;
    event.preventDefault();
  });
}
