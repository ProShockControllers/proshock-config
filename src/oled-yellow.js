const glyphs = [[62, 81, 73, 69, 62], [0, 66, 127, 64, 0], [66, 97, 81, 73, 70], [33, 65, 69, 75, 49], [24, 20, 18, 127, 16], [39, 69, 69, 69, 57], [60, 74, 73, 73, 48], [1, 113, 9, 5, 3], [54, 73, 73, 73, 54], [6, 73, 73, 41, 30], [127, 8, 8, 8, 127], [97, 81, 73, 69, 67], [127, 9, 9, 9, 6], [127, 73, 73, 73, 54], [0, 65, 127, 65, 0], [1, 1, 127, 1, 1]];

/** Return the two yellow SSD1315 pages for one column, low page first. */
export function yellowColumn(x, mode, content, tick, text, profile, styleId = 0) {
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
  const style = styleId >= 1 && styleId <= 5 ? styleId - 1 : (tick >>> 6) % 5;
  return decorationColumn(style, x, tick & 255);
}

const roofs = [5,8,6,4,7,2,8,5];
const limb = [7,7,7,7,6,6,5,5,4,2];
/* Six-pixel orbit sampled in 32 integer phases. */
const orbitOffsets = [0,1,2,3,4,5,6,6,6,6,6,5,4,3,2,1,0,-1,-2,-3,-4,-5,-6,-6,-6,-6,-6,-5,-4,-3,-2,-1];

/** Inclusive vertical stroke in a 16-pixel column. Bounds are 0..15. */
function verticalSpan(top, bottom) {
  return ((2 << bottom) - (1 << top));
}

/** A sparse parallax star field with one four-point navigation star. */
function starField(x, tick) {
  const far = (x + (tick >> 2)) & 63;
  const near = (x + (tick >> 1)) & 63;
  if (far === 3) return 0x0004;
  if (far === 41) return 0x2000;
  if (near === 22) return 0x0070;
  if (near === 21 || near === 23) return 0x0020;
  if (near === 53) return 0x0800;
  return 0;
}

/** Ringed giant: front ring occludes the stippled planet; the rear ring disappears behind it. */
function cassiniColumn(x, tick) {
  const dx = x - 48;
  const r = dx < 0 ? -dx : dx;
  let bits = starField(x, tick);
  if (r <= 27) {
    const mid = 11 - ((dx + 27) >> 3);
    const gap = (28 - r) >> 3;
    bits = (1 << (mid - gap)) | (1 << (mid + gap));
    if (r < 10) {
      const h = limb[r];
      const top = 7 - h;
      const bottom = 7 + h;
      bits = (1 << top) | (1 << bottom);
      if (dx < -4) bits |= verticalSpan(top, bottom);
      else if (((x + (tick >> 2)) & 3) < 2) bits |= 1 << (top + 1);
      bits &= ~verticalSpan(mid + gap - 1, mid + gap + 1);
      bits |= 1 << (mid + gap);
    }
  }
  /* A smaller moon crosses the negative space at a different speed. */
  const moon = 98 + orbitOffsets[(tick >> 1) & 31];
  const offset = x - moon;
  if (offset >= -2 && offset <= 2)
    bits |= offset === -2 || offset === 2 ? 0x0008 : 0x001c;
  return bits;
}

/** Three chamfered bulkheads expand from one vanishing point. */
function gateColumn(x, tick) {
  const d = x < 64 ? 63 - x : x - 64;
  let bits = d < 2 ? 0x0180 : 0;
  /* Perspective seams meet the ceiling and floor at the viewport edges. */
  const seam = d >> 3;
  if ((d & 7) < 5) bits |= (1 << (7 - seam)) | (1 << (8 + seam));
  for (let i = 0; i < 3; i++) {
    const t = (tick + i * 21) & 63;
    const radius = 3 + ((t * t) >> 6);
    let h = 1 + (radius >> 3);
    if (h > 7) h = 7;
    const edge = radius - d;
    if (edge < 0) continue;
    const bevel = h > 2 ? 2 : 1;
    const inset = edge < bevel ? bevel - edge : 0;
    const y = 7 - h + inset;
    if (edge === 0) bits |= verticalSpan(y, 15 - y);
    else if (edge < bevel + 2 || d < (radius >> 1) || (h < 3))
      bits |= (1 << y) | (1 << (15 - y));
  }
  return bits;
}

