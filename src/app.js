import {
  WIDTH, HEIGHT, MARGIN, REACH, HALF_CONE, FALL_TIME, TAU,
  PRESETS, preset, History, clone, place, aim, rotate, move, remove,
  placementError, targets, simulate, fallProgress, gapAhead, encode, decode,
  equal, matchPreset,
} from "./rally.js";

const $ = (id) => document.getElementById(id);
const stage = $("stage");
const c = stage.getContext("2d");
const STORE = "topple.v0";
const history = new History();

let list = preset(0);
let selected = -1;
let mode = "lay";
let moving = false;
let presetIndex = 0;
let muted = false;
let gesture = null;
let starts = [];
let sounded = new Set();
let clock = 0;
let lastFrame = 0;
let dirty = true;

let W = 1, H = 1, DPR = 1;
let view = { scale: 1, cx: 0, cy: 0, rotated: false };
const wood = document.createElement("canvas");

let audio = null;
let noiseBuffer = null;
let master = null;
let lastSound = 0;
let initialMessage = "";

function load() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORE) || "null");
  } catch { /* unavailable or broken storage */ }
  if (saved && typeof saved === "object") {
    const g = decode(saved.rally);
    if (g) list = g;
    if (typeof saved.muted === "boolean") muted = saved.muted;
  }
  if (location.hash) {
    const shared = decode(location.hash);
    if (shared) list = shared;
    else initialMessage = "That rally link is invalid. Your own table is still here.";
  }
  const match = matchPreset(list);
  presetIndex = match >= 0 ? match : 0;
  starts = list.map(() => null);
}

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ rally: encode(list), muted }));
  } catch { /* private browsing */ }
}

function dropStaleHash() {
  if (location.hash) {
    try { window.history.replaceState(null, "", location.pathname + location.search); } catch { /* ignore */ }
  }
}

let toastTimer = 0;
function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
}

// ---------- state ----------

function anyFallen() {
  return starts.some((s) => s !== null);
}

function running() {
  return starts.some((s) => s !== null && clock < s + FALL_TIME);
}

function reset() {
  starts = list.map(() => null);
  sounded = new Set();
  clock = 0;
  dirty = true;
}

function prepareEdit() {
  if (anyFallen()) reset();
}

function commit(before) {
  if (equal(before, list)) {
    sync();
    return false;
  }
  $("toast").classList.remove("show");
  history.push(before);
  dropStaleHash();
  save();
  sync();
  return true;
}

function edit(fn, sound = true) {
  if (gesture) return false;
  const before = clone(list);
  prepareEdit();
  const result = fn();
  if (starts.length !== list.length) reset();
  const changed = commit(before);
  if (changed && sound) clack(0.35);
  return result !== false && changed;
}

function standUp() {
  reset();
  sync();
}

function sync() {
  if (selected >= list.length) selected = -1;
  const match = matchPreset(list);
  if (match >= 0) presetIndex = match;
  const fallen = starts.filter((s) => s !== null && s <= clock).length;
  $("count").textContent = anyFallen()
    ? fallen + " / " + list.length + " down"
    : list.length + (list.length === 1 ? " domino" : " dominoes");

  for (const m of ["lay", "tip", "erase"]) {
    $("mode-" + m).setAttribute("aria-pressed", String(mode === m));
  }
  const showSelection = selected >= 0 && mode === "lay";
  $("presets").hidden = showSelection;
  $("selection").hidden = !showSelection;
  $("btn-move").setAttribute("aria-pressed", String(moving));
  $("btn-undo").disabled = history.size === 0;
  $("btn-clear").disabled = list.length === 0;
  $("btn-reset").disabled = !anyFallen();
  $("btn-play").disabled = list.length === 0 || running();
  $("play-label").textContent = running() ? "Falling…" : anyFallen() ? "Flick again" : "Flick first";
  $("btn-sound").setAttribute("aria-pressed", String(muted));
  $("btn-sound").setAttribute("aria-label", muted ? "Unmute sound" : "Mute sound");
  $("btn-sound").title = muted ? "Sound off" : "Sound on";

  if (match >= 0) {
    $("preset-name").textContent = PRESETS[match].title;
    $("preset-detail").textContent = PRESETS[match].description;
  } else {
    $("preset-name").textContent = list.length ? "Your rally" : "An empty table";
    $("preset-detail").textContent = "Choose a starting rally";
  }

  let hint;
  if (moving) hint = "Tap a new spot or drag to move this domino";
  else if (mode === "tip") hint = "Tap or flick any standing domino to tip it";
  else if (mode === "erase") hint = "Tap or sweep across dominoes to erase";
  else if (selected >= 0) hint = "Drag to aim · fan shows the domino's reach";
  else if (running()) hint = "Watch the chain…";
  else if (anyFallen()) {
    hint = fallen === list.length
      ? "All " + list.length + " down. Stand them up to play again."
      : fallen + " of " + list.length + " fell. Try bridging the gap.";
  } else if (!list.length) hint = "Tap the table to stand your first domino";
  else hint = "Tap to add · drag to aim · tap a domino to edit";
  $("hint").textContent = hint;
  dirty = true;
}

function setMode(next) {
  finishGesture();
  mode = next;
  selected = -1;
  moving = false;
  sync();
}

