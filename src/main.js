import './style.css';
// Stylesheet is now applied: reveal the page (index.html hides everything but the loader until this class is set).
document.documentElement.classList.add('booted');
import * as THREE from 'three';
import Lenis from 'lenis';
import gsap from 'gsap';
import { World } from './world.js';
import { Wreck } from './wreck.js';
import { School } from './fish.js';
import { Jellies } from './jelly.js';
import { Shafts } from './shafts.js';
import { Whale, Angler } from './creatures.js';
import { Pearls } from './pearls.js';
import { Director } from './director.js';
import { Ambience } from './audio.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(pointer: fine)').matches;
const mobile = !finePointer || Math.min(screen.width, screen.height) < 760;
const lite = (n) => Math.round(n * (mobile ? 0.6 : 1));
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------- WebGL ----------
let world;
try {
  world = new World($('#gl'), { mobile });
} catch (e) {
  document.body.innerHTML = '<p style="padding:40px;font:18px Georgia">This dive needs WebGL. Try a recent Chrome, Edge, Safari or Firefox.</p>';
  throw e;
}
const wreck = new Wreck(world);
const W = (x, y, z) => new THREE.Vector3(x, y, z);
const B = (x, y, z) => wreck.B(x, y, z);

const schools = [
  new School(world, { count: lite(170), anchor: W(0, -2.6, -1.5), radius: 5.5, size: 0.34, tint: [0.15, 0.4, 0.55] }),
  new School(world, { count: lite(130), anchor: W(-3.4, -17.4, 0.5), radius: 3.4, size: 0.46, tint: [0.25, 0.35, 0.5] }),
  new School(world, { count: lite(90), anchor: B(9, 9, 2.5), radius: 3.5, size: 0.5, tint: [0.35, 0.3, 0.25] }),
];

// Jellyfish bloom fills the left of the midwater frame (the card sits on the right).
const jellies = new Jellies(world, { count: mobile ? 12 : 16, center: W(-6.4, -15.0, 3.0), spread: W(2.6, 2.4, 2.2) });

// Sunlight beams falling onto the wreck (same slant as the overhead sky light).
const shafts = new Shafts(world, B(0.5, 0, -2.5), new THREE.Vector3(0.35, 1, 0.45).normalize());

// A whale passes during the descent; an anglerfish lurks in the hold.
const whale = new Whale(world);
const angler = new Angler(world, wreck);
const pearls = new Pearls(world, wreck, jellies);

// ---------- Shots ----------
const shots = [
  { id: 'hero', label: 'Surface', pos: W(0, -2, 12), look: W(0, -2.6, 0), hold: 0.8, travel: 1.4, via: [W(0.6, -8, 11)], fov: 50 },
  { id: 'about', label: 'Midwater', pos: W(-1, -15, 9), look: W(-3.5, -15.8, 0), hold: 0.9, travel: 1.7, fov: 52 },
  { id: 'wreck', label: 'The wreck', pos: B(16, 20, 9), look: B(0, 0, 2.2), hold: 0.8, travel: 1.2, fov: 50 },
  { id: 'approach', label: null, pos: B(6, 13, 1.2), look: B(1, 0, -1.4), hold: 0.12, travel: 1.0, via: [B(3.6, 6.5, -0.4)], fov: 55 },
  { id: 'thermal', label: 'Boiler room', pos: B(3.4, 3.3, -0.2), look: B(1.6, -1.6, -1.5), hold: 1.2, travel: 1.2, via: [B(-2.9, 1.0, -1.2), B(-5.6, 0, -1.1)], fov: 62 },
  { id: 'rag', label: 'Library', pos: B(-7.9, 1.2, -0.8), look: B(-10.4, -3.0, -1.2), hold: 1.2, travel: 1.1, via: [B(-8.0, 0.2, -0.3), B(-8.6, 0.6, 1.5), B(-10.5, 2.6, 2.2)], fov: 62 },
  { id: 'yolo', label: 'Helm', pos: B(-12.2, 3.6, 2.0), look: B(-12.3, -0.4, 1.0), hold: 1.2, travel: 1.7, via: [B(-9, 3.5, 4.8), B(0, 5, 6), B(5.6, 2.2, 2.2)], lookVia: B(2, 0, -1), fov: 60 },
  { id: 'spendguard', label: 'Porthole', pos: B(5.5, 1.4, -0.7), look: B(8.5, 0.6, -1.0), hold: 1.1, travel: 0.8, fov: 60 },
  { id: 'contact', label: 'The chest', pos: B(8.1, 0.95, -0.55), look: B(6.6, -1.6, -2.2), hold: 1.5, fov: 60 },
];
// Portrait phones see a much narrower slice of each scene (and the card covers the lower half),
// so these rooms get their own framing there. Desktop/landscape always uses the shots above.
const portraitFraming = {
  about: { pos: W(-0.5, -14.6, 13.5), look: W(-5.2, -15.4, 2.2) },
  wreck: { pos: B(23, 28, 13), look: B(0, 0, 1.0) },
  thermal: { pos: B(2.4, 3.4, -0.1), look: B(1.9, -0.2, -2.75) },
  yolo: { pos: B(-11.4, 4.8, 2.5), look: B(-13.3, 0.25, 0.9) },
  spendguard: { pos: B(4.6, 1.6, 0.6), look: B(8.3, 0.95, -1.0) },
  contact: { look: B(7.0, -1.2, -3.0) },
};
shots.forEach((s) => { s.base = { pos: s.pos, look: s.look }; });
function applyFraming() {
  const portrait = innerWidth < innerHeight;
  shots.forEach((s) => {
    const m = portrait && portraitFraming[s.id];
    s.pos = (m && m.pos) || s.base.pos;
    s.look = (m && m.look) || s.base.look;
  });
}
applyFraming();
const director = new Director(shots);
const cards = Object.fromEntries($$('.card').map((el) => [el.dataset.shot, el]));