/** Night express: an illuminated train crosses a slower roofline. */
function expressColumn(x, tick) {
  const city = (x + (tick >> 2)) & 63;
  const block = city >> 3;
  const side = city & 7;
  const roof = roofs[block] + (side === 0 || side === 7 ? 2 : 0);
  let bits = (1 << roof) | 0x4000;
  if (side === 1) bits |= verticalSpan(roof, 11);
  if (side === 3 || side === 5) bits |= (0x0492 & verticalSpan(roof + 1, 12));
  if ((x & 15) === 4) bits |= 0x8000;
  const car = (x - tick * 2) & 127;
  if (car < 51) {
    const top = car < 2 ? 10 : car >= 45 ? 8 + ((car - 45) >> 1) : 8;
    bits &= (1 << (top - 1)) - 1;
    bits |= verticalSpan(top, 12) | 0x4000;
    if (car > 2 && car < 46 && (car & 7) < 5) bits &= ~0x0600;
    if (car === 16 || car === 32) bits &= ~0x0f00;
  } else if (car < 58) bits |= 0x1000;
  return bits;
}

/** A twisting ribbon with a solid leading face and fine cross-braces. */
function helixColumn(x, tick) {
  const u = (x + tick) & 63;
  const rise = orbitOffsets[u >> 1];
  const front = 7 + rise;
  const back = 7 - rise;
  let bits = (3 << front) | (1 << back);
  if ((u & 7) === 0) {
    const top = front < back ? front : back;
    const bottom = front > back ? front : back;
    bits |= verticalSpan(top, bottom) & 0xaaaa;
  }
  /* End caps mask the ribbon for a contained specimen-window silhouette. */
  if (x < 5 || x > 122) {
    const edge = x < 5 ? x : 127 - x;
    return edge === 0 ? 0x0ff0 : (0x0010 >> edge) | (0x0800 << edge);
  }
  return bits;
}

/** Lander: a hovering descent stage, pulsed exhaust, and split landing deck. */
function landerColumn(x, tick) {
  const center = 64 + orbitOffsets[(tick >> 1) & 31];
  const dx = x - center;
  const d = dx < 0 ? -dx : dx;
  const lift = orbitOffsets[(tick + 8) & 31] > 1 ? 0 : 1;
  let bits = 0;
  if (d <= 10) {
    const top = d < 4 ? 2 : d < 7 ? 3 : 5;
    bits = verticalSpan(top, 6);
    if (d < 4) bits &= ~0x0008;
    if (d > 6) bits |= 1 << (d - 1);
    if (d === 10 || d === 9) bits |= 0x0400;
    if (d === 3) bits |= verticalSpan(8, 9 + ((tick + (dx > 0 ? 2 : 0)) & 3));
    bits <<= lift;
  } else bits = starField(x, tick) & 0x003f;
  const rail = x < 64 ? x : 127 - x;
  if (rail >= 25 && rail < 48) {
    const tooth = (rail + (tick >> 1)) & 7;
    bits |= 0x4000;
    if (tooth < 3) bits |= 1 << (10 + tooth);
  }
  if (rail >= 53 && rail < 62) bits |= 0x8000;
  return bits;
}

/** Render one decorative column with a frame-latched phase and no framebuffer scratch. */
function decorationColumn(style, x, tick) {
  switch (style) {
    case 0: return cassiniColumn(x, tick);
    case 1: return gateColumn(x, tick);
    case 2: return expressColumn(x, tick);
    case 3: return helixColumn(x, tick);
    default: return landerColumn(x, tick);
  }
}