function start(index) {
  if (index < 0 || index >= list.length) return;
  if (starts[index] !== null) {
    toast("Stand the dominoes up to start this one again");
    return;
  }
  const blocked = [];
  starts.forEach((s, i) => { if (s !== null) blocked.push(i); });
  const times = simulate(list, index, blocked);
  times.forEach((t, i) => {
    if (t !== null) starts[i] = clock + t;
  });
  selected = -1;
  moving = false;
  sync();
}

function cyclePreset(delta) {
  const current = matchPreset(list);
  const next = current >= 0
    ? (current + delta + PRESETS.length) % PRESETS.length
    : (delta > 0 ? (presetIndex + 1) % PRESETS.length : presetIndex);
  presetIndex = next;
  edit(() => {
    list = preset(next);
    selected = -1;
    moving = false;
    mode = "lay";
    reset();
  });
  sync();
}

// ---------- audio ----------

function unlockAudio() {
  if (muted) return;
  try {
    if (!audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audio = new AC();
      master = audio.createDynamicsCompressor();
      master.threshold.value = -16;
      master.knee.value = 12;
      master.ratio.value = 5;
      master.connect(audio.destination);
      noiseBuffer = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.12), audio.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch { /* audio is optional */ }
}

function clack(strength = 1, index = 0) {
  if (muted || !audio || audio.state !== "running") return;
  const now = performance.now();
  if (now - lastSound < 18) return;
  lastSound = now;
  const t = audio.currentTime;
  const variation = 1 + (((index * 7) % 11) - 5) * 0.018;

  const src = audio.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audio.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = 1550 * variation;
  filter.Q.value = 1.25;
  const ng = audio.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.linearRampToValueAtTime(0.36 * strength, t + 0.002);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
  src.connect(filter);
  filter.connect(ng);
  ng.connect(master);
  src.start(t);
  src.stop(t + 0.08);

  const osc = audio.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(620 * variation, t);
  osc.frequency.exponentialRampToValueAtTime(290 * variation, t + 0.07);
  const og = audio.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.linearRampToValueAtTime(0.16 * strength, t + 0.002);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  osc.connect(og);
  og.connect(master);
  osc.start(t);
  osc.stop(t + 0.1);
  src.onended = () => { src.disconnect(); filter.disconnect(); ng.disconnect(); };
  osc.onended = () => { osc.disconnect(); og.disconnect(); };
}

document.addEventListener("pointerdown", unlockAudio, true);
document.addEventListener("pointerup", unlockAudio, true);
document.addEventListener("touchend", unlockAudio, true);
document.addEventListener("click", unlockAudio, true);
document.addEventListener("keydown", unlockAudio, true);

// ---------- coordinates ----------

function screen(x, y, z = 0) {
  const dx = x - WIDTH / 2;
  const dy = y - HEIGHT / 2;
  const s = view.scale;
  const px = view.rotated ? view.cx - dy * s : view.cx + dx * s;
  const py = view.rotated ? view.cy + dx * s : view.cy + dy * s;
  return [px - z * s * 0.08, py - z * s * LIFT];
}

const LIFT = 0.40;

function world(sx, sy) {
  const a = (sx - view.cx) / view.scale;
  const b = (sy - view.cy) / view.scale;
  if (view.rotated) return { x: WIDTH / 2 + b, y: HEIGHT / 2 - a };
  return { x: WIDTH / 2 + a, y: HEIGHT / 2 + b };
}

function eventPoint(e) {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function pick(sx, sy) {
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    const fallen = starts[i] !== null && starts[i] <= clock;
    const p = fallen ? fallProgress(clock - starts[i]) : 0;
    const along = 15 * Math.sin(p * Math.PI / 2);
    const base = screen(d.x, d.y);
    const body = screen(d.x + Math.cos(d.angle) * along, d.y + Math.sin(d.angle) * along, fallen ? 14 * (1 - p) + 3 : 13);
    const dist = Math.min(Math.hypot(sx - base[0], sy - base[1]), Math.hypot(sx - body[0], sy - body[1]));
    const radius = Math.max(12, Math.min(22, 15 * view.scale));
    if (dist <= radius && dist < bestScore) {
      bestScore = dist;
      best = i;
    }
  }
  return best;
}

// ---------- pointer input ----------

function eraseAt(sx, sy) {
  const i = pick(sx, sy);
  if (i < 0) return;
  remove(list, i);
  reset();
  selected = -1;
  clack(0.3, i);
  sync();
}

function moveTo(p) {
  if (selected < 0) return;
  const x = Math.max(MARGIN, Math.min(WIDTH - MARGIN, p.x));
  const y = Math.max(MARGIN, Math.min(HEIGHT - MARGIN, p.y));
  move(list, selected, x, y);
  dirty = true;
}

stage.addEventListener("pointerdown", (e) => {
  if (gesture) return;
  if (e.pointerType === "mouse" && e.button !== 0) return;
  e.preventDefault();
  const p = eventPoint(e);
  const w = world(p.x, p.y);
  const hit = pick(p.x, p.y);

  if (mode === "tip") {
    if (hit >= 0) {
      gesture = { id: e.pointerId, type: "tip", index: hit, start: p };
      stage.setPointerCapture(e.pointerId);
    }
    return;
  }

  const before = clone(list);
  gesture = { id: e.pointerId, type: "none", start: p, before, index: hit, dragged: false, previous: selected };

  if (mode === "erase") {
    prepareEdit();
    gesture.type = "erase";
    gesture.last = p;
    eraseAt(p.x, p.y);
  } else if (moving && selected >= 0) {
    prepareEdit();
    gesture.type = "move";
    gesture.index = selected;
    if (hit === selected) {
      gesture.offset = { x: list[selected].x - w.x, y: list[selected].y - w.y };
    } else {
      gesture.offset = { x: 0, y: 0 };
      const err = placementError(list, w.x, w.y, selected);
      if (err) toast(err);
      else move(list, selected, w.x, w.y);
    }
  } else if (hit >= 0) {
    gesture.type = "aim";
    selected = hit;
  } else {
    // Ignore taps outside the playing surface.
    const err = placementError(list, w.x, w.y);
    if (err) {
      if (selected >= 0 && (w.x < 0 || w.y < 0 || w.x > WIDTH || w.y > HEIGHT)) {
        selected = -1;
      } else {
        toast(err);
      }
      gesture.type = "none";
    } else {
      prepareEdit();
      const index = place(list, w.x, w.y, selected);
      gesture.type = "aim";
      gesture.index = index;
      gesture.created = true;
      selected = -1;
      reset();
      clack(0.4, index);
    }
  }
  stage.setPointerCapture(e.pointerId);
  sync();
});

function updateGesture(e) {
  if (!gesture || e.pointerId !== gesture.id) return;
  const p = eventPoint(e);
  const dx = p.x - gesture.start.x;
  const dy = p.y - gesture.start.y;

  if (gesture.type === "erase") {
    const last = gesture.last;
    const steps = Math.max(1, Math.ceil(Math.hypot(p.x - last.x, p.y - last.y) / 6));
    for (let k = 1; k <= steps; k++) {
      eraseAt(last.x + (p.x - last.x) * k / steps, last.y + (p.y - last.y) * k / steps);
    }
    gesture.last = p;
    return;
  }
  if (gesture.type === "move") {
    if (Math.hypot(dx, dy) >= 6 || gesture.dragged) {
      gesture.dragged = true;
      const w = world(p.x, p.y);
      moveTo({ x: w.x + gesture.offset.x, y: w.y + gesture.offset.y });
    }
    return;
  }
  if (gesture.type === "tip") {
    if (Math.hypot(dx, dy) >= 12) {
      const i = gesture.index;
      gesture.type = "done";
      start(i);
    }
    return;
  }
  if (gesture.type === "aim" && Math.hypot(dx, dy) >= 6) {
    const origin = world(gesture.start.x, gesture.start.y);
    const current = world(p.x, p.y);
    gesture.dragged = true;
    prepareEdit();
    aim(list, gesture.index, Math.atan2(current.y - origin.y, current.x - origin.x));
    dirty = true;
  }
}

stage.addEventListener("pointermove", (e) => {
  updateGesture(e);
  if (!gesture && e.pointerType === "mouse") {
    const p = eventPoint(e);
    stage.style.cursor = pick(p.x, p.y) >= 0 ? "pointer" : "crosshair";
  }
});

function finishGesture(e = null, cancelled = false) {
  if (!gesture) return;
  if (e && e.pointerId !== gesture.id) return;
  if (e && !cancelled) updateGesture(e);
  const g = gesture;
  gesture = null;
  if (stage.hasPointerCapture(g.id)) stage.releasePointerCapture(g.id);

  if (g.type === "tip") {
    if (!cancelled) start(g.index);
    sync();
    return;
  }
  if (g.type === "done") {
    sync();
    return;
  }
  if (g.type === "aim" && !g.created && !g.dragged && !cancelled) {
    // Tapping an already selected domino again deselects it.
    if (g.previous === g.index) selected = -1;
  }
  if (g.type === "move" && g.before && !equal(g.before, list)) moving = false;
  if (g.before) {
    if (starts.length !== list.length) reset();
    const changed = commit(g.before);
    if (changed && g.dragged) clack(0.25, Math.max(0, g.index));
  }
  sync();
}

stage.addEventListener("pointerup", (e) => finishGesture(e));
stage.addEventListener("pointercancel", (e) => finishGesture(e, true));
stage.addEventListener("lostpointercapture", (e) => {
  if (gesture && gesture.id === e.pointerId) finishGesture(null, true);
});
stage.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const p = eventPoint(e);
  const i = pick(p.x, p.y);
  if (i >= 0 && e.button === 2) {
    edit(() => { remove(list, i); selected = -1; moving = false; reset(); });
  }
});

