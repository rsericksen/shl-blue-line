// Status for anything waiting on the league site (which can take 20+ seconds): a loading
// line that turns into "responding slowly · N s", and a clear error with a Try again button.

export const LIVE_TIMEOUT_MS = 60000;
const SLOW_AFTER_S = 4;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/** Plain-language reason for a failed league call. */
export function friendlyError(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return `The league site didn't answer within ${LIVE_TIMEOUT_MS / 1000} seconds. It's probably busy; try again in a moment.`;
  }
  if (err instanceof TypeError) return "Couldn't reach the league site. It may be down or your connection dropped; try again in a moment.";
  return `The league site returned an error (${err?.message ?? 'unknown'}).`;
}

/**
 * Show "Loading <what>…" in each box, switching to a slow notice after a few seconds.
 * Returns stop(), which ends the timer (the caller then replaces the boxes' content).
 */
export function showLoading(boxes, what) {
  const list = Array.isArray(boxes) ? boxes : [boxes];
  const start = Date.now();
  const lines = list.map((box) => {
    const p = el('p', 'muted live-status', `Loading ${what}…`);
    const detail = el('p', 'small muted');
    box.replaceChildren(p, detail);
    return { p, detail };
  });
  const tick = setInterval(() => {
    const s = Math.round((Date.now() - start) / 1000);
    if (s < SLOW_AFTER_S) return;
    for (const { p, detail } of lines) {
      p.textContent = 'The league site is responding slowly. Still waiting…';
      detail.textContent = `${s} s so far.`;
    }
  }, 1000);
  return () => clearInterval(tick);
}

/** Replace the box's content with the error and a Try again button that calls onRetry. */
export function showError(box, err, onRetry) {
  const p = el('p', 'error', friendlyError(err));
  const b = el('button', 'primary live-retry', 'Try again');
  b.type = 'button';
  b.addEventListener('click', onRetry, { once: true });
  box.replaceChildren(p, b);
  return b;
}
