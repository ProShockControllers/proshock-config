import assert from "node:assert/strict";
import test from "node:test";
import { SnowBank, SnowField } from "./snow.js";
import { drawSnow } from "./snow-render.js";

/** @brief A narrow control floats above a full-width bottom menu. */
function scene() {
  const field = new SnowField();
  const menu = new SnowBank(400, 18, false);
  const card = new SnowBank(120, 10, false);
  menu.place(0, 350, 400);
  card.place(100, 140, 120);
  field.layout(400, 360, [menu, card]);
  return { field, menu, card };
}

function powder(x, y, vy) {
  return { x, y, vx: 0, vy, area: 10, spin: 0, tossed: true };
}

test("fast flakes land on the first crossed edge and miss outside the card", () => {
  const { field, card, menu } = scene();
  field.flakes.push(powder(150, 124, 700), powder(300, 124, 700));
  field.step(.05, false);
  assert.equal(field.flakes.length, 1);
  assert.ok(card.depth[12] > 0);
  assert.ok(menu.depth.every(v => v === 0));
  for (let i = 0; i < 10; i++) field.step(.05, false);
  assert.equal(field.flakes.length, 0);
  assert.ok(menu.depth.some(v => v > 0));
});

test("ascending powder passes through a ledge and settles on the way down", () => {
  const { field, card } = scene();
  field.flakes.push(powder(150, 148, -160));
  field.step(.08, false);
  assert.ok(field.flakes[0].y < 140);
  assert.ok(card.depth.every(v => v === 0));
  for (let i = 0; i < 20; i++) field.step(.03, false);
  assert.equal(field.flakes.length, 0);
  assert.ok(card.depth.some(v => v > 0));
});

test("a sweep carves a local gap and only the removed volume can be thrown", () => {
  const { field, menu, card } = scene();
  field.toss(200, 300, 0, 0);
  assert.equal(field.flakes.length, 0);
  menu.depth.fill(6);
  field.scoop(150, 342, 50, 342);
  const removed = menu.depth.reduce((total, height) => total + (6 - height) * 4, 0);
  assert.ok(removed > 0);
  // Pushed snow is stored in single-precision cells.
  assert.ok(Math.abs(field.load - removed) < .001);
  assert.equal(menu.depth[13], 0);
  assert.equal(menu.depth[75], 6);
  assert.ok(card.depth.every(v => v === 0));
  field.toss(150, 300, 800, -600);
  assert.equal(field.load, 0);
  assert.ok(field.flakes.every(f => f.vx > 0 && f.vy < 0));
  assert.ok(Math.abs(field.flakes.reduce((total, f) => total + f.area, 0) - removed) < .001);
});

test("a loaded shovel pushes a ridge in either direction without taking extra snow", () => {
  for (const sign of [1, -1]) {
    const { field, menu } = scene();
    menu.depth.fill(4);
    assert.equal(field.shovelFrame, 0);
    field.scoop(200, 348);
    assert.equal(field.shovelFrame, 1);
    const end = 200 + sign * 140;
    field.scoop(end, 348, 200, 348);
    assert.equal(field.shovelFrame, 2);
    assert.equal(menu.depth[Math.floor((end - sign * 20) / 4)], 0);
    assert.ok(menu.depth[Math.floor((end + sign * 26) / 4)] > 4);
    const loaded = field.load;
    field.scoop(end + sign * 36, 348, end, 348);
    assert.equal(field.load, loaded);
    assert.ok(field.flakes.some(f => f.y > menu.y && f.vx * sign > 0));
    field.toss(end, 348, 0, 0);
    assert.equal(field.shovelFrame, 0);
  }
});

test("layout moves the drift with its control, caps depth and clear removes all snow", () => {
  const { field, menu, card } = scene();
  for (let i = 0; i < 100; i++) card.land(150, 50);
  assert.ok(card.depth.every(v => v <= 10));
  assert.ok(card.land(150, 50) > 0);
  card.place(160, 230, 240);
  assert.ok(card.depth[25] > 0);
  field.scoop(260, 220);
  assert.ok(field.load > 0);
  field.populate();
  menu.depth.fill(5);
  field.clear();
  field.step(.03, false);
  assert.equal(field.load, 0);
  assert.equal(field.flakes.length, 0);
  assert.ok(field.banks.every(bank => bank.depth.every(v => v === 0)));
});

test("pause hides ambient flakes without removing them or hiding shoveled snow", () => {
  const field = new SnowField();
  field.layout(400, 360, []);
  field.addFlake(50, 1);
  field.flakes[0].crystal = false;
  field.flakes.push(powder(100, 90, -100));
  const arcs = [];
  const ctx = {
    clearRect() { arcs.length = 0; }, beginPath() {}, moveTo() {}, fill() {},
    arc(x, y) { arcs.push(y); },
  };
  field.step(.03, false);
  drawSnow(ctx, field, false, true);
  assert.equal(arcs.length, 1);
  assert.ok(arcs[0] < 90);
  drawSnow(ctx, field, false, false);
  assert.equal(arcs.length, 2);
  assert.equal(arcs[0], 50);
});

test("while paused a clear stays empty, and resumed snow grows on both levels", () => {
  const { field, menu, card } = scene();
  field.clear();
  for (let i = 0; i < 200; i++) field.step(1/30, false);
  assert.equal(field.flakes.length, 0);
  for (let i = 0; i < 1800; i++) field.step(1/30, true);
  assert.ok(card.depth.some(v => v > 0));
  assert.ok(menu.depth.some(v => v > 0));
  assert.ok(field.flakes.length <= field.density);
});