// ---------- controls ----------

for (const m of ["lay", "tip", "erase"]) $("mode-" + m).addEventListener("click", () => setMode(m));

$("btn-play").addEventListener("click", () => {
  finishGesture();
  if (!list.length || running()) return;
  if (anyFallen()) reset();
  start(0);
});
$("btn-reset").addEventListener("click", () => { finishGesture(); standUp(); });
$("btn-prev").addEventListener("click", () => { finishGesture(); cyclePreset(-1); });
$("btn-next").addEventListener("click", () => { finishGesture(); cyclePreset(1); });
$("btn-preset").addEventListener("click", () => { finishGesture(); cyclePreset(1); });

function undo() {
  finishGesture();
  const prev = history.undo();
  if (!prev) return;
  list = prev;
  selected = -1;
  moving = false;
  reset();
  dropStaleHash();
  save();
  sync();
}
$("btn-undo").addEventListener("click", undo);

$("btn-clear").addEventListener("click", () => {
  finishGesture();
  if (!list.length) return;
  edit(() => { list = []; selected = -1; moving = false; reset(); }, false);
  toast("Table cleared. Undo brings your rally back.");
});

// 256 direction steps per turn; 21 steps is just under 30 degrees.
$("btn-left").addEventListener("click", () => edit(() => rotate(list, selected, -21)));
$("btn-right").addEventListener("click", () => edit(() => rotate(list, selected, 21)));
$("btn-move").addEventListener("click", () => {
  if (selected < 0) return;
  prepareEdit();
  moving = !moving;
  sync();
});
function removeSelected() {
  if (selected < 0) return;
  edit(() => { remove(list, selected); selected = -1; moving = false; reset(); });
}
$("btn-remove").addEventListener("click", removeSelected);
$("btn-done").addEventListener("click", () => { selected = -1; moving = false; sync(); });

