// Draws the visuals in mock exam files as SVG: line and bar charts, pie
// charts, tables, process diagrams, and maps / plans / labelled diagrams.
// Every visual also carries alt_text, shown under a "Describe" toggle.

import { esc } from './markdown.js';

const PALETTE = ['#8fc79a', '#7cc2c7', '#e8d3a8', '#b9a7e0', '#e0907a', '#e5b766', '#b7d3b0'];
const fmt = (n) => (Math.abs(n) >= 1000 ? n.toLocaleString('en-GB') : String(n));

export function visualHTML(v, { alt = true } = {}) {
  if (!v) return '';
  let body = '';
  try { body = draw(v); } catch (e) { console.warn('visual', e); body = ''; }
  const note = v.data?.note || v.note || v.data?.source_note || v.data?.scale_note;
  return `<figure class="visual">
    ${v.title ? `<figcaption class="v-title">${esc(v.title)}</figcaption>` : ''}
    ${body || `<p class="small muted">${esc(v.alt_text || '')}</p>`}
    ${note ? `<p class="tiny faint mt-1">${esc(note)}</p>` : ''}
    ${alt && body && v.alt_text ? `<details class="v-alt"><summary>Describe this visual</summary><p class="small muted">${esc(v.alt_text)}</p></details>` : ''}
  </figure>`;
}

function draw(v) {
  const d = v.data || {};
  switch (v.type) {
    case 'line_graph': return lineGraph(d);
    case 'bar_chart': return barChart(d);
    case 'pie_chart': return pies(d);
    case 'table': return table(d);
    case 'mixed': return (d.parts || []).map((p) => `<div class="v-part">${p.title ? `<div class="v-sub">${esc(p.title)}</div>` : ''}${draw(p)}</div>`).join('');
    case 'process': return d.maps ? maps(d) : process(d);
    case 'diagram': return d.maps ? maps(d) : process(d);
    case 'map': case 'plan': return maps(d);
    default: return d.maps ? maps(d) : d.stages ? process(d) : d.rows ? table(d) : '';
  }
}

function legend(series) {
  return `<div class="v-legend">${series.map((s, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function axes(W, H, L, B, max, unit, yLabel) {
  const ticks = 5;
  let s = '';
  for (let i = 0; i <= ticks; i++) {
    const val = (max / ticks) * i;
    const y = H - B - ((H - B - 14) * i) / ticks;
    s += `<line class="v-grid" x1="${L}" x2="${W - 8}" y1="${y}" y2="${y}"/><text class="v-ax" x="${L - 6}" y="${y + 3.5}" text-anchor="end">${fmt(+val.toFixed(1))}</text>`;
  }
  if (yLabel) s += `<text class="v-ax" transform="translate(11 ${(H - B) / 2 + 7}) rotate(-90)" text-anchor="middle">${esc(yLabel)}${unit && !yLabel.includes(unit) ? ` (${esc(unit)})` : ''}</text>`;
  return s;
}

function lineGraph(d) {
  const W = 360, H = 230, L = 46, B = 34;
  const cats = d.categories || [];
  const series = d.series || [];
  const max = niceMax(Math.max(...series.flatMap((s) => s.values)));
  const x = (i) => L + 8 + (i * (W - L - 24)) / Math.max(1, cats.length - 1);
  const y = (v) => H - B - ((H - B - 14) * v) / max;
  let s = axes(W, H, L, B, max, d.unit, d.y_label);
  cats.forEach((c, i) => (s += `<text class="v-ax" x="${x(i)}" y="${H - B + 16}" text-anchor="middle">${esc(c)}</text>`));
  if (d.x_label) s += `<text class="v-ax" x="${(W + L) / 2}" y="${H - 3}" text-anchor="middle">${esc(d.x_label)}</text>`;
  series.forEach((se, k) => {
    const c = PALETTE[k % PALETTE.length];
    const pts = se.values.map((v, i) => [x(i), y(v)]);
    s += `<polyline fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round" points="${pts.map((p) => p.join(',')).join(' ')}"/>`;
    s += pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.2" fill="${c}"><title>${esc(se.name)} ${esc(cats[i])}: ${fmt(se.values[i])}${esc(d.unit || '')}</title></circle>`).join('');
  });
  return `<svg class="v-svg" viewBox="0 0 ${W} ${H}" role="img">${s}</svg>${legend(series)}`;
}