// ---------- Scroll ----------
const lenis = new Lenis({ duration: reduced ? 0 : 1.4, smoothWheel: !reduced, wheelMultiplier: 0.9 });
const track = $('#track');
function layout() {
  applyFraming();
  director.layout(innerHeight);
  track.style.height = `${director.total + innerHeight}px`;
  buildRail();
}

// ---------- Depth rail ----------
const stops = $('.rail-stops');
function buildRail() {
  stops.innerHTML = '';
  shots.forEach((s, i) => {
    if (!s.label) return;
    const li = document.createElement('li');
    li.style.top = `${(director.anchor(s.id) / director.total) * 100}%`;
    li.dataset.i = i;
    li.innerHTML = `<button class="mono" aria-label="Go to ${s.label}"><i></i><span>${s.label}</span></button>`;
    li.querySelector('button').addEventListener('click', () => go(s.id));
    stops.appendChild(li);
  });
}
function go(id) { lenis.scrollTo(director.anchor(id), { duration: reduced ? 0 : 2.4, easing: (t) => 1 - Math.pow(1 - t, 3) }); }
// Back to the surface: a direct rise straight up from wherever you are to the opening shot,
// watching the wreck fall away below (not a replay of the scroll path).
const rise = { active: false, t: 0, dur: 6.5, heroV: 0, settle: 1, from: new THREE.Vector3(), fromLook: new THREE.Vector3(), endPos: new THREE.Vector3(), endLook: new THREE.Vector3() };
$('#surface').addEventListener('click', () => {
  if (rise.active) return;
  rise.active = true; rise.t = 0;
  rise.from.copy(world.camera.position); rise.fromLook.copy(camLook);
  lenis.stop();
  document.body.classList.add('rising');
});
function riseStep(dt) {
  rise.t = Math.min(1, rise.t + (reduced ? dt * 3 : dt) / rise.dur);
  const k = rise.t, up = k * k * (3 - 2 * k), side = k * k * k * (k * (k * 6 - 15) + 10);
  const hero = shots[0];
  camPos.set(
    THREE.MathUtils.lerp(rise.from.x, hero.pos.x, side),
    THREE.MathUtils.lerp(rise.from.y, hero.pos.y, up),
    THREE.MathUtils.lerp(rise.from.z, hero.pos.z, side));
  // first look down at the wreck dropping away, then level out onto the opening view
  const down = tmpF.copy(wreck.B(2, 0, -1));
  camLook.lerpVectors(rise.fromLook, down, THREE.MathUtils.smoothstep(k, 0, 0.18));
  camLook.lerp(hero.look, THREE.MathUtils.smoothstep(k, 0.55, 0.95));
  // the opening title fades in over the last stretch so arriving at the top is seamless
  rise.heroV = THREE.MathUtils.smoothstep(k, 0.72, 1);
  if (k >= 1) {
    // jump the scroll to the top *before* handing control back, so the director never samples the old position
    lenis.scrollTo(0, { immediate: true, force: true });
    window.scrollTo(0, 0);
    lenis.start();
    rise.active = false;
    rise.settle = 0; rise.endPos.copy(camPos); rise.endLook.copy(camLook);
    rise.justEnded = true;   // un-hide the cards next frame, once the scroll reads the top
  }
}
$$('[data-go]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); go(a.dataset.go); }));
addEventListener('keydown', (e) => {
  if (!['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(e.key)) return;
  e.preventDefault();
  const dir = e.key === 'ArrowDown' || e.key === 'PageDown' ? 1 : -1;
  const y = lenis.scroll;
  const list = shots.filter((s) => s.label).map((s) => director.anchor(s.id));
  const target = dir > 0 ? list.find((a) => a > y + 10) : [...list].reverse().find((a) => a < y - 10);
  if (target !== undefined) lenis.scrollTo(target, { duration: 2 });
});

// ---------- Sound ----------
const amb = new Ambience();
const soundBtn = $('#sound');
soundBtn.addEventListener('click', async () => {
  const on = await amb.toggle();
  soundBtn.querySelector('.snd-label').textContent = on ? 'Sound on' : 'Sound off';
  soundBtn.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
  soundBtn.setAttribute('aria-pressed', String(on));
});

// ---------- Cursor + interactions ----------
const cursor = $('#cursor'), cursorLabel = $('.cursor-label'), hintEl = $('#hint');
if (finePointer) document.body.classList.add('has-cursor');
else $$('.panel .tip').forEach((t) => { t.textContent = t.textContent.replace(/^Drag the wheel/, 'Tap the wheel').replace(/Sweep the lantern across/, 'Tap').replace(/Click/g, 'Tap'); });
const mouse = { x: innerWidth / 2, y: innerHeight / 2 }, cpos = { x: mouse.x, y: mouse.y };
let hover = null, lastHoverName = null, dragging = false;
let dragX = 0;
addEventListener('pointermove', (e) => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  if (dragging) { wreck.spinWheel(e.clientX - dragX); dragX = e.clientX; }
}, { passive: true });
const uiTarget = (t) => t.closest && t.closest('.panel, .nav, .rail, .secret, a, button');

// Act on whatever is under (x, y): a prop, the angler, a pearl, a jelly, or open water (sonar ping).
function activate(x, y, touch) {
  world.pointer.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  if (touch) {
    // no hover on touch: aim the lantern at the tap and resolve the target right there
    world.pointerS.copy(world.pointer);
    world.ray.setFromCamera(world.pointer, world.camera);
    hover = pearls.pick() || wreck.pick() || angler.pick();
    jellies.hover = hover ? -1 : jellies.pick();
  }
  if (hover && hover.name === 'pearl') { pearls.collect(hover.item); return; }
  if (hover && hover.name === 'angler') { angler.trigger(); revealSecret(); return; }
  if (hover) {
    if (hover.name === 'wheel' && !touch) { dragging = true; dragX = x; cursor.classList.add('drag'); }
    onAction(hover.name, wreck.click(hover.name));
    return;
  }
  if (jellies.hover >= 0) { jellies.burst(jellies.hover); amb.jelly(); return; }
  world.firePing(world.pointerS, world.ray.ray.at(8, new THREE.Vector3()));
  amb.ping();
}

// Mouse acts on press. Touch acts only on a real tap (short, nearly still), so swiping to scroll
// never fires pings or opens things by accident.
let press = null;
addEventListener('pointerdown', (e) => {
  if (uiTarget(e.target)) return;
  if (e.pointerType === 'mouse') { activate(e.clientX, e.clientY, false); return; }
  press = { x: e.clientX, y: e.clientY, t: performance.now() };
});
addEventListener('pointerup', (e) => {
  dragging = false; cursor.classList.remove('drag');
  if (!press || e.pointerType === 'mouse') return;
  const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y), dt = performance.now() - press.t;
  press = null;
  if (moved < 12 && dt < 450 && !uiTarget(e.target)) activate(e.clientX, e.clientY, true);
});
addEventListener('pointercancel', () => { press = null; dragging = false; });

const labels = {
  boiler: () => (wreck.heatTarget > 0.5 ? 'Bank the fire' : 'Fire up the boiler'),
  books: () => 'Searching the shelves',
  wheel: () => 'Drag to turn the wheel',
  iris: () => 'Check a payment',
  chest: () => (wreck.chestTarget > 0.5 ? 'Close the chest' : 'Open the chest'),
  jelly: () => 'Tap to make it flare',
  angler: () => (angler.found ? 'Old friend' : 'Something is watching…'),
  pearl: () => 'Take the pearl',
};

// Live readouts
const live = (k) => document.querySelector(`[data-live="${k}"]`);
const gainObj = { v: 0 };
// Three payments from SpendGuard's demo, with the answers its rules give.
const payments = [
  ['₹1,240 · trusted shop', 'approved', true],
  ['₹9,000 · AI assistant', 'declined · over limit', false],
  ['₹2,799 · unknown shop', 'asks the owner', false],
];
let paymentAt = 0, checking = 0;
function onAction(name, r) {
  if (name === 'boiler') {
    amb.fire();
    gsap.to(gainObj, { v: r === 'fire' ? 100 : 0, duration: 2.4, ease: 'power2.out', onUpdate: () => { live('gain').textContent = gainObj.v > 0.5 ? `${gainObj.v.toFixed(0)}%` : '—'; } });
  } else if (name === 'chest') {
    amb.chest();
    cards.contact.classList.toggle('opened', r === 'open');
  } else if (name === 'iris') {
    amb.scan();
    const [payment, decision, allowed] = payments[paymentAt++ % payments.length];
    wreck.mats.iris.uniforms.uResult.value = allowed ? 0 : 1; // the ring turns amber unless the payment goes straight through
    live('payment').textContent = payment;
    live('decision').textContent = 'checking…';
    clearTimeout(checking);
    checking = setTimeout(() => { live('decision').textContent = decision; }, 1900);
  } else if (name === 'wheel') {
    amb.creak();
  }
}
// Secret: finding the anglerfish
const secretEl = $('#secret');
function revealSecret() {
  amb.angler();
  if (angler.found) return;
  angler.found = true;
  showToast(secretEl, 5500);
}

// Toasts stay up while hovered, then fade.
const toastTimers = new Map();
function showToast(el, ms) {
  el.classList.add('show');
  clearTimeout(toastTimers.get(el));
  const hide = () => toastTimers.set(el, setTimeout(() => { if (!el.matches(':hover')) el.classList.remove('show'); else hide(); }, ms));
  hide();
}

// Rewards: lanterns change the colour of the light you explore with; copy puts my email on the clipboard.
const LIGHTS = {
  default: { color: [1.0, 0.86, 0.62], ring: '' },
  lure: { color: [0.35, 1.0, 0.8], ring: 'rgba(125,255,214,.85)' },
  pearl: { color: [0.92, 0.9, 1.0], ring: 'rgba(232,220,255,.9)' },
};
let equipped = 'default';
function equipLight(name) {
  equipped = equipped === name ? 'default' : name;
  const L = LIGHTS[equipped];
  world.shared.uLanternColor.value.setRGB(...L.color);
  document.documentElement.style.setProperty('--lantern-ring', L.ring || 'rgba(233,244,247,.7)');
  $$('[data-light]').forEach((b) => {
    const on = b.dataset.light === equipped;
    b.classList.toggle('on', on);
    b.textContent = on ? 'Equipped · tap to remove' : (b.dataset.light === 'lure' ? 'Equip lure light' : 'Equip pearl lantern');
  });
  if (equipped === 'pearl') jellies.pos.forEach((_, i) => setTimeout(() => jellies.burst(i), i * 40));
  amb.jelly();
}
const EMAIL = 'aryannshah2006@gmail.com';
async function copyEmail(btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(EMAIL); ok = true; } catch {
    const ta = document.createElement('textarea'); ta.value = EMAIL; document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  btn.textContent = ok ? 'Copied · say hi' : EMAIL;
}
$$('[data-light]').forEach((b) => b.addEventListener('click', () => equipLight(b.dataset.light)));
$$('[data-copy]').forEach((b) => b.addEventListener('click', () => copyEmail(b)));
whale.onSing = () => amb.whale();

// Pearls: header counter, toast per find, and a finale when all five are found
const pearlDots = $$('.pearls i'), pearlBox = $('.pearls'), pearlToast = $('#pearl-toast');
function paintPearls(n, total) {
  pearlDots.forEach((d, i) => d.classList.toggle('got', i < n));
  pearlBox.setAttribute('aria-label', `Pearls found: ${n} of ${total}`);
  pearlBox.classList.toggle('all', n >= total);
}
paintPearls(pearls.count, pearls.items.length);
pearls.onCollect = (it, n, total) => {
  paintPearls(n, total);
  const done = n >= total;
  amb.pearl(done);
  pearlToast.querySelector('.kicker').textContent = done ? `All ${total} pearls · complete` : `Pearl ${n} / ${total}`;
  pearlToast.querySelector('.pearl-msg').textContent = done ? 'You found every pearl. That kind of thoroughness is exactly who I like working with.' : it.msg;
  pearlToast.querySelector('.reward-actions').hidden = !done;
  if (done) pearlToast.querySelector('.pearl-msg').textContent += ' Reward: the pearl lantern.';
  secretEl.classList.remove('show');
  showToast(pearlToast, done ? 5500 : 3800);
  if (done) {
    // the ocean celebrates: every jelly flares and a sonar ring rolls out
    jellies.pos.forEach((_, i) => setTimeout(() => jellies.burst(i), i * 60));
    world.firePing(new THREE.Vector2(0, 0), world.camera.position.clone());
  }
};

const queries = ['how many sick days do I get?', 'is there a joining bonus?', 'parental leave policy', 'citation for clause 4.2', 'expense approval limit'];
let lastQueryAt = 0;

// ---------- Adaptive quality ----------
const DPR_STEPS = [1.5, 1.25, 1, 0.85, 0.7];
let dprIdx = 0, qLevel = 1, acc = 0, frames = 0, calm = 0;
function adapt(dt) {
  acc += dt; frames++;
  if (frames < 45) return;
  const avg = acc / frames; acc = 0; frames = 0;
  if (avg > 0.0215) {
    calm = 0;
    if (qLevel > 0.4) { qLevel = Math.max(0.3, qLevel - 0.25); world.setQuality(qLevel); }
    else if (dprIdx < DPR_STEPS.length - 1) { dprIdx++; world.setDpr(Math.min(DPR_STEPS[dprIdx], world.maxDpr)); }
  } else if (avg < 0.0135 && ++calm > 4) {
    calm = 0;
    if (dprIdx > 0) { dprIdx--; world.setDpr(Math.min(DPR_STEPS[dprIdx], world.maxDpr)); }
    else if (qLevel < 1) { qLevel = Math.min(1, qLevel + 0.25); world.setQuality(qLevel); }
  }
}

// ---------- Frame ----------
const pose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, freedom: 0, k: 0 };
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const tmpR = new THREE.Vector3(), tmpU = new THREE.Vector3(), tmpF = new THREE.Vector3();
const depthEl = $('#depth-val'), railFill = $('.rail-fill');
let dbgY = null;
let dbgClock = 0;   // debug stepping keeps one continuous clock across calls
let shownContacts = 0;
let started = false, last = performance.now(), visible = true, statsDone = false;
document.addEventListener('visibilitychange', () => { visible = !document.hidden; last = performance.now(); });