$("btn-sound").addEventListener("click", () => {
  muted = !muted;
  save();
  if (!muted) {
    unlockAudio();
    if (audio) audio.resume().then(() => clack(0.5)).catch(() => {});
  }
  sync();
});

$("btn-share").addEventListener("click", async () => {
  finishGesture();
  const code = encode(list);
  const url = location.origin + location.pathname + "#" + code;
  if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ title: "Topple", text: "Lay a domino rally with your thumb, flick the first one, and watch the chain fall.", url });
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Rally link copied");
  } catch {
    try { window.history.replaceState(null, "", "#" + code); } catch { location.hash = code; }
    toast("Rally link is in the address bar");
  }
});

window.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    undo();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "Escape") {
    selected = -1;
    moving = false;
    sync();
  } else if ((e.key === "Delete" || e.key === "Backspace") && selected >= 0) {
    e.preventDefault();
    removeSelected();
  } else if (selected >= 0 && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown")) {
    e.preventDefault();
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      edit(() => rotate(list, selected, e.key === "ArrowLeft" ? -21 : 21));
    } else {
      // Nudge the selected domino up or down as seen on the screen.
      const delta = e.key === "ArrowUp" ? -2 : 2;
      const d = list[selected];
      edit(() => view.rotated
        ? move(list, selected, d.x + delta, d.y)
        : move(list, selected, d.x, d.y + delta));
    }
  }
});

window.addEventListener("hashchange", () => {
  if (!location.hash) return;
  const shared = decode(location.hash);
  if (!shared) {
    toast("That rally link is invalid. Nothing changed.");
    return;
  }
  finishGesture();
  if (!equal(shared, list)) history.push(list);
  list = shared;
  selected = -1;
  moving = false;
  mode = "lay";
  reset();
  save();
  sync();
});

