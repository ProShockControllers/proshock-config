/** @brief Draw a soft blue underside and a white crest without filling shoveled gaps. */
function drawBank(ctx, bank) {
  const { x, y, width, depth } = bank;
  const step = width / depth.length;
  const gradient = ctx.createLinearGradient(0, y - 4, 0, y + 1);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(.63, "#ecf8ff");
  gradient.addColorStop(1, "#a2cce5");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  let start = 0;
  while (start < depth.length) {
    if (!depth[start]) { start++; continue; }
    ctx.moveTo(x + start * step, y + .7);
    let i = start;
    for (; i < depth.length && depth[i]; i++) {
      const top = y - depth[i];
      ctx.quadraticCurveTo(x + (i + .5) * step, top, x + (i + 1) * step,
        y - (depth[i] + (depth[i + 1] || 0)) / 2);
    }
    ctx.lineTo(x + i * step, y + .7);
    ctx.closePath();
    start = i;
  }
  ctx.fill();
}

/** @brief Rotate six branched arms about a falling crystal's center. */
function drawCrystal(ctx, f) {
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(f.spin * .45);
  ctx.scale(f.growth, f.growth);
  const size = 3.7 + f.r;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    ctx.moveTo(0, 0);
    ctx.lineTo(0, size);
    ctx.moveTo(-1.35, size * .8);
    ctx.lineTo(0, size * .55);
    ctx.lineTo(1.35, size * .8);
    ctx.rotate(Math.PI / 3);
  }
  ctx.stroke();
  ctx.restore();
}

/** @brief Anchor the steel lip at the pointer across all three registered tiles. */
function drawShovel(ctx, cursor, frame, width, sprite) {
  if (!sprite?.naturalWidth) return;
  ctx.save();
  ctx.translate(cursor.x, cursor.y);
  if (cursor.x > width - 54) ctx.scale(-1, 1);
  ctx.rotate(cursor.down ? .12 : -.05);
  const tile = sprite.naturalHeight;
  ctx.drawImage(sprite, frame * tile, 0, tile, tile, -24, -64, 72, 72);
  ctx.restore();
}

/** @brief Paint the foreground in CSS pixels. The canvas never receives control clicks. */
export function drawSnow(ctx, field, cursor, light, sprite) {
  ctx.clearRect(0, 0, field.width, field.height);
  if (light) {
    ctx.shadowColor = "rgba(40,95,134,.6)";
    ctx.shadowBlur = 2;
    ctx.shadowOffsetY = 1;
  }
  for (const bank of field.banks) drawBank(ctx, bank);
  ctx.fillStyle = ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (const f of field.flakes) {
    if (f.crystal) continue;
    const radius = f.tossed ? f.r : f.r * f.growth;
    ctx.moveTo(f.x + radius, f.y);
    ctx.arc(f.x, f.y, radius, 0, Math.PI * 2);
  }
  ctx.fill();
  for (const f of field.flakes) if (f.crystal) drawCrystal(ctx, f);
  ctx.shadowColor = "transparent";
  if (cursor) drawShovel(ctx, cursor, field.shovelFrame, field.width, sprite);
}
