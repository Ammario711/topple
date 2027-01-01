// Pure domino-rally model. No DOM, audio, or storage access.

export const WIDTH = 360;
export const HEIGHT = 520;
export const MARGIN = 20;
export const REACH = 46;
export const MIN_SPACING = 16;
export const MAX_DOMINOES = 120;
export const HALF_CONE = (52 * Math.PI) / 180;
export const FALL_TIME = 340;
export const TAU = Math.PI * 2;

export function normalizeAngle(a) {
  return ((a % TAU) + TAU) % TAU;
}

export function angleSteps(a) {
  return ((Math.round((normalizeAngle(a) / TAU) * 256) % 256) + 256) % 256;
}

export function quantizeAngle(a) {
  return (angleSteps(a) / 256) * TAU;
}

export function makeDomino(x, y, angle = -Math.PI / 2, auto = false) {
  return { x: Math.round(x), y: Math.round(y), angle: quantizeAngle(angle), auto: !!auto };
}

export function clone(list) {
  return list.map((d) => ({ x: d.x, y: d.y, angle: d.angle, auto: !!d.auto }));
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function angleDiff(a, b) {
  const d = normalizeAngle(a - b);
  return d > Math.PI ? d - TAU : d;
}

export function inBounds(x, y) {
  return Number.isFinite(x) && Number.isFinite(y) &&
    x >= MARGIN && x <= WIDTH - MARGIN && y >= MARGIN && y <= HEIGHT - MARGIN;
}

export function placementError(list, x, y, ignore = -1) {
  if (!inBounds(x, y)) return "Place dominoes inside the inlaid border";
  if (ignore < 0 && list.length >= MAX_DOMINOES) return "The table holds up to " + MAX_DOMINOES + " dominoes";
  const p = { x: Math.round(x), y: Math.round(y) };
  for (let i = 0; i < list.length; i++) {
    if (i !== ignore && distance(list[i], p) < MIN_SPACING) return "Leave a little room between dominoes";
  }
  return null;
}

// New dominoes continue from the last one, or from a selected one when branching.
// Returns the new index, or -1 if placement is not allowed.
export function place(list, x, y, anchorIndex = -1) {
  if (placementError(list, x, y)) return -1;
  const ai = validIndex(list, anchorIndex) ? anchorIndex : list.length - 1;
  const anchor = list[ai];
  let angle = anchor ? anchor.angle : -Math.PI / 2;
  if (anchor) {
    const dx = Math.round(x) - anchor.x;
    const dy = Math.round(y) - anchor.y;
    const toward = Math.atan2(dy, dx);
    if (Math.hypot(dx, dy) <= 150) {
      angle = toward;
      // Connect an automatically aimed end to the next domino.
      // Preserve manual aim and existing connections when making a branch.
      if (anchor.auto && targets(list, ai).length === 0) {
        anchor.angle = quantizeAngle(toward);
      }
    }
  }
  list.push(makeDomino(x, y, angle, true));
  return list.length - 1;
}

export function validIndex(list, i) {
  return Number.isInteger(i) && i >= 0 && i < list.length;
}

export function aim(list, i, angle) {
  if (!validIndex(list, i) || !Number.isFinite(angle)) return false;
  const next = quantizeAngle(angle);
  const changed = list[i].angle !== next || list[i].auto;
  list[i].angle = next;
  list[i].auto = false;
  return changed;
}

export function aimAt(list, i, x, y) {
  if (!validIndex(list, i)) return false;
  const d = list[i];
  if (Math.hypot(x - d.x, y - d.y) < 0.001) return false;
  return aim(list, i, Math.atan2(y - d.y, x - d.x));
}

export function rotate(list, i, steps) {
  if (!validIndex(list, i) || !Number.isFinite(steps)) return false;
  return aim(list, i, list[i].angle + (steps * TAU) / 256);
}

export function move(list, i, x, y) {
  if (!validIndex(list, i) || placementError(list, x, y, i)) return false;
  list[i].x = Math.round(x);
  list[i].y = Math.round(y);
  return true;
}

export function remove(list, i) {
  if (!validIndex(list, i)) return false;
  list.splice(i, 1);
  return true;
}

export function hits(a, b) {
  if (a === b) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || dist > REACH) return false;
  const delta = Math.abs(angleDiff(Math.atan2(dy, dx), a.angle));
  return delta <= HALF_CONE + 1e-9;
}

export function targets(list, i) {
  if (!validIndex(list, i)) return [];
  const out = [];
  for (let j = 0; j < list.length; j++) {
    if (i !== j && hits(list[i], list[j])) out.push(j);
  }
  return out.sort((a, b) => distance(list[i], list[a]) - distance(list[i], list[b]));
}