// Keep the page fixed on iOS, including Safari's own gesture events.
document.addEventListener("touchmove", (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
for (const name of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(name, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });

// ---------- drawing ----------

function rr(ctx, x, y, w, h, r = 2) {
  const radius = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Transform from logical table coordinates into the current canvas.
function tableTransform(ctx) {
  const s = view.scale;
  if (view.rotated) {
    ctx.setTransform(0, s * DPR, -s * DPR, 0,
      DPR * (view.cx + (HEIGHT / 2) * s),
      DPR * (view.cy - (WIDTH / 2) * s));
  } else {
    ctx.setTransform(s * DPR, 0, 0, s * DPR,
      DPR * (view.cx - WIDTH / 2 * s),
      DPR * (view.cy - HEIGHT / 2 * s));
  }
}

function drawWood() {
  wood.width = stage.width;
  wood.height = stage.height;
  const g = wood.getContext("2d");
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, wood.width, wood.height);
  const rand = seeded(711);

  tableTransform(g);
  // Walnut tray.
  g.save();
  g.shadowColor = "rgba(0,0,0,.38)";
  g.shadowBlur = 22 * DPR;
  g.shadowOffsetY = 8 * DPR;
  rr(g, -7, -7, WIDTH + 14, HEIGHT + 14, 19);
  g.fillStyle = "#70472e";
  g.fill();
  g.restore();

  const frame = g.createLinearGradient(-7, -7, WIDTH + 7, HEIGHT + 7);
  frame.addColorStop(0, "#986642");
  frame.addColorStop(.35, "#805333");
  frame.addColorStop(.7, "#6d432b");
  frame.addColorStop(1, "#8b5938");
  rr(g, -7, -7, WIDTH + 14, HEIGHT + 14, 19);
  g.fillStyle = frame;
  g.fill();
  g.strokeStyle = "#b18358";
  g.lineWidth = 1.2;
  g.stroke();

  rr(g, 3, 3, WIDTH - 6, HEIGHT - 6, 11);
  g.fillStyle = "#4d3020";
  g.fill();

  g.save();
  rr(g, 5, 5, WIDTH - 10, HEIGHT - 10, 9);
  g.clip();
  const plankColors = ["#d8b486", "#d3ad7e", "#dcba8d", "#d5b082", "#d9b588"];
  const planks = 5;
  const pw = (WIDTH - 10) / planks;
  for (let i = 0; i < planks; i++) {
    const x = 5 + i * pw;
    g.fillStyle = plankColors[i];
    g.fillRect(x, 5, pw + .5, HEIGHT - 10);

    const phase = rand() * TAU;
    const knotX = x + pw * (.25 + rand() * .5);
    const knotY = 55 + rand() * 360;
    for (let j = 0; j < 47; j++) {
      const base = x + (j / 46) * pw + (rand() - .5) * 2;
      const amp = .6 + rand() * 2.4;
      const freq = .009 + rand() * .012;
      const ph = phase + rand() * 1.5;
      const dark = rand() > .3;
      g.strokeStyle = dark
        ? "rgba(112,70,37," + (.035 + rand() * .105).toFixed(3) + ")"
        : "rgba(255,239,207," + (.08 + rand() * .13).toFixed(3) + ")";
      g.lineWidth = .35 + rand() * .9;
      g.beginPath();
      for (let y = 0; y <= HEIGHT; y += 8) {
        const influence = Math.exp(-Math.pow((y - knotY) / 48, 2));
        const bend = Math.sign(base - knotX) * influence * 9 * Math.exp(-Math.abs(base - knotX) / 35);
        const xx = base + Math.sin(y * freq + ph) * amp + Math.sin(y * .027 + j * .3) * .45 + bend;
        if (y === 0) g.moveTo(xx, y);
        else g.lineTo(xx, y);
      }
      g.stroke();
    }
    // A subtle growth knot on alternating boards.
    if (i % 2 === 0) {
      for (let k = 1; k <= 4; k++) {
        g.beginPath();
        g.ellipse(knotX, knotY, k * 1.8, k * 5.8, -.05, 0, TAU);
        g.strokeStyle = "rgba(111,69,36," + (.13 - k * .018) + ")";
        g.lineWidth = .7;
        g.stroke();
      }
    }
    g.fillStyle = "rgba(99,61,34,.25)";
    g.fillRect(x, 5, .8, HEIGHT - 10);
    g.fillStyle = "rgba(255,240,211,.22)";
    g.fillRect(x + .8, 5, .8, HEIGHT - 10);

    const joint = i % 2 === 0 ? 135 + rand() * 70 : 290 + rand() * 80;
    g.fillStyle = "rgba(99,61,34,.20)";
    g.fillRect(x, joint, pw, .8);
    g.fillStyle = "rgba(255,240,211,.18)";
    g.fillRect(x, joint + .8, pw, .7);
  }

  // Fine wood pores.
  for (let i = 0; i < 1800; i++) {
    const x = 5 + rand() * (WIDTH - 10);
    const y = 5 + rand() * (HEIGHT - 10);
    g.fillStyle = rand() > .5 ? "rgba(91,55,29,.065)" : "rgba(255,244,218,.10)";
    g.fillRect(x, y, .45 + rand() * .6, 1 + rand() * 4);
  }
  const shade = g.createLinearGradient(0, 0, WIDTH, HEIGHT);
  shade.addColorStop(0, "rgba(255,248,224,.12)");
  shade.addColorStop(.55, "rgba(255,248,224,0)");
  shade.addColorStop(1, "rgba(91,50,25,.10)");
  g.fillStyle = shade;
  g.fillRect(0, 0, WIDTH, HEIGHT);
  g.restore();

  // Brass inlay and corner pins.
  rr(g, 10, 10, WIDTH - 20, HEIGHT - 20, 7);
  g.strokeStyle = "rgba(103,65,37,.38)";
  g.lineWidth = .8;
  g.stroke();
  rr(g, 11, 11, WIDTH - 22, HEIGHT - 22, 6);
  g.strokeStyle = "rgba(255,235,195,.40)";
  g.lineWidth = .65;
  g.stroke();

  const corners = [[10, 10, 1, 1], [WIDTH - 10, 10, -1, 1], [10, HEIGHT - 10, 1, -1], [WIDTH - 10, HEIGHT - 10, -1, -1]];
  for (const [x, y, sx, sy] of corners) {
    g.save();
    g.translate(x, y);
    g.scale(sx, sy);
    g.beginPath();
    g.moveTo(5, 20); g.lineTo(5, 9); g.quadraticCurveTo(5, 5, 9, 5); g.lineTo(20, 5);
    g.strokeStyle = "#80583a";
    g.lineWidth = 1.3;
    g.stroke();
    g.restore();
  }
  for (const [x, y] of [[1, 1], [WIDTH - 1, 1], [1, HEIGHT - 1], [WIDTH - 1, HEIGHT - 1]]) {
    g.beginPath();
    g.arc(x, y, 2.5, 0, TAU);
    g.fillStyle = "#d6b779";
    g.fill();
    g.strokeStyle = "#503523";
    g.lineWidth = .7;
    g.stroke();
    g.beginPath();
    g.moveTo(x - 1.2, y + .8);
    g.lineTo(x + 1.2, y - .8);
    g.strokeStyle = "#795b34";
    g.stroke();
  }
}

const COLORS = [
  { main: "#b95135", dark: "#843722", light: "#dc7750", ink: "#8f3d27" },
  { main: "#286361", dark: "#194744", light: "#4c8580", ink: "#245653" },
  { main: "#c38e2e", dark: "#90621e", light: "#e0b15c", ink: "#8d611b" },
  { main: "#365b7c", dark: "#25415e", light: "#5d819e", ink: "#315370" },
  { main: "#79536f", dark: "#55374f", light: "#9d7490", ink: "#694761" },
];

const T = 9;
const L = 29;
const B = 28;

const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function geometry(d, i) {
  const s = starts[i];
  const p = s === null ? 0 : fallProgress(clock - s);
  const theta = p * Math.PI / 2;
  const fx = Math.cos(d.angle), fy = Math.sin(d.angle);
  const ct = Math.cos(theta), st = Math.sin(theta);
  const point3 = (u, v, h) => {
    const f = T / 2 + (u - T / 2) * ct + h * st;
    const z = -(u - T / 2) * st + h * ct;
    return { x: d.x + fx * f - fy * v, y: d.y + fy * f + fx * v, z };
  };
  const point = (u, v, h) => {
    const q = point3(u, v, h);
    return screen(q.x, q.y, q.z);
  };
  return { p, theta, fx, fy, ct, st, point, point3 };
}

function drawFace(o, a, b, la, lb, fill, stroke, radius = 2.2, detail = null) {
  const ax = (a[0] - o[0]) / la, ay = (a[1] - o[1]) / la;
  const bx = (b[0] - o[0]) / lb, by = (b[1] - o[1]) / lb;
  if (Math.abs(ax * by - ay * bx) < .015) return;
  c.save();
  c.setTransform(ax * DPR, ay * DPR, bx * DPR, by * DPR, o[0] * DPR, o[1] * DPR);
  rr(c, 0, 0, la, lb, radius);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = .65;
    c.stroke();
  }
  if (detail) detail();
  c.restore();
}

function pipFace(i, color) {
  // Local face axes: first axis follows the length of the domino,
  // second axis follows its width.
  c.fillStyle = color.dark;
  rr(c, 0, 0, L, B, 2.4);
  c.fill();
  c.fillStyle = "#f8edd3";
  rr(c, 1.6, 1.6, L - 3.2, B - 3.2, 1.7);
  c.fill();

  c.beginPath();
  c.moveTo(L / 2, 3.2);
  c.lineTo(L / 2, B - 3.2);
  c.strokeStyle = color.ink;
  c.lineWidth = .85;
  c.stroke();

  const first = (i % 6) + 1;
  const second = ((i * 5 + 2) % 6) + 1;
  for (const [half, value] of [[0, first], [1, second]]) {
    const cx = half === 0 ? L * .26 : L * .74;
    for (const [a, b] of PIPS[value]) {
      c.beginPath();
      c.arc(cx + a * 3.65, B / 2 + b * 5.65, 1.65, 0, TAU);
      c.fillStyle = half === 0 ? color.ink : "#30352c";
      c.fill();
    }
  }
}

function drawShadow(d, i) {
  const g = geometry(d, i);
  const corners = [];
  for (const u of [-T / 2, T / 2]) {
    for (const v of [-B / 2, B / 2]) {
      for (const h of [0, L]) {
        const q = g.point3(u, v, h);
        // Light comes from the upper left of the table.
        corners.push(screen(q.x + 2.5 + q.z * .25, q.y + 3 + q.z * .30));
      }
    }
  }
  const hull = convexHull(corners);
  c.beginPath();
  hull.forEach((p, k) => k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]));
  c.closePath();
  c.fillStyle = "rgba(65,37,19,.19)";
  c.fill();

  const s = screen(d.x + 1.5, d.y + 2);
  c.beginPath();
  c.ellipse(s[0], s[1], 10 * view.scale, 7 * view.scale, 0, 0, TAU);
  c.fillStyle = "rgba(65,37,19,.10)";
  c.fill();
}

