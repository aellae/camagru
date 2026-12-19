// Per-image auto-levels: measure each photograph's brightness range and set the
// CSS variables the newsprint filter uses, so pale pictures gain contrast and dark ones lift.
(() => {
  const SIZE = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const measure = (img) => {
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) hist[Math.round(.299 * px[i] + .587 * px[i + 1] + .114 * px[i + 2])]++;
    const total = SIZE * SIZE;
    const at = (q) => { let n = 0; for (let v = 0; v < 256; v++) { n += hist[v]; if (n >= q * total) return v / 255; } return 1; };
    return [at(.02), at(.98)];
  };

  const apply = (img) => {
    if (img.dataset.levelled || !img.naturalWidth) return;
    img.dataset.levelled = '1';
    let lo, hi;
    try { [lo, hi] = measure(img); } catch { return; }
    // Linear stretch lo..hi -> 0..1 (gain capped), expressed as contrast() then brightness().
    const gain = Math.min(3, Math.max(1, 1 / Math.max(hi - lo, .05)));
    lo = Math.min(lo, .45);
    const c = 1 / (1 - 2 * lo);
    const b = gain / c;
    img.style.setProperty('--lc', c.toFixed(3));
    img.style.setProperty('--lb', Math.min(b, 2.6).toFixed(3));
  };

  const run = (root = document) => root.querySelectorAll('.plate img, .print img, .shot img, .result img').forEach((img) => {
    if (img.complete) apply(img); else img.addEventListener('load', () => apply(img), { once: true });
  });

  run();
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) run(n); }))).observe(document.body, { childList: true, subtree: true });
})();