// Earliest start time (ms) for every domino reached from a flick.
// alreadyFallen dominoes do not take part in a new chain.
export function simulate(list, start, alreadyFallen = []) {
  const times = Array(list.length).fill(null);
  if (!validIndex(list, start)) return times;
  const blocked = new Set(alreadyFallen);
  if (blocked.has(start)) return times;
  const best = Array(list.length).fill(Infinity);
  const done = new Set();
  best[start] = 0;
  while (true) {
    let i = -1;
    for (let j = 0; j < list.length; j++) {
      if (!done.has(j) && best[j] < Infinity && (i < 0 || best[j] < best[i])) i = j;
    }
    if (i < 0) break;
    done.add(i);
    times[i] = best[i];
    for (const j of targets(list, i)) {
      if (done.has(j) || blocked.has(j)) continue;
      const delay = 75 + (distance(list[i], list[j]) / REACH) * 100;
      if (best[i] + delay < best[j]) best[j] = best[i] + delay;
    }
  }
  return times;
}

export function fallProgress(elapsed) {
  if (elapsed == null || elapsed < 0) return 0;
  const p = Math.min(1, elapsed / FALL_TIME);
  // Gravity: a slow start, then accelerating into the table.
  return p * p;
}

// Nearest domino ahead that is just out of reach, for drawing a visible gap.
export function gapAhead(list, i) {
  if (!validIndex(list, i) || targets(list, i).length) return -1;
  const a = list[i];
  let best = -1;
  let bestDist = Infinity;
  for (let j = 0; j < list.length; j++) {
    if (i === j) continue;
    const b = list[j];
    const dist = distance(a, b);
    if (dist <= REACH || dist > 110) continue;
    const delta = Math.abs(angleDiff(Math.atan2(b.y - a.y, b.x - a.x), a.angle));
    // Two separate branches facing each other are not a missing link.
    const continues = Math.abs(angleDiff(b.angle, a.angle)) <= Math.PI / 2;
    if (delta <= HALF_CONE && continues && dist < bestDist) {
      best = j;
      bestDist = dist;
    }
  }
  return best;
}

function alongCurve(fn, spacing = 28) {
  // Sample a parametric curve, then place dominoes at equal arc-length steps.
  const samples = [];
  const n = 1000;
  let length = 0;
  for (let i = 0; i <= n; i++) {
    const p = fn(i / n);
    if (i) length += Math.hypot(p[0] - samples[i - 1].x, p[1] - samples[i - 1].y);
    samples.push({ x: p[0], y: p[1], s: length });
  }
  const count = Math.max(2, Math.round(length / spacing) + 1);
  const out = [];
  let k = 1;
  for (let i = 0; i < count; i++) {
    const s = (length * i) / (count - 1);
    while (k < n && samples[k].s < s) k++;
    const a = samples[k - 1], b = samples[k];
    const t = b.s === a.s ? 0 : (s - a.s) / (b.s - a.s);
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return pointAlong(out);
}

function pointAlong(points) {
  return points.map((p, i) => {
    let angle;
    if (i < points.length - 1) angle = Math.atan2(points[i + 1].y - p.y, points[i + 1].x - p.x);
    else angle = Math.atan2(p.y - points[i - 1].y, p.x - points[i - 1].x);
    return makeDomino(p.x, p.y, angle, false);
  });
}

function line(x1, y1, x2, y2, spacing = 28) {
  const count = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) / spacing) + 1);
  return pointAlong(Array.from({ length: count }, (_, i) => ({
    x: x1 + ((x2 - x1) * i) / (count - 1),
    y: y1 + ((y2 - y1) * i) / (count - 1),
  })));
}

function bezier(p0, p1, p2, p3) {
  return (t) => {
    const u = 1 - t;
    return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
  };
}

function straight() {
  return line(100, 424, 258, 54, 28);
}

function curve() {
  return alongCurve((t) => [180 + 100 * Math.sin((t - 0.5) * Math.PI * 1.7), 438 - t * 396], 27);
}

function gap() {
  const first = alongCurve(bezier([80, 434], [80, 330], [200, 350], [204, 280]), 28);
  const second = alongCurve(bezier([218, 204], [232, 136], [120, 130], [112, 46]), 28);
  const last = first[first.length - 1];
  last.angle = quantizeAngle(Math.atan2(second[0].y - last.y, second[0].x - last.x));
  return [...first, ...second];
}

