// Styles are linked in each page's <head> so they block first paint (no flash of bare HTML).

const $$ = (s) => [...document.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EMAIL = 'aryannshah2006@gmail.com';

// ---------- reveal on scroll + count-up numbers ----------
function countUp(el) {
  const to = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), suf = el.dataset.suffix || '';
  const fmt = (v) => v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + suf;
  if (reduced) { el.textContent = fmt(to); return; }
  const t0 = performance.now(), dur = 1400;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(to * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// Anything already on screen when the page opens stays put (so a page switch never lands on an empty
// screen); only content further down is held back and rises in as you reach it.
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    requestAnimationFrame(() => e.target.classList.remove('pending'));
    e.target.querySelectorAll('[data-count]').forEach(countUp);
    io.unobserve(e.target);
  }
}, { threshold: 0.15, rootMargin: '0px 0px -6% 0px' });
$$('.reveal').forEach((el) => {
  if (el.getBoundingClientRect().top < innerHeight * 0.94) return;
  el.classList.add('pending');
  io.observe(el);
});

// ---------- lantern spotlight on glass cards ----------
addEventListener('pointermove', (e) => {
  const card = e.target.closest && e.target.closest('.glass');
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--mx', `${e.clientX - r.left}px`);
  card.style.setProperty('--my', `${e.clientY - r.top}px`);
}, { passive: true });

// ---------- the backdrop darkens a little as you scroll down ----------
const root = document.documentElement, nav = document.querySelector('.nav');
const onScroll = () => {
  const max = Math.max(1, root.scrollHeight - innerHeight);
  root.style.setProperty('--depth', Math.min(1, scrollY / max).toFixed(3));
  nav && nav.classList.toggle('scrolled', scrollY > 24);
};
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// ---------- copy email ----------
$$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(EMAIL); } catch {
    const t = Object.assign(document.createElement('textarea'), { value: EMAIL });
    document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
  }
  const label = b.querySelector('.lbl') || b, old = label.textContent;
  label.textContent = 'Copied ✓'; b.classList.add('done');
  setTimeout(() => { label.textContent = old; b.classList.remove('done'); }, 2200);
}));

// ---------- marine snow: positions come from the wall clock and a fixed seed, so the specks
// carry on from page to page instead of jumping when you switch ----------
const cv = document.getElementById('snow');
if (cv && !reduced) {
  const ctx = cv.getContext('2d');
  let w = 0, h = 0, flakes = [];
  const rand = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(60, (w * h) / 22000));
    flakes = Array.from({ length: n }, (_, i) => ({
      x: rand(i, 1), y: rand(i, 2), r: 0.4 + rand(i, 3) * 1.5, vy: 4 + rand(i, 4) * 10, ph: rand(i, 5) * 6.28, a: 0.15 + rand(i, 6) * 0.45,
    }));
  };
  resize();
  addEventListener('resize', resize);
  const frame = () => {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const t = Date.now() / 1000, H = h + 8;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#cfeff6';
    for (const f of flakes) {
      // drift down slowly; scrolling nudges them like parallax
      const y = ((((f.y * H + f.vy * t - scrollY * f.r * 0.12) % H) + H) % H) - 4;
      const x = f.x * w + Math.sin(t * 0.4 + f.ph) * 6;
      ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.arc(x, y, f.r, 0, 6.283); ctx.fill();
    }
  };
  requestAnimationFrame(frame);
}
