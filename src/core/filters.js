// "Printing processes": looks applied to the finished photograph on the server.
// Each filter changes an opaque RGBA image in place and returns it.
const luma = (r, g, b) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

function sepia({ data }) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]; const g = data[i + 1]; const b = data[i + 2];
    data[i] = Math.min(255, Math.round(0.393 * r + 0.769 * g + 0.189 * b));
    data[i + 1] = Math.min(255, Math.round(0.349 * r + 0.686 * g + 0.168 * b));
    data[i + 2] = Math.min(255, Math.round(0.272 * r + 0.534 * g + 0.131 * b));
  }
}

// Black and white with a little extra contrast, like a wire photo.
function mono({ data }) {
  for (let i = 0; i < data.length; i += 4) {
    const l = luma(data[i], data[i + 1], data[i + 2]);
    const v = Math.round(Math.min(1, Math.max(0, (l - 0.5) * 1.15 + 0.5)) * 255);
    data[i] = data[i + 1] = data[i + 2] = v;
  }
}

const INK = [42, 31, 22];      // #2A1F16, the newspaper's ink
const PAPER = [243, 235, 214]; // #F3EBD6, its paper
const CELL = 4;                // distance between dots, in pixels

// Newspaper halftone: a 45 degree grid of round ink dots whose size follows the darkness of the
// picture around each dot. Edges are anti-aliased by coverage.
function halftone({ width, height, data }) {
  // Average brightness over a window, from an integral image (summed-area table).
  const stride = width + 1;
  const sum = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      row += luma(data[i], data[i + 1], data[i + 2]);
      sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + row;
    }
  }
  const half = Math.ceil(CELL / 2);
  // Dot centres near the edge can fall outside the picture: clamp them in, so the window is never empty.
  const average = (cx, cy) => {
    const px = Math.min(width - 1, Math.max(0, Math.floor(cx)));
    const py = Math.min(height - 1, Math.max(0, Math.floor(cy)));
    const x0 = Math.max(0, px - half); const x1 = Math.min(width, px + half + 1);
    const y0 = Math.max(0, py - half); const y1 = Math.min(height, py + half + 1);
    const total = sum[y1 * stride + x1] - sum[y0 * stride + x1] - sum[y1 * stride + x0] + sum[y0 * stride + x0];
    return total / ((x1 - x0) * (y1 - y0));
  };

  const k = Math.SQRT1_2;
  // Dot area follows darkness (area = darkness x cell area) until neighbouring dots touch, at
  // darkness pi/4. Past that the dots keep growing until the cell is solid ink.
  const touching = Math.PI / 4;
  const maxRadius = (CELL * Math.SQRT2) / 2;
  const radiusFor = (d) => (d <= touching
    ? CELL * Math.sqrt(d / Math.PI)
    : CELL / 2 + (maxRadius - CELL / 2) * ((d - touching) / (1 - touching)));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Position in the rotated grid, and the centre of the cell this pixel falls in.
      const u = (x + 0.5) * k + (y + 0.5) * k;
      const v = (x + 0.5) * k - (y + 0.5) * k;
      const cu = (Math.floor(u / CELL) + 0.5) * CELL;
      const cv = (Math.floor(v / CELL) + 0.5) * CELL;
      const sx = (cu + cv) * k; // back to picture coordinates
      const sy = (cu - cv) * k;
      const darkness = 1 - average(sx, sy);
      const radius = radiusFor(Math.min(1, Math.max(0, darkness)));
      const coverage = Math.min(1, Math.max(0, radius - Math.hypot(u - cu, v - cv) + 0.5));
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(PAPER[c] + (INK[c] - PAPER[c]) * coverage);
    }
  }
}

// Levels: stretch the 1st..99th percentile of brightness to the full range, one mapping for all
// channels so colours keep their hue. Rescues flat, pale or murky pictures; leaves good ones alone.
export function autoLevels({ data }) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) hist[Math.round(luma(data[i], data[i + 1], data[i + 2]) * 255)]++;
  const total = data.length / 4;
  let lo = 0; let hi = 255; let acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.01) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.01) { hi = v; break; } }
  if (hi - lo < 12 || hi - lo > 215) return;
  const scale = 255 / (hi - lo);
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, Math.round((data[i + c] - lo) * scale)));
  }
}

const FILTERS = { sepia, mono, halftone };
export const FILTER_NAMES = ['none', ...Object.keys(FILTERS)];

export function applyFilter(image, name) {
  if (name !== 'none') FILTERS[name](image);
  return image;
}