function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function drawDomino(d, i) {
  const g = geometry(d, i);
  const color = COLORS[Math.floor(i / 5) % COLORS.length];
  const P = g.point;
  const { fx, fy, ct, st } = g;

  const normals = {
    u: { x: fx * ct, y: fy * ct, z: -st },
    h: { x: fx * st, y: fy * st, z: ct },
    v: { x: -fy, y: fx, z: 0 },
  };
  const neg = (n) => ({ x: -n.x, y: -n.y, z: -n.z });

  // Height projects onto screen as (-.08, -LIFT). Convert that offset
  // back to table coordinates.
  const offset = view.rotated
    ? { x: -LIFT, y: .08 }
    : { x: -.08, y: -LIFT };
  const cam = { x: -offset.x, y: -offset.y, z: 1 };
  const visible = (n) => n.x * cam.x + n.y * cam.y + n.z * cam.z > .001;

  const faces = [];
  const add = (normal, draw) => { if (visible(normal)) faces.push(draw); };

  add(normals.u, () => drawFace(
    P(T / 2, -B / 2, 0), P(T / 2, -B / 2, L), P(T / 2, B / 2, 0),
    L, B, "#f8edd3", color.dark, 2.4, () => pipFace(i, color)));
  add(neg(normals.u), () => drawFace(
    P(-T / 2, -B / 2, 0), P(-T / 2, -B / 2, L), P(-T / 2, B / 2, 0),
    L, B, "#f8edd3", color.dark, 2.4, () => pipFace(i, color)));
  add(normals.v, () => drawFace(
    P(-T / 2, B / 2, 0), P(-T / 2, B / 2, L), P(T / 2, B / 2, 0),
    L, T, color.dark, color.dark, 1.5));
  add(neg(normals.v), () => drawFace(
    P(-T / 2, -B / 2, 0), P(-T / 2, -B / 2, L), P(T / 2, -B / 2, 0),
    L, T, color.main, color.dark, 1.5));
  add(neg(normals.h), () => drawFace(
    P(-T / 2, -B / 2, 0), P(T / 2, -B / 2, 0), P(-T / 2, B / 2, 0),
    T, B, color.dark, color.dark, 1.5));
  add(normals.h, () => drawFace(
    P(-T / 2, -B / 2, L), P(T / 2, -B / 2, L), P(-T / 2, B / 2, L),
    T, B, color.main, color.dark, 1.8, () => {
      // Lighter leading edge shows the direction of the fall.
      c.fillStyle = "#fff4d9";
      rr(c, T - 2.8, 1.5, 2, B - 3, .8);
      c.fill();
      c.fillStyle = color.dark;
      c.beginPath();
      c.moveTo(4.3, B / 2);
      c.lineTo(1.8, B / 2 - 3.2);
      c.lineTo(1.8, B / 2 + 3.2);
      c.closePath();
      c.fill();
    }));

  // A solid silhouette behind the faces closes small gaps at rounded corners.
  const corners = [];
  for (const u of [-T / 2, T / 2]) for (const v of [-B / 2, B / 2]) for (const h of [0, L]) corners.push(P(u, v, h));
  const hull = convexHull(corners);
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  c.beginPath();
  hull.forEach((p, k) => k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]));
  c.closePath();
  c.fillStyle = color.dark;
  c.fill();
  for (const draw of faces) draw();
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
}