function frame(now) {
  requestAnimationFrame(frame);
  if (!visible) return;
  tick(now);
}
function tick(now) {
  if (rise.justEnded) { rise.justEnded = false; document.body.classList.remove('rising'); }
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = Math.max(last, now);
  lenis.raf(now);

  const y = dbgY ?? lenis.scroll;
  director.sample(y, pose);
  // Look-around: the cursor steers the gaze, more freely while holding at a shot.
  tmpF.subVectors(pose.look, pose.pos).normalize();
  tmpR.crossVectors(tmpF, THREE.Object3D.DEFAULT_UP).normalize();
  tmpU.crossVectors(tmpR, tmpF).normalize();
  const free = 0.35 + pose.freedom * 0.9;
  const lookDist = pose.pos.distanceTo(pose.look);
  camLook.copy(pose.look)
    .addScaledVector(tmpR, world.pointerS.x * free * lookDist * 0.16)
    .addScaledVector(tmpU, world.pointerS.y * free * lookDist * 0.1);
  // Portrait phones: the card is a bottom sheet, so tilt down to lift the subject into the top half.
  if (innerWidth < innerHeight && started) camLook.addScaledVector(tmpU, -lookDist * 0.22 * pose.freedom);
  const t = world.time;
  camPos.copy(pose.pos).addScaledVector(tmpU, Math.sin(t * 0.6) * 0.06).addScaledVector(tmpR, Math.sin(t * 0.43) * 0.05);
  if (rise.active) riseStep(dt);
  else if (rise.settle < 1) {
    // ease from the rise's final pose into the normal opening view (cursor look-around, gentle drift)
    rise.settle = Math.min(1, rise.settle + dt / 0.9);
    const e = rise.settle * rise.settle * (3 - 2 * rise.settle);
    camPos.lerpVectors(rise.endPos, camPos, e);
    camLook.lerpVectors(rise.endLook, camLook, e);
  }
  world.camera.position.copy(camPos);
  world.camera.lookAt(camLook);
  const fov = innerWidth < innerHeight ? pose.fov + 14 : pose.fov;
  if (Math.abs(world.camera.fov - fov) > 0.01) { world.camera.fov = fov; world.camera.updateProjectionMatrix(); }

  // Hover pick (after camera moved)
  world.camera.updateMatrixWorld();
  world.ray.setFromCamera(world.pointerS, world.camera);
  if (rise.active) hover = null;
  else if (finePointer || dragging) hover = dragging ? { name: 'wheel', point: new THREE.Vector3() } : (pearls.pick() || wreck.pick() || angler.pick());
  jellies.update(reduced ? dt * 0.4 : dt);
  shafts.update();
  whale.update(dt);
  angler.update(dt);
  pearls.update(dt, hover);
  const hn = hover ? hover.name : (jellies.hover >= 0 ? 'jelly' : null);
  if (hn !== lastHoverName) { if (hn) amb.hover(); lastHoverName = hn; }
  cursor.classList.toggle('hot', !!hn);
  if (hn) cursorLabel.textContent = labels[hn]();
  if (hn === 'books' && now - lastQueryAt > 900) {
    lastQueryAt = now;
    const qi = Math.abs(Math.floor(hover.point.x * 3 + hover.point.y * 5)) % queries.length;
    live('query').textContent = queries[qi];
    live('match').textContent = `cited · chunk #${100 + Math.floor(Math.random() * 400)}`;
  }

  wreck.update(dt, hover);
  if (wreck.contacts !== shownContacts) {
    shownContacts = wreck.contacts;
    const kinds = ['fish', 'fish', 'jellyfish', 'debris', 'fish', 'whale?'];
    live('contacts').textContent = `${shownContacts} · ${kinds[shownContacts % kinds.length]} ${(0.82 + (shownContacts * 37 % 17) / 100).toFixed(2)}`;
  }
  for (const s of schools) s.update(reduced ? dt * 0.4 : dt);
  world.update(dt);
  amb.update(Math.min(1, Math.max(0, -world.camera.position.y) / 38));
  adapt(dt);

  // Cursor follow
  cpos.x += (mouse.x - cpos.x) * (1 - Math.pow(0.0001, dt));
  cpos.y += (mouse.y - cpos.y) * (1 - Math.pow(0.0001, dt));
  cursor.style.transform = `translate3d(${cpos.x}px, ${cpos.y}px, 0)`;

  // Cards, rail, depth
  if (started) {
    let active = -1, best = 0;
    shots.forEach((s, i) => {
      const el = cards[s.id];
      const v = s.vis || 0;
      if (v > best) { best = v; active = i; }
      if (!el) return;
      el.style.setProperty('--v', v.toFixed(3));
      el.classList.toggle('vis', v > 0.01);
      el.style.pointerEvents = v > 0.6 ? 'auto' : 'none';
    });
    if (!statsDone && shots[1].vis > 0.6) { statsDone = true; countUp(); }
    $$('.rail-stops li').forEach((li) => li.classList.toggle('on', +li.dataset.i === active && best > 0.5));
    if (rise.active && cards.hero) {
      cards.hero.style.setProperty('--v', rise.heroV.toFixed(3));
      cards.hero.classList.toggle('vis', rise.heroV > 0.01);
    }
    const tip = cards[shots[active]?.id]?.querySelector('.tip');
    hintEl.textContent = best > 0.6 && tip && !finePointer ? tip.textContent.replace(/^Drag the wheel/, 'Tap the wheel').replace(/Click/g, 'Tap').replace(/Sweep the lantern across/, 'Tap') : '';
  }
  railFill.style.transform = `scaleY(${Math.min(1, y / director.total)})`;
  depthEl.textContent = Math.round(Math.max(0, -world.camera.position.y));
}

