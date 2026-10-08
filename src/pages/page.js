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
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('in');
    e.target.querySelectorAll('[data-count]').forEach(countUp);
    io.unobserve(e.target);
  }
}, { threshold: 0.15, rootMargin: '0px 0px -6% 0px' });
$$('.reveal').forEach((el) => io.observe(el));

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

// ---------- marine snow (a few dozen dots on a 2D canvas; nothing heavy) ----------
const cv = document.getElementById('snow');
if (cv && !reduced) {
  const ctx = cv.getContext('2d');
  let w = 0, h = 0, dpr = 1, flakes = [];
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(60, (w * h) / 22000));
    flakes = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h, r: 0.4 + Math.random() * 1.5,
      vy: 4 + Math.random() * 10, ph: Math.random() * 6.28, a: 0.15 + Math.random() * 0.45,
    }));
  };
  resize();
  addEventListener('resize', resize);
  let last = performance.now(), lastY = scrollY;
  const frame = (t) => {
    if (document.hidden) { last = t; requestAnimationFrame(frame); return; }
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    const dy = scrollY - lastY; lastY = scrollY;
    ctx.clearRect(0, 0, w, h);
    for (const f of flakes) {
      // drift down slowly; scrolling nudges them like parallax
      f.y += f.vy * dt - dy * f.r * 0.12;
      f.x += Math.sin(t * 0.0004 + f.ph) * 0.12;
      if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
      if (f.y < -4) { f.y = h + 4; f.x = Math.random() * w; }
      ctx.globalAlpha = f.a;
      ctx.fillStyle = '#cfeff6';
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
