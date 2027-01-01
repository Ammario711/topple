import test from "node:test";
import assert from "node:assert/strict";
import {
  WIDTH, HEIGHT, REACH, MIN_SPACING, MAX_DOMINOES, FALL_TIME,
  PRESETS, preset, History, makeDomino, clone, place, aim, aimAt,
  rotate, move, remove, hits, targets, simulate, fallProgress,
  gapAhead, encode, decode, equal, angleDiff, matchPreset, distance,
} from "../src/rally.js";

const reached = (times) => times.flatMap((t, i) => t === null ? [] : [i]);
const nearAngle = (a, b) => assert.ok(Math.abs(angleDiff(a, b)) < 0.03, a + " != " + b);

test("placing dominoes automatically connects a new rally", () => {
  const list = [];
  assert.equal(place(list, 60, 400), 0);
  nearAngle(list[0].angle, -Math.PI / 2);
  assert.equal(place(list, 90, 400), 1);
  nearAngle(list[0].angle, 0);
  nearAngle(list[1].angle, 0);
  assert.equal(place(list, 110, 378), 2);
  assert.deepEqual(reached(simulate(list, 0)), [0, 1, 2]);
});

test("placement rejects overlaps, outside positions, and a full table", () => {
  const list = [];
  place(list, 100, 100);
  const before = clone(list);
  assert.equal(place(list, 105, 100), -1);
  assert.equal(place(list, -1, 100), -1);
  assert.equal(place(list, 100, HEIGHT), -1);
  assert.equal(place(list, NaN, 100), -1);
  assert.deepEqual(list, before);

  const full = [];
  for (let y = 30; y < HEIGHT - 20 && full.length < MAX_DOMINOES; y += 30) {
    for (let x = 30; x < WIDTH - 20 && full.length < MAX_DOMINOES; x += 30) full.push(makeDomino(x, y, 0));
  }
  assert.equal(full.length, MAX_DOMINOES);
  assert.equal(place(full, 45, 45), -1);
});

test("aiming preserves a deliberate direction and supports rotating", () => {
  const list = [];
  place(list, 100, 200);
  assert.ok(aimAt(list, 0, 100, 210));
  nearAngle(list[0].angle, Math.PI / 2);
  assert.equal(list[0].auto, false);
  place(list, 130, 200);
  nearAngle(list[0].angle, Math.PI / 2);
  assert.deepEqual(targets(list, 0), []);
  aim(list, 0, 0);
  assert.deepEqual(targets(list, 0), [1]);
  rotate(list, 0, 64);
  nearAngle(list[0].angle, Math.PI / 2);
  rotate(list, 0, -64);
  nearAngle(list[0].angle, 0);
  assert.equal(aim(list, 99, 1), false);
  assert.equal(aimAt(list, 0, list[0].x, list[0].y), false);
});

test("branching from a selected domino keeps its existing connection", () => {
  const list = [];
  place(list, 180, 400);
  place(list, 180, 370);
  place(list, 154, 345, 1);
  nearAngle(list[1].angle, Math.atan2(-25, -26));

  const chain = preset(1);
  const original = chain[3].angle;
  const d = chain[3];
  const i = place(chain, d.x + 30, d.y + 15, 3);
  assert.ok(i > 0);
  assert.equal(chain[3].angle, original);
});

test("moving and removing dominoes respect bounds and neighbours", () => {
  const list = [makeDomino(100, 100, 0), makeDomino(130, 100, 0)];
  assert.equal(move(list, 0, 125, 100), false);
  assert.equal(move(list, 0, 0, 0), false);
  assert.equal(move(list, 0, 100, 200), true);
  assert.equal(list[0].y, 200);
  assert.equal(remove(list, 0), true);
  assert.equal(list.length, 1);
  assert.equal(list[0].x, 130);
  assert.equal(remove(list, 4), false);
});

test("a falling domino hits only forward targets within reach", () => {
  const a = makeDomino(100, 100, 0);
  assert.equal(hits(a, makeDomino(100 + REACH, 100, 0)), true);
  assert.equal(hits(a, makeDomino(101 + REACH, 100, 0)), false);
  assert.equal(hits(a, makeDomino(130, 115, 0)), true);
  assert.equal(hits(a, makeDomino(100, 130, 0)), false);
  assert.equal(hits(a, makeDomino(70, 100, 0)), false);
  assert.equal(hits(a, a), false);
});

test("a chain propagates with staggered timing and animated falls", () => {
  const list = Array.from({ length: 6 }, (_, i) => makeDomino(50 + i * 30, 200, 0));
  const times = simulate(list, 0);
  assert.deepEqual(reached(times), [0, 1, 2, 3, 4, 5]);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1]);
  assert.equal(fallProgress(-1), 0);
  assert.equal(fallProgress(0), 0);
  assert.ok(fallProgress(FALL_TIME / 2) > 0 && fallProgress(FALL_TIME / 2) < 1);
  assert.equal(fallProgress(FALL_TIME), 1);
  assert.equal(fallProgress(FALL_TIME * 2), 1);
});