function barChart(d) {
  const cats = d.categories || [];
  const series = d.series || [];
  const max = niceMax(Math.max(...series.flatMap((s) => s.values)));
  if (d.orientation === 'horizontal') {
    const rowH = 12 * series.length + 10;
    const W = 360, L = 110, T = 8, H = T + rowH * cats.length + 30;
    let s = '';
    for (let i = 0; i <= 5; i++) {
      const xv = L + ((W - L - 14) * i) / 5;
      s += `<line class="v-grid" x1="${xv}" x2="${xv}" y1="${T}" y2="${H - 26}"/><text class="v-ax" x="${xv}" y="${H - 12}" text-anchor="middle">${fmt(+((max / 5) * i).toFixed(1))}</text>`;
    }
    cats.forEach((c, i) => {
      const y0 = T + i * rowH;
      s += `<text class="v-ax" x="${L - 6}" y="${y0 + rowH / 2 + 3}" text-anchor="end">${esc(c)}</text>`;
      series.forEach((se, k) => {
        const w = ((W - L - 14) * se.values[i]) / max;
        s += `<rect x="${L}" y="${y0 + 5 + k * 12}" width="${w}" height="10" rx="2" fill="${PALETTE[k % PALETTE.length]}"><title>${esc(se.name)} ${esc(c)}: ${fmt(se.values[i])}</title></rect>`;
      });
    });
    return `<svg class="v-svg" viewBox="0 0 ${W} ${H}" role="img">${s}</svg>${series.length > 1 ? legend(series) : ''}`;
  }
  const W = 360, H = 250, L = 46, B = 58;
  const gw = (W - L - 14) / cats.length;
  const bw = Math.min(18, (gw - 8) / series.length);
  const y = (v) => H - B - ((H - B - 14) * v) / max;
  let s = axes(W, H, L, B, max, d.unit, d.y_label);
  cats.forEach((c, i) => {
    const gx = L + 4 + i * gw + (gw - bw * series.length) / 2;
    series.forEach((se, k) => {
      const v = se.values[i];
      s += `<rect x="${gx + k * bw}" y="${y(v)}" width="${bw - 1.5}" height="${H - B - y(v)}" rx="2" fill="${PALETTE[k % PALETTE.length]}"><title>${esc(se.name)} ${esc(c)}: ${fmt(v)}</title></rect>`;
    });
    const words = String(c).split(' ');
    const lines = [];
    words.forEach((w) => { const l = lines[lines.length - 1]; if (l && (l + ' ' + w).length <= Math.max(6, Math.floor(gw / 5.2))) lines[lines.length - 1] = l + ' ' + w; else lines.push(w); });
    lines.slice(0, 3).forEach((ln, j) => (s += `<text class="v-ax" font-size="${gw < 60 ? 8 : 9.5}" x="${L + 4 + i * gw + gw / 2}" y="${H - B + 14 + j * 11}" text-anchor="middle">${esc(ln)}</text>`));
  });
  return `<svg class="v-svg" viewBox="0 0 ${W} ${H}" role="img">${s}</svg>${series.length > 1 ? legend(series) : ''}`;
}

