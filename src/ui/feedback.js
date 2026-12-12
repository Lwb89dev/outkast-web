let context;
export function createFeedback({ storage = globalThis.localStorage } = {}) {
  let enabled = true,
    volume = 0.18;
  try {
    enabled = storage?.getItem("outkast-sounds") !== "off";
    volume = Math.max(
      0,
      Math.min(0.5, Number(storage?.getItem("outkast-sound-volume") || 0.18)),
    );
  } catch {}
  const reduced = () =>
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  function unlock() {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio || !enabled) return;
    try {
      context ||= new Audio();
      context.resume().catch(() => {});
    } catch {}
  }
  globalThis.document?.addEventListener("pointerdown", unlock, {
    passive: true,
  });
  globalThis.document?.addEventListener("keydown", unlock, { passive: true });
  return {
    get enabled() {
      return enabled;
    },
    get volume() {
      return volume;
    },
    configure(active, level = volume) {
      enabled = active;
      volume = Math.max(0, Math.min(0.5, Number(level)));
      try {
        storage?.setItem("outkast-sounds", enabled ? "on" : "off");
        storage?.setItem("outkast-sound-volume", String(volume));
      } catch {}
      if (!enabled) context?.suspend().catch(() => {});
    },
    celebrate(kind, element) {
      if (enabled && volume > 0 && context?.state === "running") {
        const tones = {
          like: [523, 659],
          zap: [660, 880, 1320],
          publish: [392, 523, 784],
        }[kind] || [523];
        tones.forEach((frequency, i) => {
          const oscillator = context.createOscillator(),
            gain = context.createGain(),
            start = context.currentTime + i * 0.065;
          oscillator.type = "sine";
          oscillator.frequency.value = frequency;
          gain.gain.setValueAtTime(0, start);
          gain.gain.linearRampToValueAtTime(volume * 0.28, start + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
          oscillator.connect(gain);
          gain.connect(context.destination);
          oscillator.start(start);
          oscillator.stop(start + 0.2);
        });
      }
      if (reduced() || !element?.animate) return;
      element.animate(
        [
          { filter: "brightness(1.7)", scale: "1.08" },
          { filter: "brightness(1)", scale: "1" },
        ],
        { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
      const rect = element.getBoundingClientRect();
      for (let i = 0; i < 6; i++) {
        const spark = document.createElement("i");
        spark.className = "action-spark";
        spark.setAttribute("aria-hidden", "true");
        spark.style.left = rect.left + rect.width / 2 + "px";
        spark.style.top = rect.top + rect.height / 2 + "px";
        document.body.append(spark);
        const angle = (i * Math.PI) / 3;
        const a = spark.animate(
          [
            { opacity: 1, translate: "0 0", scale: 1 },
            {
              opacity: 0,
              translate: `${Math.cos(angle) * 38}px ${Math.sin(angle) * 38}px`,
              scale: 0.2,
            },
          ],
          { duration: 500 },
        );
        a.finished.then(() => spark.remove()).catch(() => spark.remove());
      }
    },
  };
}
