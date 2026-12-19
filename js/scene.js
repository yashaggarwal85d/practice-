// ASCII shoreline backdrop: an aerial view of surf breaking on a beach,
// drawn as a grid of characters. Sea sits top-left, sand bottom-right,
// and every few seconds a wave rolls in, runs up the sand as bright foam
// and drains back, leaving lace behind it.
//
// Rendering is a glyph atlas (each character pre-drawn once per colour)
// blitted per cell, plus a cheap low-res bloom pass.

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const FOAM = ' .:~+oxO08@';   // light → dense
const SAND = ' .,:*+o';
const T = 7;                   // seconds between waves
const APPROACH = 1.35 * T;     // time a crest takes to travel in

// Palette: index ranges are used by the shader below.
const SEA = ['#06201f', '#0b3532', '#11504a', '#1b6d63', '#2a8f80', '#49b3a0'];
const SURF = ['#5fc2ae', '#86d6c4', '#b4e8dc', '#dcf5ef', '#f4fffc'];
const GOLD = ['#4a3216', '#8a5a24', '#c0822f', '#e0a046', '#f2c46a', '#fbe2a4', '#5fc2ae'];
const PALETTE = [...SEA, ...SURF, ...GOLD];
const P_SEA = 0, P_SURF = SEA.length, P_GOLD = SEA.length + SURF.length;

// ---------- value noise ----------
const perm = new Uint8Array(512);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = 1337;
  for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const fade = (t) => t * t * (3 - 2 * t);
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const X = xi & 255, Y = yi & 255;
  const a = perm[perm[X] + Y], b = perm[perm[X + 1] + Y];
  const c = perm[perm[X] + Y + 1], d = perm[perm[X + 1] + Y + 1];
  const u = fade(xf), v = fade(yf);
  const top = a + (b - a) * u, bot = c + (d - c) * u;
  return (top + (bot - top) * v) / 255; // 0..1
}
const fbm = (x, y) => noise(x, y) * 0.65 + noise(x * 2.3 + 17, y * 2.3 - 9) * 0.35;
// Cheap per-cell hash for sparkle and sand grain.
const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

// Swash profile after a wave reaches the beach: quick run-up, slow drain.
function swash(s) {
  if (s < 0) return 0;
  if (s < 1.3) return easeOut(s / 1.3);
  const r = (s - 1.3) / (T * 1.1);
  return r >= 1 ? 0 : 1 - smooth(0, 1, r);
}

