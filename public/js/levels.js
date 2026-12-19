// Per-image auto-levels: measure each photograph's brightness range and set the
// CSS variables the newsprint filter uses, so pale pictures gain contrast and dark ones lift.
(function () {
  var SIZE = 64;
  var canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  function measure(img) {
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    var px = ctx.getImageData(0, 0, SIZE, SIZE).data;
    var hist = new Uint32Array(256);
    for (var i = 0; i < px.length; i += 4) hist[Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2])]++;
    var total = SIZE * SIZE;
    function at(q) { var n = 0; for (var v = 0; v < 256; v++) { n += hist[v]; if (n >= q * total) return v / 255; } return 1; }
    return [at(0.02), at(0.98)];
  }

  function apply(img) {
    if (img.dataset.levelled || !img.naturalWidth) return;
    img.dataset.levelled = '1';
    var lo, hi;
    try { var m = measure(img); lo = m[0]; hi = m[1]; } catch (e) { return; }
    // Linear stretch lo..hi -> 0..1 (gain capped), expressed as contrast() then brightness().
    var gain = Math.min(3, Math.max(1, 1 / Math.max(hi - lo, 0.05)));
    lo = Math.min(lo, 0.45);
    var c = 1 / (1 - 2 * lo);
    var b = gain / c;
    img.style.setProperty('--lc', c.toFixed(3));
    img.style.setProperty('--lb', Math.min(b, 2.6).toFixed(3));
  }

  function run(root) {
    var imgs = (root || document).querySelectorAll('.plate img, .print img, .shot img, .result img');
    Array.prototype.forEach.call(imgs, function (img) {
      if (img.complete) apply(img);
      else img.addEventListener('load', function () { apply(img); });
    });
  }

  run();
  if (window.MutationObserver) {
    new MutationObserver(function (muts) {
      muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) run(n); }); });
    }).observe(document.body, { childList: true, subtree: true });
  }
})();