function line(a, b) {
  const p = screen(a.x, a.y), q = screen(b.x, b.y);
  c.moveTo(p[0], p[1]);
  c.lineTo(q[0], q[1]);
}

function label(text, x, y, background = "#203a32", foreground = "#f7eedb") {
  const p = screen(x, y);
  c.save();
  c.font = "700 " + Math.max(10, Math.min(12, 10.5 * view.scale)) + "px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
  const w = c.measureText(text).width + 12;
  const h = 18;
  const lx = Math.max(4, Math.min(W - w - 4, p[0] - w / 2));
  const ly = Math.max(4, Math.min(H - h - 4, p[1] - h / 2));
  rr(c, lx, ly, w, h, 6);
  c.fillStyle = background;
  c.fill();
  c.fillStyle = foreground;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(text, lx + w / 2, ly + h / 2 + .4);
  c.restore();
}

function activeAimIndex() {
  if (gesture && gesture.type === "aim" && (gesture.dragged || !gesture.created)) return gesture.index;
  return mode === "lay" ? selected : -1;
}

function drawGuides() {
  const active = activeAimIndex();
  const idle = !anyFallen();

  if (idle) {
    c.save();
    c.strokeStyle = "rgba(91,57,32,.42)";
    c.lineWidth = 1.25;
    c.lineCap = "round";
    c.setLineDash([1.5, 4.5]);
    c.beginPath();
    for (let i = 0; i < list.length; i++) {
      for (const j of targets(list, i)) line(list[i], list[j]);
    }
    c.stroke();
    c.setLineDash([]);

    // Directional chevrons on the table in front of each standing domino.
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      const fx = Math.cos(d.angle), fy = Math.sin(d.angle);
      const tx = d.x + fx * 17, ty = d.y + fy * 17;
      const tip = screen(tx + fx * 3, ty + fy * 3);
      const l = screen(tx - fx * 1.5 - fy * 3.2, ty - fy * 1.5 + fx * 3.2);
      const r = screen(tx - fx * 1.5 + fy * 3.2, ty - fy * 1.5 - fx * 3.2);
      c.beginPath();
      c.moveTo(...l); c.lineTo(...tip); c.lineTo(...r);
      c.strokeStyle = "rgba(83,51,29,.65)";
      c.lineWidth = 1.3;
      c.lineJoin = "round";
      c.stroke();
    }
    c.restore();
  }

  // Show gaps both before and after a run.
  for (let i = 0; i < list.length; i++) {
    const j = gapAhead(list, i);
    if (j < 0) continue;
    const a = list[i], b = list[j];
    c.save();
    c.beginPath();
    line(a, b);
    c.setLineDash([4, 4]);
    c.strokeStyle = "#9f3f29";
    c.lineWidth = 1.6;
    c.stroke();
    c.restore();
  }

  if (list.length && starts[0] === null) {
    const d = list[0];
    const p = screen(d.x, d.y);
    c.beginPath();
    c.ellipse(p[0], p[1], 20 * view.scale, 20 * view.scale, 0, 0, TAU);
    c.fillStyle = "rgba(32,58,50,.10)";
    c.fill();
    c.strokeStyle = "#244b3e";
    c.lineWidth = 1.6;
    c.stroke();
  }

  if (active >= 0 && active < list.length) {
    const d = list[active];
    tableTransform(c);
    c.save();
    rr(c, 5, 5, WIDTH - 10, HEIGHT - 10, 9);
    c.clip();
    c.beginPath();
    c.moveTo(d.x, d.y);
    c.arc(d.x, d.y, REACH, d.angle - HALF_CONE, d.angle + HALF_CONE);
    c.closePath();
    c.fillStyle = "rgba(29,75,61,.22)";
    c.fill();
    c.strokeStyle = "rgba(29,65,52,.85)";
    c.lineWidth = 1.2 / view.scale;
    c.setLineDash([4 / view.scale, 3 / view.scale]);
    c.stroke();
    c.setLineDash([]);

    c.beginPath();
    c.arc(d.x, d.y, 17, 0, TAU);
    c.strokeStyle = "#fff5dc";
    c.lineWidth = 3 / view.scale;
    c.stroke();
    c.beginPath();
    c.arc(d.x, d.y, 17, 0, TAU);
    c.strokeStyle = "#21483b";
    c.lineWidth = 1.5 / view.scale;
    c.stroke();

    const fx = Math.cos(d.angle), fy = Math.sin(d.angle);
    c.beginPath();
    c.moveTo(d.x + fx * 18, d.y + fy * 18);
    c.lineTo(d.x + fx * (REACH - 5), d.y + fy * (REACH - 5));
    c.moveTo(d.x + fx * (REACH - 11) - fy * 5, d.y + fy * (REACH - 11) + fx * 5);
    c.lineTo(d.x + fx * (REACH - 4), d.y + fy * (REACH - 4));
    c.lineTo(d.x + fx * (REACH - 11) + fy * 5, d.y + fy * (REACH - 11) - fx * 5);
    c.strokeStyle = "#21483b";
    c.lineWidth = 2 / view.scale;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.stroke();
    c.restore();
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
}