function shoreline(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const bloom = document.createElement('canvas');
  const bctx = bloom.getContext('2d');
  let W, H, dpr, cw, chh, cols, rows, atlas, line;

  function buildAtlas() {
    atlas = document.createElement('canvas');
    const glyphs = FOAM + SAND;
    atlas.width = Math.ceil(cw * dpr) * glyphs.length;
    atlas.height = Math.ceil(chh * dpr) * PALETTE.length;
    const a = atlas.getContext('2d');
    a.font = `${Math.round(chh * 0.95 * dpr)}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
    a.textAlign = 'center'; a.textBaseline = 'middle';
    const gw = Math.ceil(cw * dpr), gh = Math.ceil(chh * dpr);
    PALETTE.forEach((col, r) => {
      a.fillStyle = col;
      for (let g = 0; g < glyphs.length; g++) a.fillText(glyphs[g], g * gw + gw / 2, r * gh + gh / 2 + dpr * 0.5);
    });
    atlas.gw = gw; atlas.gh = gh;
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    // About 9k cells at most, so even a big desktop window stays light.
    cw = Math.max(5.6, Math.sqrt((W * H) / 13500)); chh = cw * 1.5;
    cols = Math.ceil(W / cw); rows = Math.ceil(H / chh);
    bloom.width = Math.ceil(canvas.width / 6); bloom.height = Math.ceil(canvas.height / 6);
    // Shoreline runs from near the top-right corner down to the left edge.
    const x0 = W * 1.02, y0 = H * 0.06, x1 = -W * 0.08, y1 = H * 0.74;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const dx = (x1 - x0) / len, dy = (y1 - y0) / len;
    line = { x0, y0, dx, dy, nx: -dy, ny: dx, scale: Math.min(1.25, Math.max(0.8, Math.hypot(W, H) / 1100)) };
    if (line.nx * (W - x0) + line.ny * (H - y0) < 0) { line.nx *= -1; line.ny *= -1; }
    buildAtlas();
  }

  function draw(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#020605';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const { x0, y0, dx, dy, nx, ny, scale: k } = line;
    // Faint colour wash under the glyphs: deep teal sea, warm sand haze.
    const gx = x0 * dpr, gy = y0 * dpr, R = 900 * k * dpr;
    const wash = ctx.createLinearGradient(gx - nx * R, gy - ny * R, gx + nx * R, gy + ny * R);
    wash.addColorStop(0, 'rgba(0, 0, 0, 0)');
    wash.addColorStop(0.38, 'rgba(14, 62, 58, 0.30)');
    wash.addColorStop(0.5, 'rgba(40, 70, 60, 0.22)');
    wash.addColorStop(0.6, 'rgba(92, 64, 26, 0.2)');
    wash.addColorStop(1, 'rgba(30, 20, 8, 0.06)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const D = 520 * k, eMin = -30 * k, eMax = 70 * k;
    const n = Math.floor(t / T);
    // Waves that matter right now: up to two crests in flight plus the
    // last two that have broken (their swash and lace still show).
    const waves = [];
    for (let i = n - 3; i <= n; i++) {
      const age = t - i * T;
      if (age >= 0) waves.push({ age, seed: (i * 0.618) % 1 });
    }
    const gw = atlas.gw, gh = atlas.gh;
    const sw = cw * dpr, sh = chh * dpr;
    const ox = (gw - sw) / 2, oy = (gh - sh) / 2;

    for (let r = 0; r < rows; r++) {
      const py = (r + 0.5) * chh;
      for (let c = 0; c < cols; c++) {
        const px = (c + 0.5) * cw;
        const u = (px - x0) * nx + (py - y0) * ny;      // + towards sand
        const al = (px - x0) * dx + (py - y0) * dy;     // along the shore

        // Wet edge: the furthest reach of every wave still draining.
        let run = 0, fresh = 0;
        for (const w of waves) {
          const s = w.age - APPROACH;
          if (s < -0.0001) continue;
          const reach = (0.55 + 0.45 * noise(al * 0.006 + w.seed * 40, w.seed * 7)) * swash(s);
          if (reach > run) { run = reach; fresh = Math.max(0, 1 - s / (T * 0.9)); }
        }
        const cusp = (noise(al * 0.012 + 3.1, t * 0.03) - 0.5) * 50 * k;
        const edge = eMin + (eMax - eMin) * run + cusp;
        const d = edge - u;                               // > 0 means wet

        let ch = 0, set = 0, pal = 0, alpha = 0;
        if (d > 0) {
          // Foam texture: domain-warped noise gives lumps of white with dark holes.
          const wx = al * 0.045 + t * 0.06, wy = u * 0.06 - t * 0.18;
          const warp = noise(wx * 0.5 + 5.2, wy * 0.5 - 1.3) * 2.2;
          const lace = fbm(wx + warp, wy - warp * 0.7);
          // Water. Base: faint rippling sea, darker further out.
          const deep = smooth(0, D * 1.25, d);
          const ripple = fbm(al * 0.018 - t * 0.03, u * 0.028 - t * 0.22);
          let foam = 0;
          // Leading foam line hugging the wet edge.
          foam = Math.max(foam, (1 - smooth(6 * k, 44 * k, d)) * (0.6 + 0.4 * fresh) * (0.5 + lace * 0.8));
          // Lace left behind by recent waves, fading as it drains.
          for (const w of waves) {
            const s = w.age - APPROACH;
            if (s < 0 || s > T * 1.6) continue;
            const life = 1 - s / (T * 1.6);
            const spread = (70 + 210 * Math.min(1, s / 2.4)) * k;
            const band = 1 - smooth(spread * 0.4, spread, d);
            const holes = smooth(0.44, 0.58, lace + (life - 0.5) * 0.3);
            foam = Math.max(foam, band * holes * Math.min(1, life * 1.25));
          }
          // Incoming crests: bands parallel to the shore, breaking as they near it.
          for (const w of waves) {
            if (w.age >= APPROACH) continue;
            const p = w.age / APPROACH;
            const cu = -D + (D + eMin) * (p * p * (3 - 2 * p) * 0.4 + p * 0.6);
            const breaking = Math.pow(p, 1.6);
            const width = (8 + 34 * breaking) * k;
            const off = u - cu - (noise(al * 0.01 + w.seed * 9, 1.7) - 0.5) * 40 * k;
            if (off > -width * 3 && off < width) {
              const front = off > 0 ? 1 - smooth(0, width * 0.35, off) : 1 - smooth(0, width * (1.2 + 2 * breaking), -off);
              const crest = front * (0.25 + 0.8 * breaking) * (0.45 + 0.8 * lace);
              foam = Math.max(foam, crest);
            }
          }
          foam = clamp01(foam);
          // Open water: scattered dim glints that thicken where ripples gather.
          const glint = hash(c * 7 + 3, r * 13 + 1);
          const sea = glint < ripple * ripple * 0.9 ? (0.1 + ripple * 0.45) * (1 - deep * 0.8) : 0;
          const v = Math.max(foam, sea);
          if (v > 0.06) {
            set = 0;
            ch = Math.min(FOAM.length - 1, 1 + Math.floor(v * (FOAM.length - 1)));
            if (foam > 0.42) { pal = P_SURF + Math.min(SURF.length - 1, Math.floor((foam - 0.42) * 1.9 * SURF.length)); alpha = 0.7 + foam * 0.3; }
            else { pal = P_SEA + Math.min(SEA.length - 1, Math.floor(v * 2 * SEA.length)); alpha = 0.45 + v; }
          }
        } else {
          // Sand: sparse warm grains, damp and darker just above the water.
          const dry = -d;
          const g = hash(c, r);
          const damp = 1 - smooth(0, 90 * k, dry);
          const twinkle = 0.5 + 0.5 * Math.sin(t * (0.6 + g * 1.8) + g * 40);
          const dens = 0.42 + 0.2 * noise(c * 0.08, r * 0.08) - damp * 0.12;
          if (g < dens) {
            const h2 = hash(r + 911, c + 77);
            set = 1;
            ch = 1 + Math.floor(h2 * h2 * h2 * (SAND.length - 1));
            if (h2 > 0.985) pal = P_GOLD + 6;                 // the odd sea-glass speck
            else pal = P_GOLD + 1 + Math.min(4, Math.floor(h2 * 4.6 + twinkle * 0.8));
            const fadeFar = 1 - smooth(260 * k, 900 * k, dry) * 0.55;
            alpha = (0.45 + 0.55 * h2 * twinkle) * fadeFar * (1 - damp * 0.5);
          }
        }
        if (alpha > 0.02 && ch > 0) {
          const g = set === 0 ? ch : FOAM.length + ch;
          ctx.globalAlpha = alpha > 1 ? 1 : alpha;
          ctx.drawImage(atlas, g * gw + ox, pal * gh + oy, sw, sh, c * sw, r * sh, sw, sh);
        }
      }
    }
    // Bloom: shrink, then add back softly so foam glows like the video.
    ctx.globalAlpha = 1;
    bctx.clearRect(0, 0, bloom.width, bloom.height);
    bctx.drawImage(canvas, 0, 0, bloom.width, bloom.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bloom, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  resize();
  let resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { resize(); if (reduce) draw(T * 3 + APPROACH + 0.8); }, 120); });

  const t0 = performance.now() - (APPROACH - 1.5) * 1000; // open on a wave about to break
  if (reduce) { draw(T * 3 + APPROACH + 0.8); return; }

  let last = 0, running = true;
  const frame = (now) => {
    if (!running) return;
    requestAnimationFrame(frame);
    if (now - last < 40) return; // ~25fps is smooth enough for surf and easy on battery
    last = now;
    draw((now - t0) / 1000);
  };
  requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) { last = 0; requestAnimationFrame(frame); }
  });
  // Exposed for screenshots and tests: render a given moment.
  canvas.renderAt = (sec) => { running = false; draw(sec); };
}

export function startScene() {
  const c = document.querySelector('.ambient canvas');
  if (c) shoreline(c);
}
