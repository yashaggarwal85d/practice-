// Night-forest backdrop: a soft moon, a single pine-line silhouette and
// canvas fireflies that wander, pulse and glow. Kept deliberately simple.

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function pines(w, h) {
  // One ridge of pine silhouettes along the bottom edge.
  let x = -10, d = `M0 ${h}`;
  const base = h * 0.62;
  while (x < w + 20) {
    const tw = 14 + Math.random() * 22;
    const th = 30 + Math.random() * 70;
    const y = base - Math.sin(x / w * Math.PI) * 8 + Math.random() * 10;
    d += ` L${x} ${y} L${x + tw / 2} ${y - th} L${x + tw} ${y}`;
    x += tw * (0.55 + Math.random() * 0.35);
  }
  return d + ` L${w} ${h} Z`;
}

function buildLandscape(root) {
  const w = 400, h = 160;
  root.innerHTML = `
    <svg class="hills" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 ${h * 0.55} C ${w * 0.2} ${h * 0.35}, ${w * 0.4} ${h * 0.5}, ${w * 0.6} ${h * 0.4} S ${w * 0.9} ${h * 0.45}, ${w} ${h * 0.38} L${w} ${h} L0 ${h} Z" fill="#10231c"/>
      <path d="${pines(w, h)}" fill="#0a1813"/>
    </svg>`;
}

function fireflies(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, flies = [];
  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(70, Math.max(32, (W * H) / 9000)));
    flies = Array.from({ length: n }, () => spawn(true));
  };
  const spawn = (anywhere) => ({
    x: Math.random() * W,
    // Denser near the treeline, a few drifting higher.
    y: anywhere ? H * (0.35 + Math.pow(Math.random(), 0.6) * 0.65) : H + 10,
    a: Math.random() * Math.PI * 2,
    v: 0.12 + Math.random() * 0.25,
    r: 1.2 + Math.random() * 1.6,
    phase: Math.random() * 10,
    rate: 0.35 + Math.random() * 0.5,
    hue: 62 + Math.random() * 22,
  });
  resize();
  addEventListener('resize', resize);

  let last = 0, running = true;
  const frame = (t) => {
    if (!running) return;
    requestAnimationFrame(frame);
    if (t - last < 30) return; // ~33fps is plenty and kinder to battery
    const dt = Math.min(3, (t - last) / 16.7);
    last = t;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (const f of flies) {
      f.a += (Math.random() - 0.5) * 0.25 * dt;
      f.x += Math.cos(f.a) * f.v * dt;
      f.y += Math.sin(f.a) * f.v * dt - 0.03 * dt;
      if (f.x < -20) f.x = W + 20; else if (f.x > W + 20) f.x = -20;
      if (f.y < H * 0.2 || f.y > H + 20) Object.assign(f, spawn(true));
      // Slow pulse: mostly dim, brief bright glow, like real fireflies.
      const p = (Math.sin((t / 1000) * f.rate * 2 + f.phase) + 1) / 2;
      const glow = 0.08 + Math.pow(p, 3) * 0.92;
      const R = f.r * 7;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
      g.addColorStop(0, `hsla(${f.hue}, 95%, 75%, ${glow})`);
      g.addColorStop(0.25, `hsla(${f.hue}, 90%, 60%, ${glow * 0.35})`);
      g.addColorStop(1, `hsla(${f.hue}, 90%, 50%, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(f.x, f.y, R, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `hsla(${f.hue}, 100%, 92%, ${glow})`;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.6, 0, Math.PI * 2); ctx.fill();
    }
  };
  requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) { last = performance.now(); requestAnimationFrame(frame); }
  });
}

export function startScene() {
  const land = document.querySelector('.ambient .land');
  if (land) buildLandscape(land);
  const c = document.querySelector('.ambient canvas');
  if (c && !reduce) fireflies(c);
}