function fork() {
  const trunk = line(180, 438, 180, 294, 28);
  const split = trunk[trunk.length - 1];
  const left = alongCurve(bezier([154, 269], [60, 240], [70, 150], [108, 46]), 27);
  const right = left.map((d) => makeDomino(WIDTH - d.x, d.y, Math.PI - d.angle, false));
  // The first branch dominoes on both sides sit inside the splitter's cone.
  split.angle = quantizeAngle(-Math.PI / 2);
  left[left.length - 1].angle = quantizeAngle(-Math.PI / 2);
  right[right.length - 1].angle = quantizeAngle(-Math.PI / 2);
  return [...trunk, ...left, ...right];
}

export const PRESETS = [
  { id: "fork", title: "Split the rally", description: "One chain splits into two.", build: fork },
  { id: "straight", title: "Straight shot", description: "A straight chain with even spacing.", build: straight },
  { id: "curve", title: "Gentle S", description: "Each domino turns a little toward the next.", build: curve },
  { id: "gap", title: "Mind the gap", description: "Add a domino to bridge the gap.", build: gap },
];

export function preset(index) {
  const p = PRESETS[((index % PRESETS.length) + PRESETS.length) % PRESETS.length];
  const built = p.build();
  // The starting layouts were drawn on a 360 × 480 board; extend them
  // to use the taller table.
  for (let i = 0; i < built.length; i++) {
    built[i].y = Math.round(built[i].y * HEIGHT / 480);
  }
  const original = p.build();
  for (let i = 0; i < built.length - 1; i++) {
    // Recompute each direction from the stretched neighbours while retaining
    // the original preset topology.
    const ts = targets(original, i);
    if (ts.length === 1) {
      const j = ts[0];
      built[i].angle = quantizeAngle(Math.atan2(built[j].y - built[i].y, built[j].x - built[i].x));
    } else if (ts.length === 0) {
      const o = original[i];
      built[i].angle = quantizeAngle(Math.atan2(Math.sin(o.angle) * HEIGHT / 480, Math.cos(o.angle)));
    }
  }
  const last = built.length - 1;
  if (!targets(original, last).length) {
    const o = original[last];
    built[last].angle = quantizeAngle(Math.atan2(Math.sin(o.angle) * HEIGHT / 480, Math.cos(o.angle)));
  }
  built.forEach((d, i) => { d.auto = targets(built, i).length === 0; });
  return built;
}

export class History {
  constructor(limit = 80) {
    this.limit = limit;
    this.stack = [];
  }
  push(list) {
    this.stack.push(clone(list));
    if (this.stack.length > this.limit) this.stack.shift();
  }
  undo() {
    return this.stack.pop() || null;
  }
  get size() {
    return this.stack.length;
  }
}

// Share format: "1." + base64url. Four bytes per domino:
// 10 bits x, 10 bits y, 8 bits direction, 1 bit automatic aim, 3 reserved bits.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function toBase64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1] || 0;
    const c = bytes[i + 2] || 0;
    const n = (a << 16) | (b << 8) | c;
    out += ALPHABET[(n >> 18) & 63];
    out += ALPHABET[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += ALPHABET[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += ALPHABET[n & 63];
  }
  return out;
}

function fromBase64(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const out = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of text) {
    buffer = (buffer << 6) | ALPHABET.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 255);
    }
    buffer &= (1 << bits) - 1;
  }
  // Reject non-canonical trailing bits.
  if (toBase64(out) !== text) return null;
  return out;
}

export function encode(list) {
  const bytes = [];
  for (const d of list) {
    const n = ((d.x << 22) | (d.y << 12) | (angleSteps(d.angle) << 4) | (d.auto ? 8 : 0)) >>> 0;
    bytes.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  }
  return "1." + toBase64(bytes);
}

export function decode(text) {
  if (typeof text !== "string" || text.length > 650) return null;
  const s = text.startsWith("#") ? text.slice(1) : text;
  if (!s.startsWith("1.")) return null;
  const bytes = fromBase64(s.slice(2));
  if (!bytes || bytes.length % 4 !== 0 || bytes.length / 4 > MAX_DOMINOES) return null;
  const list = [];
  for (let i = 0; i < bytes.length; i += 4) {
    const n = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    if (n & 7) return null;
    const x = (n >>> 22) & 1023;
    const y = (n >>> 12) & 1023;
    const a = (n >>> 4) & 255;
    if (!inBounds(x, y) || placementError(list, x, y)) return null;
    list.push({ x, y, angle: (a / 256) * TAU, auto: !!(n & 8) });
  }
  return list;
}

export function equal(a, b) {
  return a.length === b.length && encode(a) === encode(b);
}

export function matchPreset(list) {
  const key = encode(list);
  return PRESETS.findIndex((_, i) => encode(preset(i)) === key);
}