function countUp() {
  $$('[data-count]').forEach((el) => {
    const end = parseFloat(el.dataset.count), dec = parseInt(el.dataset.dec, 10), suffix = el.dataset.suffix || '', o = { v: 0 };
    gsap.to(o, { v: end, duration: 2, ease: 'power2.out', onUpdate: () => { el.textContent = o.v.toFixed(dec) + suffix; } });
  });
}

// ---------- Boot ----------
layout();
let lastW = innerWidth, lastH = innerHeight;
addEventListener('resize', () => {
  if (innerWidth < 50 || innerHeight < 50) return;   // hidden/minimised frames report ~0; never lay out for that
  const big = innerWidth !== lastW || Math.abs(innerHeight - lastH) > 160;
  if (!big) return;
  lastW = innerWidth; lastH = innerHeight;
  layout();
});
requestAnimationFrame(frame);

const bar = $('.loader-bar i'), pct = $('.loader-pct');
const setP = (v) => { bar.style.transform = `scaleX(${v})`; pct.textContent = String(Math.round(v * 100)).padStart(3, '0'); };
const prog = { v: 0 };
gsap.to(prog, { v: 0.6, duration: 0.8, ease: 'power2.out', onUpdate: () => setP(prog.v) });
Promise.all([
  document.fonts ? document.fonts.ready : Promise.resolve(),
  wreck.load((p) => gsap.to(prog, { v: 0.6 + p * 0.35, duration: 0.3, onUpdate: () => setP(prog.v) })),
]).catch((e) => console.error('Asset load failed', e)).then(() => {
  // Compile every shader before revealing to avoid first-visit hitches deep in the scroll.
  world.renderer.compile(world.scene, world.camera);
  if (window.__dbg) { window.__dbg.ready = true; intro(); return; }
  gsap.to(prog, { v: 1, duration: 0.3, onUpdate: () => setP(prog.v), onComplete: intro });
});