function render() {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, stage.width, stage.height);
  c.drawImage(wood, 0, 0);
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawGuides();

  if (!list.length) {
    const p = screen(WIDTH / 2, HEIGHT / 2);
    c.save();
    c.textAlign = "center";
    c.fillStyle = "#65452e";
    c.font = "italic " + Math.round(Math.max(18, 23 * view.scale)) + "px 'Iowan Old Style', Palatino, Georgia, serif";
    c.fillText("A table waiting for dominoes", p[0], p[1]);
    c.font = Math.round(Math.max(12, 12 * view.scale)) + "px -apple-system, sans-serif";
    c.fillText("Tap anywhere here to begin", p[0], p[1] + 27);
    c.restore();
  }

  for (let i = 0; i < list.length; i++) drawShadow(list[i], i);

  const order = list.map((d, i) => ({ i, depth: screen(d.x, d.y)[1] }));
  order.sort((a, b) => a.depth - b.depth);
  for (const { i } of order) drawDomino(list[i], i);

  for (let i = 0; i < list.length; i++) {
    const j = gapAhead(list, i);
    if (j < 0) continue;
    const a = list[i], b = list[j];
    // Keep the gap label beside the dashed line, off the fallen domino.
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    let nx = -(b.y - a.y) / dist, ny = (b.x - a.x) / dist;
    if (nx < 0) { nx = -nx; ny = -ny; }
    label("Gap", (a.x + b.x) / 2 + nx * 30, (a.y + b.y) / 2 + ny * 30, "#8e3d29");
  }
  if (list.length && starts[0] === null && activeAimIndex() !== 0) {
    const d = list[0];
    // Put the start label to the side of the first domino.
    const side = d.x < WIDTH - 85 ? 1 : -1;
    label("Start", d.x + side * 39, d.y);
  }
  dirty = false;
}

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 3);
  const r = stage.getBoundingClientRect();
  W = Math.max(1, r.width);
  H = Math.max(1, r.height);
  stage.width = Math.round(W * DPR);
  stage.height = Math.round(H * DPR);
  const pad = 12;
  const portrait = Math.min((W - pad * 2) / (WIDTH + 14), (H - pad * 2) / (HEIGHT + 14));
  const landscape = Math.min((W - pad * 2) / (HEIGHT + 14), (H - pad * 2) / (WIDTH + 14));
  const rotated = landscape > portrait * 1.08;
  const scale = Math.max(.1, Math.min(rotated ? landscape : portrait, 1.65));
  view = { scale, cx: W / 2, cy: H / 2 - 2, rotated };
  drawWood();
  render();
}

let wasRunning = false;
let lastCount = -1;
function frame(now) {
  const dt = lastFrame ? Math.min(100, now - lastFrame) : 0;
  lastFrame = now;
  if (anyFallen()) clock += dt;

  let count = 0;
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    if (s !== null && clock >= s) count++;
    if (s !== null && !sounded.has(i) && clock >= s + (i === 0 ? 35 : 15)) {
      sounded.add(i);
      clack(.8, i);
    }
  }
  const isRunning = running();
  if (count !== lastCount || isRunning !== wasRunning) {
    lastCount = count;
    wasRunning = isRunning;
    sync();
  }
  if (isRunning || dirty) render();
  requestAnimationFrame(frame);
}

load();
sync();
save();
new ResizeObserver(resize).observe(stage);
resize();
if (initialMessage) {
  dropStaleHash();
  toast(initialMessage);
}
requestAnimationFrame(frame);

// Read-only snapshot and coordinate conversion for browser checks.
window.topple = {
  getLayout: () => clone(list),
  getState: () => ({
    selected, mode, moving, muted,
    clock,
    started: starts.filter((s) => s !== null && s <= clock).length,
    progress: starts.map((s) => s === null ? 0 : fallProgress(clock - s)),
    running: running(),
    audio: audio ? audio.state : "none",
    history: history.size,
  }),
  toScreen: (x, y) => {
    const r = stage.getBoundingClientRect();
    const p = screen(x, y);
    return [r.left + p[0], r.top + p[1]];
  },
  encode: () => encode(list),
};
