const palette = [
  [-11000, 8, 22, 39],
  [-5000, 15, 47, 76],
  [-2300, 24, 72, 108],
  [-400, 31, 104, 138],
  [-1, 52, 140, 154],
  [0, 123, 175, 126],
  [200, 94, 153, 100],
  [650, 125, 156, 91],
  [1400, 197, 178, 113],
  [2250, 204, 166, 119],
  [3300, 175, 136, 108],
  [4400, 198, 171, 147],
  [5700, 238, 240, 233],
  [8100, 255, 255, 255],
];
export function tint(h, lat, shade, buf, k) {
  let i = 1;
  while (i < palette.length - 1 && h > palette[i][0]) i++;
  const a = palette[i - 1],
    b = palette[i],
    mix = Math.max(0, Math.min(1, (h - a[0]) / (b[0] - a[0])));
  const ice = h >= 0 ? Math.min(1, Math.max(0, (Math.abs(lat) - 66) / 14)) : 0;
  for (let c = 0; c < 3; c++) {
    const base = a[c + 1] + (b[c + 1] - a[c + 1]) * mix;
    buf[k + c] = Math.max(0, Math.min(255, Math.round(shade * (base + (240 - base) * ice))));
  }
  buf[k + 3] = 255;
}