// Debug hook (?debug): jump to a shot and render synchronously, for automated checks.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('debug')) {
  gsap.globalTimeline.timeScale(25);
  window.__dbg = {
    shot(id, frac = 0.5, steps = 30) {
      const s = shots.find((x) => x.id === id);
      dbgY = s.y0 + (s.y1 - s.y0) * frac;
      let t = Math.max(performance.now(), dbgClock);
      for (let i = 0; i < steps; i++) tick((t += 16.7));
      dbgClock = t;
      return { cam: world.camera.position.toArray().map((v) => +v.toFixed(2)), depth: depthEl.textContent };
    },
    at(px, steps = 30) { dbgY = px; let t = Math.max(performance.now(), dbgClock); for (let i = 0; i < steps; i++) tick((t += 16.7)); dbgClock = t; return world.camera.position.toArray(); },
    point(x, y) { world.pointer.set(x, y); world.pointerS.set(x, y); },
    // Render one frame and save the canvas (read back in the same task, so no preserveDrawingBuffer needed).
    snap(name) {
      tick(performance.now() + 16.7);
      const url = world.renderer.domElement.toDataURL('image/jpeg', 0.82);
      return fetch(`/__shot?name=${name}`, { method: 'POST', body: url }).then((r) => r.text());
    },
    click(name) { const r = wreck.click(name); onAction(name, r); return r; },
    wreck, world, director, pearls,
  };
}

function intro() {
  $('#loader').classList.add('done');
  started = true;
  gsap.from('.hero h1 .line > span', { yPercent: 115, duration: 1.5, ease: 'power4.out', stagger: 0.12, delay: 0.15 });
  gsap.from('.hero .lede, .hero .paths', { y: 20, opacity: 0, duration: 1.1, ease: 'power3.out', stagger: 0.1, delay: 0.5 });
  gsap.from('.nav > *, .rail', { opacity: 0, y: -10, duration: 0.9, stagger: 0.08, delay: 0.7 });
  // deep links from the quick-read pages (e.g. /#thermal) swim straight to that room
  const target = location.hash.slice(1);
  if (shots.some((s) => s.id === target)) setTimeout(() => go(target), 900);
}