test("a gap stops the chain and inserting a domino bridges it", () => {
  const list = [
    makeDomino(50, 200, 0),
    makeDomino(80, 200, 0),
    makeDomino(150, 200, 0),
    makeDomino(180, 200, 0),
  ];
  assert.deepEqual(reached(simulate(list, 0)), [0, 1]);
  assert.equal(gapAhead(list, 1), 2);
  list.push(makeDomino(115, 200, 0));
  assert.deepEqual(reached(simulate(list, 0)), [0, 1, 2, 3, 4]);
  assert.equal(gapAhead(list, 1), -1);
});

test("simulation handles loops, blocked dominoes, and invalid starts", () => {
  const list = [
    makeDomino(100, 100, 0),
    makeDomino(130, 100, Math.PI),
    makeDomino(250, 250, 0),
  ];
  assert.deepEqual(reached(simulate(list, 0)), [0, 1]);
  assert.deepEqual(reached(simulate(list, 0, [1])), [0]);
  assert.deepEqual(reached(simulate(list, 0, [0])), []);
  assert.deepEqual(reached(simulate(list, -1)), []);
  assert.deepEqual(simulate([], 0), []);
});

test("all four presets are valid and behave as described", () => {
  assert.deepEqual(PRESETS.map((p) => p.id), ["fork", "straight", "curve", "gap"]);
  for (let k = 0; k < PRESETS.length; k++) {
    const list = preset(k);
    assert.ok(list.length >= 10);
    assert.deepEqual(decode(encode(list)), list);
    assert.equal(matchPreset(list), k);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) assert.ok(distance(list[i], list[j]) >= MIN_SPACING);
    }
    const fallen = reached(simulate(list, 0));
    if (PRESETS[k].id === "gap") {
      assert.ok(fallen.length > 1 && fallen.length < list.length);
      assert.ok(list.some((_, i) => gapAhead(list, i) >= 0));
    } else {
      assert.equal(fallen.length, list.length, PRESETS[k].id);
      assert.ok(list.every((_, i) => gapAhead(list, i) < 0));
    }
  }
  const fork = preset(0);
  assert.ok(fork.some((_, i) => targets(fork, i).length >= 2));
  const copy = preset(0);
  copy[0].x++;
  assert.notEqual(copy[0].x, preset(0)[0].x);
});

test("undo history stores independent snapshots and limits its size", () => {
  const h = new History(2);
  const list = preset(1);
  h.push(list);
  const first = clone(list);
  remove(list, 0);
  h.push(list);
  const second = clone(list);
  list.length = 0;
  h.push(list);
  assert.equal(h.size, 2);
  assert.deepEqual(h.undo(), []);
  assert.deepEqual(h.undo(), second);
  assert.equal(h.undo(), null);
  assert.equal(first.length, second.length + 1);
});

test("share encoding round-trips empty, preset, and maximum layouts", () => {
  const layouts = [[], ...PRESETS.map((_, i) => preset(i)), [
    makeDomino(20, 20, 0, true),
    makeDomino(WIDTH - 20, HEIGHT - 20, Math.PI * 1.5, false),
    makeDomino(100, 200, -0.4, true),
  ]];
  const full = [];
  for (let y = 30; full.length < MAX_DOMINOES; y += 30) {
    for (let x = 30; x < WIDTH - 20 && full.length < MAX_DOMINOES; x += 30) full.push(makeDomino(x, y, 1));
  }
  layouts.push(full);
  for (const list of layouts) {
    const code = encode(list);
    assert.match(code, /^1\.[A-Za-z0-9_-]*$/);
    assert.deepEqual(decode(code), list);
    assert.deepEqual(decode("#" + code), list);
    assert.ok(equal(decode(code), list));
  }
});

test("share decoding rejects malformed and impossible layouts", () => {
  const valid = encode([makeDomino(100, 100, 0)]);
  const pack = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n >>> 0);
    return "1." + b.toString("base64url");
  };
  const junk = [
    null, undefined, 12, {}, "", "#", "1", "2.", "1.?", "1.a", "1.AAAA",
    valid + "=", valid + "A", " " + valid, "1." + "A".repeat(1000),
    pack(0),
    pack((100 << 22) | (100 << 12) | 1),
    pack((100 << 22) | (900 << 12)),
    encode([makeDomino(100, 100, 0), makeDomino(100, 100, 0)]),
    encode([makeDomino(100, 100, 0), makeDomino(105, 100, 0)]),
  ];
  for (const value of junk) assert.equal(decode(value), null, String(value));
  assert.ok(decode(valid));

  // Change unused trailing base64 bits without changing the decoded bytes.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const last = alphabet.indexOf(valid.at(-1));
  const nonCanonical = valid.slice(0, -1) + alphabet[last ^ 1];
  assert.equal(decode(nonCanonical), null);
});