function pies(d) {
  return `<div class="v-pies">${(d.charts || []).map((c) => pie(c, d.unit)).join('')}</div>`;
}
function pie(c, unit = '%') {
  const total = c.slices.reduce((s, x) => s + x.value, 0) || 1;
  let a = -Math.PI / 2, s = '';
  const R = 70, cx = 80, cy = 80;
  c.slices.forEach((sl, i) => {
    const da = (sl.value / total) * Math.PI * 2;
    const x1 = cx + R * Math.cos(a), y1 = cy + R * Math.sin(a);
    const x2 = cx + R * Math.cos(a + da), y2 = cy + R * Math.sin(a + da);
    s += `<path d="M${cx},${cy} L${x1},${y1} A${R},${R} 0 ${da > Math.PI ? 1 : 0} 1 ${x2},${y2} Z" fill="${PALETTE[i % PALETTE.length]}" stroke="#0b1411" stroke-width="1.5"><title>${esc(sl.label)}: ${sl.value}${esc(unit)}</title></path>`;
    a += da;
  });
  return `<div class="v-pie">${c.title ? `<div class="v-sub">${esc(c.title)}</div>` : ''}<svg class="v-svg" viewBox="0 0 160 160" style="max-width:180px">${s}</svg>
    <div class="v-legend col">${c.slices.map((sl, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(sl.label)} <b>${sl.value}${esc(unit)}</b></span>`).join('')}</div></div>`;
}

function table(d) {
  return `<div class="v-table-wrap"><table class="v-table"><thead><tr>${(d.columns || []).map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${(d.rows || []).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${d.unit ? `<p class="tiny faint">${esc(d.unit)}</p>` : ''}`;
}

function process(d) {
  const stages = d.stages || [];
  const byStep = Object.fromEntries(stages.map((s) => [s.step, s]));
  return `<ol class="v-process">${stages.map((s) => {
    const back = (s.next || []).filter((n) => n < s.step).map((n) => byStep[n]?.label || n);
    return `<li><div class="v-step"><span class="n">${esc(s.step)}</span><div><b>${esc(s.label)}</b>${s.description ? `<div class="small muted">${esc(s.description)}</div>` : ''}${back.length ? `<div class="tiny" style="color:var(--amber)">↺ back to ${back.map(esc).join(', ')}</div>` : ''}</div></div></li>`;
  }).join('')}</ol>${d.layout === 'cycle' ? '<p class="tiny faint">The process repeats as a cycle.</p>' : ''}`;
}

function maps(d) {
  const W = d.width || 100, H = d.height || 70;
  const fs = W / 34;
  return `<div class="v-maps">${(d.maps || []).map((m) => {
    let shapes = '', labels = '';
    (m.elements || []).forEach((e) => {
      const slot = e.slot != null;
      const cls = slot ? 'm-slot' : `m-${e.shape}`;
      if (e.shape === 'rect') shapes += `<rect class="${cls}" x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${W / 200}"/>`;
      else if (e.shape === 'circle') shapes += `<ellipse class="${cls}" cx="${e.x + (e.w || 0) / 2}" cy="${e.y + (e.h || 0) / 2}" rx="${(e.w || 4) / 2}" ry="${(e.h || 4) / 2}"/>`;
      else if (e.shape === 'polygon') shapes += `<polygon class="${cls}" points="${(e.points || []).map((p) => p.join(',')).join(' ')}"/>`;
      else if (e.shape === 'line') shapes += `<polyline class="m-line" style="stroke-width:${W / 110}" points="${(e.points || []).map((p) => p.join(',')).join(' ')}"/>`;
      const text = slot ? e.slot : String(e.label || '').replace(/\[\[(\d+)\]\]/g, '($1)');
      if (!text) return;
      let cx, cy;
      if (e.shape === 'line' && e.points?.length) { const p = e.points[Math.floor((e.points.length - 1) / 2)], q = e.points[Math.ceil((e.points.length - 1) / 2)]; cx = (p[0] + q[0]) / 2; cy = (p[1] + q[1]) / 2 - fs * 0.4; }
      else if (e.shape === 'polygon' && e.points?.length) { cx = e.points.reduce((s, p) => s + p[0], 0) / e.points.length; cy = e.points.reduce((s, p) => s + p[1], 0) / e.points.length + fs * 0.35; }
      else { cx = e.x + (e.w || 0) / 2; cy = e.y + (e.h || 0) / 2 + fs * 0.35; }
      const size = slot ? fs * 1.15 : fs * (e.w && e.w < W / 7 ? 0.8 : 0.9);
      labels += `<text class="${slot ? 'm-slot-t' : 'm-t'}" x="${cx}" y="${cy}" font-size="${size}" text-anchor="middle">${esc(text)}</text>`;
    });
    return `<div class="v-map">${d.maps.length > 1 && m.title ? `<div class="v-sub">${esc(m.title)}</div>` : ''}
      <svg class="v-svg map" viewBox="${-fs * 0.5} ${-fs * 0.5} ${W + fs} ${H + fs * 1.5}" role="img">${shapes}${labels}
      ${d.compass ? `<text class="m-t" x="${W - fs * 0.5}" y="${H + fs * 0.9}" font-size="${fs * 0.8}" text-anchor="end">N ↑</text>` : ''}</svg></div>`;
  }).join('')}</div>`;
}
