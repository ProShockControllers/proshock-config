const CELL = 4;
const SPREAD = [0, -1, 1, -2, 2];
const MAX_FLAKES = 420;
const GRAVITY = 760;
const SCOOP_RADIUS = 23;
const MAX_LOAD = 640;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** @brief Track the height of loose snow in CSS pixels along a single element edge. */
export class SnowBank {
  constructor(width, limit, seed) {
    this.limit = limit;
    this.phase = Math.random() * 6.28;
    this.place(0, 0, width);
    if (seed) {
      for (let i = 0; i < this.depth.length; i++) {
        this.depth[i] = this.ceiling(i) * (0.27 + 0.12 * Math.sin(i * .31 + this.phase) + Math.random() * .13);
      }
    }
  }

  /** @brief Follow layout changes without refilling a freshly shoveled gap. */
  place(x, y, width) {
    this.x = x;
    this.y = y;
    this.width = width;
    const count = Math.ceil(width / CELL);
    if (this.depth?.length === count) return;
    const old = this.depth;
    this.depth = new Float32Array(count);
    if (old) {
      for (let i = 0; i < count; i++) this.depth[i] = old[Math.floor(i * old.length / count)];
    }
  }

  /** @brief Leave an uneven windblown crest even after long sessions. */
  ceiling(i) {
    return this.limit * (.78 + .14 * Math.sin(this.phase + i * .17) + .08 * Math.cos(i * .44));
  }

  /** @brief Spread a landing across nearby cells. Excess powder falls to the next ledge. */
  land(x, area) {
    const center = Math.floor((x - this.x) / CELL);
    for (const offset of SPREAD) {
      const i = center + offset;
      if (i < 0 || i >= this.depth.length) continue;
      const room = Math.max(0, this.ceiling(i) - this.depth[i]);
      const add = Math.min(room, area / CELL, offset === 0 ? 2.8 : 1.8);
      this.depth[i] += add;
      area -= add * CELL;
      if (area < .01) return 0;
    }
    return area;
  }

  /** @brief Carve the blade's footprint and return the actual area removed. */
  scoop(x, y, capacity) {
    if (y < this.y - this.limit - 16 || y > this.y + 18) return 0;
    let amount = 0;
    const left = Math.max(0, Math.floor((x - this.x - SCOOP_RADIUS) / CELL));
    for (let i = left; i < this.depth.length && amount < capacity; i++) {
      const dx = this.x + (i + .5) * CELL - x;
      if (dx > SCOOP_RADIUS) break;
      const cut = Math.max(0, 1 - (dx / SCOOP_RADIUS) ** 2);
      const take = Math.min(this.depth[i], cut * 18, (capacity - amount) / CELL);
      this.depth[i] -= take;
      amount += take * CELL;
    }
    return amount;
  }

  /** @brief Roll excess snow into a short ridge just ahead of the moving blade. */
  push(x, direction, area) {
    const edge = (x - this.x + direction * SCOOP_RADIUS) / CELL - .5;
    const first = direction > 0 ? Math.ceil(edge) : Math.floor(edge);
    for (let n = 0; n < 16 && area > 0; n++) {
      const i = first + n * direction;
      if (i < 0 || i >= this.depth.length) break;
      // A compacted ridge can rise slightly above the natural drift, then tapers off.
      const peak = this.limit * (1.28 - n * .035);
      const add = Math.min(area / CELL, Math.max(0, peak - this.depth[i]));
      this.depth[i] += add;
      area -= add * CELL;
    }
    return area;
  }
}

/** @brief Bounded, non-reactive simulation shared by the decorative snow and the shovel. */
export class SnowField {
  flakes = [];
  banks = [];
  load = 0;
  spawn = 0;

  /** @brief Index the empty, partly loaded and heaped tiles of the shovel sprite. */
  get shovelFrame() {
    return this.load <= 0 ? 0 : this.load < MAX_LOAD * .75 ? 1 : 2;
  }

  /** @brief Order edges from top to bottom for swept collision checks. */
  layout(width, height, banks) {
    this.width = width;
    this.height = Math.max(1, height);
    this.banks = banks.sort((a, b) => a.y - b.y);
    this.density = clamp(Math.round(width * height / 10500), 45, 215);
  }

  /** @brief Seed the sky on first mount. A clear starts again from above the viewport. */
  populate() {
    for (let i = 0; i < this.density; i++) this.addFlake(Math.random() * this.height, 1);
  }

  /** @brief Add one drifting crystal, with nearby flakes appearing larger and faster. */
  addFlake(y, growth = 0) {
    const r = .9 + Math.random() * 1.6;
    this.flakes.push({
      x: Math.random() * this.width, y, r, growth, vx: Math.random() * 18 - 9, vy: 16 + 24 * r,
      spin: Math.random() * 6.28, crystal: Math.random() < .085, area: r * 17, tossed: false,
    });
  }

