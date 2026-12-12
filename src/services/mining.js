import PowWorker from "./pow-worker.js?worker";
import { validateMined } from "./mining-validation.js";
export function mineEventLocally(
  template,
  difficulty,
  { signal, onProgress = () => {}, maxMs = 20000 } = {},
) {
  if (!Number.isInteger(difficulty) || difficulty < 0 || difficulty > 24)
    return Promise.reject(new Error("Difficoltà PoW non valida."));
  if (difficulty === 0) return Promise.resolve(template);
  if (typeof Worker === "undefined")
    return Promise.reject(
      new Error("Il browser non supporta il mining in background."),
    );
  return new Promise((resolve, reject) => {
    const worker = new PowWorker();
    let done = false;
    const finish = (error, result) => {
      if (done) return;
      done = true;
      worker.terminate();
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      error ? reject(error) : resolve(result);
    };
    const abort = () =>
      finish(new DOMException("Mining annullato.", "AbortError"));
    const timer = setTimeout(
      () =>
        finish(
          new Error("Mining troppo lungo: riduci la difficoltà o riprova."),
        ),
      maxMs,
    );
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) return abort();
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) {
        onProgress(data.progress);
        return;
      }
      if (data.error) return finish(new Error(data.error));
      const e = data.event;
      if (validateMined(template, e, data.id, difficulty)) finish(null, e);
      else finish(new Error("Proof of work non valido."));
    };
    worker.onerror = () => finish(new Error("Mining non disponibile."));
    worker.postMessage({ template, difficulty });
  });
}
export function leadingBits(id) {
  let bits = 0;
  for (const c of id) {
    const n = parseInt(c, 16);
    if (n === 0) bits += 4;
    else {
      bits += Math.clz32(n) - 28;
      break;
    }
  }
  return bits;
}
