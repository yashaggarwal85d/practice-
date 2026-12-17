import { esc } from './markdown.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function html(strings, ...vals) {
  return strings.reduce((acc, s, i) => acc + s + (i < vals.length ? vals[i] ?? '' : ''), '');
}

export const icon = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg>',
  grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>',
  leaf: '<svg viewBox="0 0 24 24"><path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19l8-8"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M5 20h14"/></svg>',
  sync: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M16 4h4v4"/><path d="M4 20L20 4"/><path d="M20 16v4h-4"/><path d="M15 15l5 5"/><path d="M4 4l5 5"/></svg>',
};

export function backBtn(href, label = 'Back') {
  return `<a class="back" href="${href}">${icon.back}<span>${esc(label)}</span></a>`;
}

// ---------- Toast ----------
export function toast(msg, kind = 'good', ms = 2800) {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span class="dot"></span><span>${esc(msg)}</span>`;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

// ---------- Bottom sheet ----------
export function sheet(content, { onClose } = {}) {
  const root = $('#sheet-root');
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  const el = document.createElement('div');
  el.className = 'sheet';
  el.setAttribute('role', 'dialog');
  el.innerHTML = `<div class="grabber"></div>${content}`;
  root.append(scrim, el);
  document.body.style.overflow = 'hidden';
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.classList.add('out');
    el.classList.add('out');
    document.body.style.overflow = '';
    setTimeout(() => { scrim.remove(); el.remove(); }, 280);
    onClose?.();
  };
  scrim.addEventListener('click', close);
  // swipe down to close
  let y0 = null, dy = 0;
  el.addEventListener('touchstart', (e) => { if (el.scrollTop <= 0) y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 0) el.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  el.addEventListener('touchend', () => {
    if (y0 == null) return;
    if (dy > 110) close(); else { el.style.transition = 'transform .35s cubic-bezier(.22,1,.36,1)'; el.style.transform = ''; setTimeout(() => (el.style.transition = ''), 360); }
    y0 = null; dy = 0;
  });
  return { el, close };
}

export function confirmSheet({ title, body = '', confirm = 'Confirm', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    const s = sheet(
      `<h3 class="title" style="font-size:22px">${esc(title)}</h3>
       <div class="muted mt-1">${body}</div>
       <div class="grid two mt-3">
         <button class="btn ghost" data-act="no">${esc(cancel)}</button>
         <button class="btn ${danger ? 'danger' : 'primary'}" data-act="yes">${esc(confirm)}</button>
       </div>`,
      { onClose: () => resolve(result) }
    );
    s.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      result = b.dataset.act === 'yes';
      s.close();
    });
  });
}

// ---------- Progress ring ----------
export function ring(pct, { size = 180, stroke = 12, color = 'var(--moss)', big = '', cap = '' } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const id = 'g' + Math.random().toString(36).slice(2, 8);
  return `<div class="ring" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7cc2c7"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>
      <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
      <circle class="bar" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="url(#${id})" stroke-width="${stroke}"
        stroke-dasharray="${c}" stroke-dashoffset="${c}" data-target="${c * (1 - Math.max(0, Math.min(1, pct)))}"/>
    </svg>
    <div class="label">${big}${cap ? `<div class="cap">${cap}</div>` : ''}</div>
  </div>`;
}

export function animateIn(root) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $$('.ring .bar[data-target]', root).forEach((b) => b.setAttribute('stroke-dashoffset', b.dataset.target));
    $$('.bar-fill[data-w]', root).forEach((b) => (b.style.width = b.dataset.w + '%'));
    $$('[data-count]', root).forEach((el) => countUp(el, +el.dataset.count, el.dataset.suffix || ''));
  }));
}

export function countUp(el, to, suffix = '', ms = 1200) {
  const t0 = performance.now();
  const dec = Number.isInteger(to) ? 0 : 1;
  const step = (t) => {
    const p = Math.min(1, (t - t0) / ms);
    const e = 1 - Math.pow(1 - p, 4);
    el.textContent = (to * e).toFixed(dec) + suffix;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function barRow(name, pct, val) {
  const cls = pct >= 70 ? '' : pct >= 50 ? 'mid' : 'low';
  return `<div class="bar-row"><div class="name">${esc(name)}</div><div class="val">${val}</div>
    <div class="bar-track"><div class="bar-fill ${cls}" data-w="${Math.round(pct)}"></div></div></div>`;
}

// ---------- Line chart ----------
export function lineChart(points, { h = 150 } = {}) {
  if (points.length < 2) return '';
  const w = 320, pad = 18, top = 10, bottom = 20;
  const n = points.length;
  const xs = (i) => pad + (i * (w - pad * 2)) / (n - 1);
  const ys = (v) => top + (1 - v / 100) * (h - top - bottom);
  const pts = points.map((p, i) => [xs(i), ys(p)]);
  const d = pts.map((p, i) => {
    if (i === 0) return `M${p[0]},${p[1]}`;
    const prev = pts[i - 1];
    const cx = (prev[0] + p[0]) / 2;
    return `C${cx},${prev[1]} ${cx},${p[1]} ${p[0]},${p[1]}`;
  }).join(' ');
  const area = `${d} L${pts[n - 1][0]},${h - bottom} L${pts[0][0]},${h - bottom} Z`;
  let len = 0;
  for (let i = 1; i < n; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * 1.15;
  const grid = [0, 50, 100].map((v) => `<line class="grid-line" x1="${pad}" x2="${w - pad}" y1="${ys(v)}" y2="${ys(v)}"/><text class="axis" x="0" y="${ys(v) + 3}">${v}</text>`).join('');
  const dots = pts.map((p, i) => `<circle class="dot" cx="${p[0]}" cy="${p[1]}" r="3.5" style="animation-delay:${0.3 + (i / n) * 1.4}s"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="--len:${Math.ceil(len)}">
    <defs><linearGradient id="gradArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc79a" stop-opacity=".28"/><stop offset="1" stop-color="#8fc79a" stop-opacity="0"/></linearGradient></defs>
    ${grid}<path class="area" d="${area}"/><path class="line" d="${d}" vector-effect="non-scaling-stroke"/>${dots}</svg>`;
}

// ---------- Effects ----------
export function confetti(n = 70) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#8fc79a', '#7cc2c7', '#e8d3a8', '#b9a7e0', '#e5b766'];
  const wrap = document.createElement('div');
  wrap.className = 'confetti';
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.setProperty('--x', (Math.random() - 0.5) * 200 + 'px');
    p.style.setProperty('--r', (Math.random() * 900 - 450) + 'deg');
    p.style.setProperty('--d', 1.8 + Math.random() * 1.6 + 's');
    p.style.setProperty('--delay', Math.random() * 0.4 + 's');
    wrap.appendChild(p);
  }
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 4200);
}

export function fireflies(n = 14) {
  const root = $('.fireflies');
  if (!root || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < n; i++) {
    const f = document.createElement('span');
    f.className = 'firefly';
    f.style.left = Math.random() * 100 + '%';
    f.style.top = 20 + Math.random() * 80 + '%';
    f.style.setProperty('--x', (Math.random() - 0.5) * 120 + 'px');
    f.style.setProperty('--y', -(30 + Math.random() * 90) + 'px');
    f.style.setProperty('--d', 10 + Math.random() * 12 + 's');
    f.style.setProperty('--delay', -Math.random() * 20 + 's');
    f.style.setProperty('--o', (0.3 + Math.random() * 0.5).toFixed(2));
    root.appendChild(f);
  }
}

export function ripple(btn, e) {
  const r = btn.getBoundingClientRect();
  const s = Math.max(r.width, r.height) * 0.6;
  const sp = document.createElement('span');
  sp.className = 'ripple';
  const x = (e?.clientX ?? r.left + r.width / 2) - r.left - s / 2;
  const y = (e?.clientY ?? r.top + r.height / 2) - r.top - s / 2;
  sp.style.cssText = `width:${s}px;height:${s}px;left:${x}px;top:${y}px`;
  btn.appendChild(sp);
  setTimeout(() => sp.remove(), 650);
}

// ---------- Formatting ----------
export function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
export function fmtDur(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m ${sec % 60 ? (sec % 60) + 's' : ''}`.trim();
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
export function fmtDate(ts, opts = { day: 'numeric', month: 'short' }) {
  return new Date(ts).toLocaleDateString(undefined, opts);
}
export function fmtWhen(ts) {
  const d = new Date(ts), now = new Date();
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  const t = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days === 0) return `Today, ${t}`;
  if (days === 1) return `Yesterday, ${t}`;
  if (days < 7) return `${d.toLocaleDateString(undefined, { weekday: 'long' })}, ${t}`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}
export function scoreClass(pct) { return pct >= 70 ? 'hi' : pct >= 50 ? 'md' : 'lo'; }
export function plural(n, w) { return `${n} ${w}${n === 1 ? '' : 's'}`; }