  /** @brief Sweep across fast pointer moves so a quick flick also picks up snow. */
  scoop(x, y, fromX = x, fromY = y) {
    const direction = Math.sign(x - fromX);
    const steps = Math.max(1, Math.ceil(Math.hypot(x - fromX, y - fromY) / CELL));
    for (let i = 1; i <= steps; i++) {
      const sx = fromX + (x - fromX) * i / steps;
      const sy = fromY + (y - fromY) * i / steps;
      for (const bank of this.banks) {
        const room = MAX_LOAD - this.load;
        const cut = bank.scoop(sx, sy, direction ? Infinity : room);
        if (!cut) continue;
        // Keep pushing on a long drag even when the scoop is already full.
        const taken = direction ? Math.min(room, cut * .7) : cut;
        this.load += taken;
        if (cut > taken) {
          const spill = bank.push(sx, direction, cut - taken);
          if (spill > 0 && bank.y < this.height - 1) {
            this.spill(sx + direction * SCOOP_RADIUS, bank.y, direction, spill);
          }
        }
      }
    }
  }

  /** @brief Powder pushed over an edge can settle on a lower control. */
  spill(x, y, direction, area) {
    // Reserve enough particles for releasing a full shovel after a long push.
    const available = MAX_FLAKES - this.flakes.length - Math.ceil(MAX_LOAD / 12);
    if (available <= 0) return;
    const count = Math.min(available, Math.ceil(area / 16));
    for (let i = 0; i < count; i++) {
      this.flakes.push({
        x, y: y + 1, vx: direction * (25 + Math.random() * 90), vy: Math.random() * 60,
        r: 1 + Math.random() * 1.6, area: area / count, spin: Math.random() * 6.28,
        tossed: true, crystal: false,
      });
    }
  }

  /** @brief Launch only the collected powder, with an upward impulse even on a click. */
  toss(x, y, vx, vy) {
    if (!this.load) return;
    const count = Math.ceil(this.load / 12);
    // Retire the oldest flakes first on rapid repeated throws.
    const excess = this.flakes.length + count - MAX_FLAKES;
    if (excess > 0) this.flakes.splice(0, excess);
    const speed = clamp(vx * .42, -520, 520);
    const lift = clamp(490 - vy * .34, 340, 850);
    for (let i = 0; i < count; i++) {
      this.flakes.push({
        x: clamp(x + Math.random() * 28 - 14, 0, this.width), y: y - 6,
        vx: speed + Math.random() * 330 - 165, vy: -lift * (.68 + Math.random() * .52),
        r: 1.3 + Math.random() * 2, area: this.load / count, spin: Math.random() * 6.28,
        tossed: true, crystal: false,
      });
    }
    this.load = 0;
  }

  /** @brief Step in seconds. A thrown flake can rise through a shelf and settle on its way down. */
  step(dt, falling) {
    if (falling) {
      // Mix in powder below long menu bars so upper shelves cannot starve lower controls.
      this.spawn += dt * this.density * 112 / this.height;
      while (this.spawn >= 1) {
        if (this.flakes.length < this.density) {
          this.addFlake(Math.random() < .42 ? -6 : Math.random() * this.height * .87);
        }
        this.spawn--;
      }
    }
    let live = 0;
    for (const f of this.flakes) {
      if (!f.tossed && !falling) {
        this.flakes[live++] = f;
        continue;
      }
      const x0 = f.x, y0 = f.y;
      f.spin += dt * 1.35;
      const acceleration = f.tossed ? GRAVITY : 0;
      if (!f.tossed) f.growth = Math.min(1, f.growth + dt * 2);
      f.x += (f.vx + Math.sin(f.spin) * 15) * dt;
      f.y += (f.vy + .5 * acceleration * dt) * dt;
      f.vy += acceleration * dt;
      if (f.x < 0 || f.x > this.width) {
        f.x = clamp(f.x, 0, this.width);
        f.vx = -f.vx * .65;
      }

      // Test the whole downward path, including fast particles crossing a thin ledge.
      if (f.y > y0) {
        for (const bank of this.banks) {
          if (bank.y < y0 || bank.y - bank.limit > f.y) continue;
          const x = x0 + (f.x - x0) * Math.min(1, (bank.y - y0) / (f.y - y0));
          if (x < bank.x || x >= bank.x + bank.width) continue;
          const top = bank.y - bank.depth[Math.floor((x - bank.x) / CELL)];
          if (y0 > top || f.y < top) continue;
          f.area = bank.land(x, f.area);
          if (!f.area) break;
        }
      }
      if (f.area > 0 && f.y <= this.height) this.flakes[live++] = f;
    }
    this.flakes.length = live;
  }

  /** @brief Clear airborne, resting and carried snow together. */
  clear() {
    this.flakes.length = 0;
    this.load = this.spawn = 0;
    for (const bank of this.banks) bank.depth.fill(0);
  }
}
