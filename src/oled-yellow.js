const glyphs = [[62, 81, 73, 69, 62], [0, 66, 127, 64, 0], [66, 97, 81, 73, 70], [33, 65, 69, 75, 49], [24, 20, 18, 127, 16], [39, 69, 69, 69, 57], [60, 74, 73, 73, 48], [1, 113, 9, 5, 3], [54, 73, 73, 73, 54], [6, 73, 73, 41, 30], [127, 8, 8, 8, 127], [97, 81, 73, 69, 67], [127, 9, 9, 9, 6], [127, 73, 73, 73, 54], [0, 65, 127, 65, 0], [1, 1, 127, 1, 1]];

/** Return the two yellow SSD1315 pages for one column, low page first. */
export function yellowColumn(x, mode, content, tick, text, profile) {
  if (mode === 0) {
    const index = '0123456789HZPBIT'.indexOf(text[Math.floor(x / 6)]);
    let top = (glyphs[index]?.[x % 6] || 0) << 1;
    if (x >= 96 && (x & 7) < 6) top = ((x - 96) >> 3) === profile ? 0x7e : 0x42;
    return top | ((x % 16 === 0 ? 0x1c : 0x10) << 8);
  }
  if (mode !== 1) return 0;
  if (content === 3) {
    const u = x < 64 ? x - 6 : 121 - x;
    if (u < 3 || u > 49) return 0;
    return (u < 5 || u > 47 ? 3 : 7) << (5 + Math.floor(u * 6 / 51));
  }
  const phase = Math.min(tick & 63, 63 - (tick & 63));
  const pos = (phase << 2) | (phase >> 3);
  const style = (tick >>> 6) % 3;
  let top;
  if (style === 0) {
    const radius = x < 64 ? 63 - x : x - 64;
    top = radius <= (pos >> 1) ? ((x & 3) === 1 ? 0x18 : 0x3c) : 0;
  } else if (style === 1) {
    const distance = Math.abs(x - pos);
    top = distance < 3 ? 0x7e : distance < 8 ? 0x18 : 0;
  } else {
    const wave = (x - pos) & 15;
    top = 1 << Math.min(wave, 15 - wave);
  }
  return 0x1000 | top;
}
