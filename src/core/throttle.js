// In-memory fixed-window counters for slowing down guessing and spam.
// State lives in this process only: fine for one server, reset on restart.
export function createThrottle({ now = Date.now, maxKeys = 50_000 } = {}) {
  const buckets = new Map(); // key -> { count, resetAt }

  const live = (key) => {
    const b = buckets.get(key);
    if (b && b.resetAt <= now()) { buckets.delete(key); return undefined; }
    return b;
  };

  function sweep() {
    for (const key of buckets.keys()) live(key);
    // Still full of live keys (an attack)? Drop the oldest, so memory stays bounded.
    while (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value);
  }

  return {
    // Seconds to wait if `key` already has `limit` or more events in its window, else 0.
    wait(key, limit) {
      const b = live(key);
      return b && b.count >= limit ? Math.max(1, Math.ceil((b.resetAt - now()) / 1000)) : 0;
    },
    // Records one event. The window starts at the first event.
    add(key, windowMs) {
      const b = live(key);
      if (b) { b.count++; return; }
      if (buckets.size >= maxKeys) sweep();
      buckets.set(key, { count: 1, resetAt: now() + windowMs });
    },
    clear(key) { buckets.delete(key); },
    get size() { return buckets.size; },
  };
}

// Throws a 429 when `key` is over its limit. Otherwise returns without recording anything.
export function guard(ctx, key, limit) {
  const retryAfter = ctx.throttle.wait(key, limit);
  if (retryAfter) throw Object.assign(new Error('Too many requests'), { status: 429, retryAfter });
}

export const clientIp = (req) => req.socket.remoteAddress || 'unknown';
