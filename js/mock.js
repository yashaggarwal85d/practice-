// Full-length mock exams (IELTS Academic engine).
//
// A mock domain lists mock files in `mocks: [{ id, title, file }]`. Each file
// follows the IELTS mock JSON format (sections: listening, reading, writing,
// speaking). This module runs a whole mock section by section, marks
// Listening and Reading, lets you band Writing and Speaking yourself against
// the model answers, and saves the attempt into the domain's history like any
// other session.

import { md, esc } from './markdown.js';
import { $, $$, html, icon, backBtn, toast, sheet, confirmSheet, ring, animateIn, barRow, confetti, fmtClock, fmtDur, fmtWhen, plural } from './ui.js';
import { visualHTML } from './visuals.js';
import * as store from './store.js';
import * as gh from './github.js';
import { initApc, apcDomainCard, apcAttemptRow, viewApcDomain, viewApcIntro, runApc, viewApcResult } from './apc.js';

let H = null; // { go, onCleanup, notFound }
export function initMock(helpers) { H = helpers; initApc(helpers, { mockSession }); }

// ======================================================================== Data
const cache = new Map();
export async function loadMock(domain, mockId) {
  const meta = (domain.mocks || []).find((m) => m.id === mockId);
  if (!meta) return null;
  if (cache.has(meta.file)) return cache.get(meta.file);
  const res = await fetch(meta.file, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${meta.file} (${res.status})`);
  const data = await res.json();
  data._meta = meta;
  cache.set(meta.file, data);
  return data;
}
const sectionOf = (m, name) => m.sections.find((s) => s.section === name);

const SECTIONS = {
  listening: { name: 'Listening', icon: '🎧', short: 'L' },
  reading: { name: 'Reading', icon: '📖', short: 'R' },
  writing: { name: 'Writing', icon: '✍️', short: 'W' },
  speaking: { name: 'Speaking', icon: '🗣️', short: 'S' },
};
const ORDER = ['listening', 'reading', 'writing', 'speaking'];

const TYPE_NAMES = {
  true_false_not_given: 'True / False / Not Given', yes_no_not_given: 'Yes / No / Not Given',
  multiple_choice_multi: 'Choose two / three', summary_completion_options: 'Summary (word box)',
  flowchart_completion: 'Flow-chart completion',
};
export const typeName = (t) => TYPE_NAMES[t] || (t.charAt(0).toUpperCase() + t.slice(1)).replace(/_/g, ' ');
const TFNG = { true_false_not_given: ['TRUE', 'FALSE', 'NOT GIVEN'], yes_no_not_given: ['YES', 'NO', 'NOT GIVEN'] };

function groupsOf(sec) {
  const out = [];
  (sec.parts || sec.passages || []).forEach((p, i) => (p.question_groups || []).forEach((g) => out.push({ g, unit: i })));
  return out;
}
const isSetGroup = (g) => g.questions.some((q) => q.answer?.type === 'option_set');
const wordCount = (s) => (String(s || '').trim().match(/\S+/g) || []).length;

// ======================================================================== Marking
const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '').trim();

/** Marks one Listening or Reading section. Returns { raw, max, items: [{ q, g, unit, user, st }] }. */
export function markSection(sec, ans = {}, sets = {}) {
  const items = [];
  for (const { g, unit } of groupsOf(sec)) {
    if (isSetGroup(g)) {
      const chosen = sets[g.group_id] || [];
      const acc = (g.questions[0].answer.accepted || []).map(norm);
      const k = Math.min(g.questions.length, chosen.filter((c) => acc.includes(norm(c))).length);
      g.questions.forEach((q, i) => items.push({ q, g, unit, user: chosen.join(', '), st: !chosen.length ? 'skipped' : i < k ? 'correct' : 'wrong' }));
      continue;
    }
    for (const q of g.questions) {
      const user = ans[q.question_id];
      if (user == null || String(user).trim() === '') { items.push({ q, g, unit, user: '', st: 'skipped' }); continue; }
      const acc = q.answer?.accepted || (q.correct_option ? [q.correct_option] : []);
      let ok = acc.some((a) => norm(a) === norm(user));
      const max = g.answer_rules?.max_words;
      if (ok && q.answer?.type === 'text' && max && wordCount(user) > max + 1) ok = false;
      items.push({ q, g, unit, user: String(user), st: ok ? 'correct' : 'wrong' });
    }
  }
  const raw = items.filter((x) => x.st === 'correct').length;
  return { raw, max: items.length, items };
}

export function toBand(table, raw) {
  const row = (table || []).find((r) => raw >= r.min && raw <= r.max);
  return row ? row.band : null;
}
const floorHalf = (x) => Math.floor(x * 2 + 1e-9) / 2;
const roundOverall = (x) => Math.floor(x * 2 + 0.5) / 2;
const avg = (arr) => arr.reduce((s, x) => s + x, 0) / arr.length;

export const W_CRIT = [['ta', 'Task achievement / response'], ['cc', 'Coherence & cohesion'], ['lr', 'Lexical resource'], ['gra', 'Grammar range & accuracy']];
export const S_CRIT = [['fc', 'Fluency & coherence'], ['lr', 'Lexical resource'], ['gra', 'Grammar range & accuracy'], ['p', 'Pronunciation']];

function critBand(obj, crit) {
  if (!obj) return null;
  const v = crit.map(([k]) => obj[k]).filter((x) => x != null);
  return v.length === crit.length ? floorHalf(avg(v)) : null;
}

/** Fills a.bands from raw scores and self-assessment. */
export function computeBands(a) {
  const b = { ...(a.bands || {}) };
  const sw = a.self?.writing || {};
  const t1 = critBand(sw[1], W_CRIT), t2 = critBand(sw[2], W_CRIT);
  b.writingTasks = { 1: t1, 2: t2 };
  b.writing = a.sections.includes('writing') && t1 != null && t2 != null ? floorHalf((t1 + 2 * t2) / 3) : null;
  b.speaking = a.sections.includes('speaking') ? critBand(a.self?.speaking, S_CRIT) : null;
  const have = ORDER.filter((k) => a.sections.includes(k)).map((k) => b[k]);
  b.overall = have.length === 4 && have.every((x) => x != null) ? roundOverall(avg(have)) : null;
  const known = have.filter((x) => x != null);
  b.estimate = known.length ? roundOverall(avg(known)) : null;
  a.bands = b;
  return b;
}
export const headline = (a) => a.bands?.overall ?? a.bands?.estimate ?? null;
const bandTxt = (x) => (x == null ? '–' : Number(x).toFixed(1));

// ======================================================================== Session
const KEY = 'grove.mock';
export const mockSession = {
  get() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } },
  set(s) { localStorage.setItem(KEY, JSON.stringify(s)); },
  clear() { localStorage.removeItem(KEY); },
};

function startMock(d, m, plan) {
  const s = {
    id: store.uid(), domainId: d.id, mockId: m.mock_id, title: m.title || m._meta.title, plan, idx: 0,
    stage: 'ready', startedAt: Date.now(), sec: {}, ans: {}, sets: {}, essays: { 1: '', 2: '' }, notes: '',
    secTime: {}, audio: { mode: 'voice', rate: 1 }, record: false,
  };
  mockSession.set(s);
  H.go('/mock');
}

export function resumeCard() {
  const s = mockSession.get();
  if (!s) return '';
  const k = s.plan[s.idx] || '';
  const name = SECTIONS[k]?.name || (k ? `Paper ${k.slice(1)}` : '');
  return html`<a class="card link mb-2" href="#/mock" style="border-color:rgba(185,167,224,.35)">
    <div class="row between"><div><div class="eyebrow" style="color:var(--lilac)">${s.paused ? 'Paused' : 'In progress'}</div><div class="h3 mt-1">${esc(s.title)}</div>
    <div class="small muted">${name} · section ${s.idx + 1} of ${s.plan.length}</div></div>${icon.chev}</div></a>`;
}

// ======================================================================== Domain view
export function mockDomainCard(d) {
  if (d.engine === 'apc') return apcDomainCard(d);
  const list = store.liveAttempts(d.id).filter((a) => a.mode === 'mock');
  const bands = list.map(headline).filter((x) => x != null);
  const best = bands.length ? Math.max(...bands) : null;
  const done = new Set(list.map((a) => a.testId));
  const n = (d.mocks || []).length;
  return html`<a class="card link domain-card" href="#/d/${encodeURIComponent(d.id)}" style="--accent:${esc(d.color)}">
    <div class="row">
      <div class="icon">${esc(d.icon)}</div>
      <div style="flex:1;min-width:0"><div class="h3">${esc(d.name)}</div><div class="small faint">${plural(n, 'full mock')} · Listening, Reading, Writing, Speaking</div></div>
      ${best != null ? `<div class="score-badge band">${bandTxt(best)}</div>` : icon.chev}
    </div>
    <div class="progress mt-2"><i style="width:${n ? Math.round((done.size / n) * 100) : 0}%"></i></div>
    <div class="meta"><span><b>${done.size}/${n}</b> mocks taken</span><span><b>${list.length}</b> attempts</span>${store.streak(d.id) ? `<span>🔥 <b>${store.streak(d.id)}</b> day streak</span>` : ''}</div>
  </a>`;
}

function bandChart(points, { h = 150 } = {}) {
  if (points.length < 2) return '';
  const w = 320, pad = 22, top = 10, bottom = 18, lo = 4, hi = 9;
  const n = points.length;
  const xs = (i) => pad + (i * (w - pad * 2)) / (n - 1);
  const ys = (v) => top + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (h - top - bottom);
  const pts = points.map((p, i) => [xs(i), ys(p)]);
  const d = pts.map((p, i) => (i ? `L${p[0]},${p[1]}` : `M${p[0]},${p[1]}`)).join(' ');
  const grid = [5, 6, 7, 8, 9].map((v) => `<line class="grid-line" x1="${pad}" x2="${w - pad}" y1="${ys(v)}" y2="${ys(v)}"/><text class="axis" x="2" y="${ys(v) + 3}">${v}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="--len:900">${grid}<path class="line" d="${d}" vector-effect="non-scaling-stroke"/>
    ${pts.map((p, i) => `<circle class="dot" cx="${p[0]}" cy="${p[1]}" r="3.5" style="animation-delay:${0.3 + (i / n) * 1.2}s"><title>${points[i]}</title></circle>`).join('')}</svg>`;
}

export function mockAttemptRow(a) {
  if (a.engine === 'apc') return apcAttemptRow(a);
  const d = store.state.byId[a.domainId];
  const b = headline(a);
  const parts = ORDER.filter((k) => a.sections?.includes(k)).map((k) => `${SECTIONS[k].short} ${bandTxt(a.bands?.[k])}`).join(' · ');
  return html`<a class="list-item" href="#/mr/${a.id}">
    <div class="score-badge band">${bandTxt(b)}</div>
    <div class="grow"><div class="t">${esc(a.title)}${a.sections.length < 4 ? ` <span class="faint">· ${a.sections.map((k) => SECTIONS[k].name).join(', ')}</span>` : ''}</div>
      <div class="s">${d ? esc(d.icon) + ' ' : ''}${fmtWhen(a.finishedAt)} · ${parts}${a.synced === false && gh.hasToken() ? ' · <span style="color:var(--amber)">not synced</span>' : ''}</div></div>
    ${icon.chev}</a>`;
}

export function viewMockDomain(el, d) {
  if (d.engine === 'apc') return viewApcDomain(el, d);
  const list = store.liveAttempts(d.id).filter((a) => a.mode === 'mock');
  const byMock = {};
  list.forEach((a) => (byMock[a.testId] ||= []).push(a));
  const secAvg = (k) => { const v = list.map((a) => a.bands?.[k]).filter((x) => x != null); return v.length ? Math.round(avg(v) * 10) / 10 : null; };
  const heads = list.map(headline).filter((x) => x != null);
  const types = {};
  list.forEach((a) => a.questions.forEach((q) => {
    if (!q.tp) return;
    const key = `${q.sec === 'L' ? 'Listening' : 'Reading'} · ${q.tp}`;
    const t = (types[key] ||= { r: 0, n: 0 });
    t.n++; if (q.st === 'correct') t.r++;
  }));
  const typeRows = Object.entries(types).map(([k, v]) => ({ k, pct: (v.r / v.n) * 100, v })).sort((x, y) => x.pct - y.pct);
  const time = list.reduce((x, a) => x + (a.durationSec || 0), 0);

  el.innerHTML = html`
    ${backBtn('#/', 'Grove')}
    <div class="header"><div style="min-width:0">
      <div class="row"><span style="font-size:30px">${esc(d.icon)}</span><h1 class="title">${esc(d.name)}</h1></div>
      ${d.description ? `<div class="sub md small">${md(d.description)}</div>` : ''}
    </div></div>

    <div class="grid two stagger">
      <div class="stat"><div class="v">${heads.length ? bandTxt(Math.max(...heads)) : '–'}</div><div class="l">best band</div></div>
      <div class="stat"><div class="v">${heads.length ? bandTxt(roundOverall(avg(heads))) : '–'}</div><div class="l">average band</div></div>
      <div class="stat"><div class="v">${list.length}</div><div class="l">attempts · ${Object.keys(byMock).length}/${(d.mocks || []).length} mocks</div></div>
      <div class="stat"><div class="v">${fmtDur(time).split(' ')[0]}</div><div class="l">time practised</div></div>
    </div>
    ${H.activityCard(d.id)}

    <div class="section-head"><h2 class="h3">Mock tests</h2><span class="small faint">${plural((d.mocks || []).length, 'test')}</span></div>
    <div class="list stagger">
      ${(d.mocks || []).map((m) => {
        const at = byMock[m.id] || [];
        const best = at.map(headline).filter((x) => x != null);
        return html`<a class="list-item" href="#/m/${encodeURIComponent(d.id)}/${encodeURIComponent(m.id)}">
          <div class="mock-num">${esc(m.number ?? '')}</div>
          <div class="grow"><div class="t">${esc(m.title)}</div><div class="s">${(m.topics || []).map(esc).join(' · ') || 'Full test'}${at.length ? ` · ${plural(at.length, 'attempt')}` : ''}</div></div>
          ${best.length ? `<div class="score-badge band">${bandTxt(Math.max(...best))}</div>` : ''}${icon.chev}</a>`;
      }).join('')}
    </div>

    ${list.length ? html`<div class="section-head"><h2 class="h3">Band by section</h2><span class="small faint">average</span></div>
      <div class="card">${ORDER.map((k) => { const v = secAvg(k); return barRow(`${SECTIONS[k].icon} ${SECTIONS[k].name}`, v == null ? 0 : (v / 9) * 100, v == null ? 'not yet' : bandTxt(v)); }).join('')}</div>` : ''}

    ${heads.length >= 2 ? html`<div class="section-head"><h2 class="h3">Progress</h2><span class="small faint">band per attempt</span></div>
      <div class="card">${bandChart(list.slice().reverse().map(headline).filter((x) => x != null).slice(-20))}</div>` : ''}

    ${typeRows.length ? html`<div class="section-head"><h2 class="h3">By question type</h2><span class="small faint">weakest first</span></div>
      <div class="card">${typeRows.map((t) => barRow(t.k, t.pct, `${Math.round(t.pct)}% · ${t.v.n}`)).join('')}</div>` : ''}

    ${list.length ? html`<div class="section-head"><h2 class="h3">Attempts</h2><a class="small" href="#/d/${encodeURIComponent(d.id)}/history">See all</a></div>
      <div class="list">${list.slice(0, 8).map(mockAttemptRow).join('')}</div>` : ''}
  `;
}

// ======================================================================== Intro
export async function viewMockIntro(el, did, mid) {
  const d = store.state.byId[did];
  if (!d) return H.notFound(el);
  el.innerHTML = '<div class="center"><div class="spin"></div></div>';
  const m = await loadMock(d, mid);
  if (!m) return H.notFound(el);
  if (d.engine === 'apc') return viewApcIntro(el, d, m);
  const past = store.liveAttempts(did).filter((a) => a.testId === mid);
  const L = sectionOf(m, 'listening'), R = sectionOf(m, 'reading');
  const plan = new Set(ORDER.filter((k) => sectionOf(m, k)));
  const desc = {
    listening: `${L?.parts?.length || 4} parts · ${L?.question_count || 40} questions · heard once`,
    reading: `${R?.passages?.length || 3} passages · ${R?.question_count || 40} questions`,
    writing: 'Task 1 (150+ words) · Task 2 (250+ words)',
    speaking: 'Interview · cue card · discussion',
  };
  const mins = { listening: `${sectionOf(m, 'listening')?.time_limit_minutes || 30} min`, reading: '60 min', writing: '60 min', speaking: '11–14 min' };

  const draw = () => {
    el.innerHTML = html`
      ${backBtn(`#/d/${encodeURIComponent(did)}`, d.name)}
      <div class="header"><div><div class="eyebrow">${esc(m.exam || d.name)}</div><h1 class="display mt-1">${esc(m._meta.title)}</h1>
        <div class="small muted mt-1">${(m._meta.topics || []).map(esc).join(' · ')}</div></div></div>

      <div class="eyebrow mb-1">Sections <span class="faint" style="text-transform:none;letter-spacing:0">· tap to include or skip</span></div>
      <div class="list stagger">
        ${ORDER.filter((k) => sectionOf(m, k)).map((k) => html`<button class="list-item sec-pick ${plan.has(k) ? 'on' : ''}" data-sec="${k}">
          <div class="sec-ic">${SECTIONS[k].icon}</div>
          <div class="grow" style="text-align:left"><div class="t">${SECTIONS[k].name} <span class="faint small">· ${mins[k]}</span></div><div class="s">${desc[k]}</div></div>
          <span class="tick">${icon.check}</span></button>`).join('')}
      </div>
      <p class="tiny faint mt-1">On test day Listening, Reading and Writing run back to back (about 2 h 40 min). You can pause between sections here.</p>

      <button class="btn primary block mt-2" data-act="start" ${plan.size ? '' : 'disabled'}>${icon.play}<span>${plan.size === 4 ? 'Start full mock' : plan.size ? `Start ${[...plan].map((k) => SECTIONS[k].name).join(' + ')}` : 'Pick a section'}</span></button>

      <div class="card tight mt-2 small muted">
        <div class="kv"><span>Listening audio</span><span>Your device reads the script aloud</span></div>
        <div class="kv"><span>Marking</span><span>Listening & Reading automatic</span></div>
        <div class="kv"><span>Writing & Speaking</span><span>You band them with model answers</span></div>
      </div>
      ${m.disclaimer ? `<p class="tiny faint mt-1">${esc(m.disclaimer)}</p>` : ''}

      ${past.length ? html`<div class="section-head"><h2 class="h3">Your attempts</h2></div><div class="list">${past.map(mockAttemptRow).join('')}</div>` : ''}`;
  };
  draw();
  el.addEventListener('click', async (e) => {
    const p = e.target.closest('[data-sec]');
    if (p) { plan.has(p.dataset.sec) ? plan.delete(p.dataset.sec) : plan.add(p.dataset.sec); draw(); return; }
    if (e.target.closest('[data-act="start"]')) {
      const cur = mockSession.get();
      if (cur) {
        const ok = await confirmSheet({ title: 'Replace the mock in progress?', body: `${esc(cur.title)} is unfinished. Starting this one discards it.`, confirm: 'Discard and start', danger: true });
        if (!ok) return;
        speechSynthesis?.cancel?.();
      }
      startMock(d, m, ORDER.filter((k) => plan.has(k)));
    }
  });
}

// ======================================================================== Speech
const FEMALE = /female|woman|samantha|karen|moira|tessa|serena|kate|fiona|victoria|allison|ava|susan|zoe|hazel|libby|sonia|natasha|catherine|martha|nicky|veena|emily|olivia|amy|emma|joanna|salli|kimberly|ivy|kendra|nicole|aria|jenny|clara|molly|isla|ellie|maisie|stephanie|shelley|sandy|flo|grandma|karen|lisa|heather|niamh|emer|leah|neerja|aditi|raveena|tracy/i;
const MALE = /\bmale|\bman\b|daniel|arthur|oliver|alex\b|fred|tom\b|aaron|rishi|gordon|lee\b|george|ryan|william|thomas|james|brian|russell|matthew|joey|justin|guy|eric|liam|connor|rocco|reed|ralph|evan|nathan|eddy|grandpa|albert|jacques|ravi|prabhat|mitchell|duncan|alfie|noah|elliot|thomas|connor/i;
function voiceGender(v) { const n = v.name; if (FEMALE.test(n)) return 'female'; if (MALE.test(n)) return 'male'; return null; }
function accentLang(acc = '') {
  const a = acc.toLowerCase();
  if (/austral/.test(a)) return 'en-AU';
  if (/zealand/.test(a)) return 'en-NZ';
  if (/irish|ireland/.test(a)) return 'en-IE';
  if (/canad/.test(a)) return 'en-CA';
  if (/americ|us\b/.test(a)) return 'en-US';
  if (/south africa/.test(a)) return 'en-ZA';
  if (/india/.test(a)) return 'en-IN';
  if (/scot/.test(a)) return 'en-GB-scotland';
  return 'en-GB';
}
let voicesCache = [];
function englishVoices() {
  if (!('speechSynthesis' in window)) return [];
  const v = speechSynthesis.getVoices().filter((x) => /^en[-_]/i.test(x.lang) || x.lang === 'en');
  if (v.length) voicesCache = v;
  return voicesCache;
}
export function voicesReady() {
  return new Promise((res) => {
    if (!('speechSynthesis' in window)) return res([]);
    if (englishVoices().length) return res(voicesCache);
    const done = () => res(englishVoices());
    speechSynthesis.addEventListener?.('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
}

function pickVoice(lang, gender, avoid = new Set()) {
  const vs = englishVoices();
  if (!vs.length) return { voice: null, pitch: 1, lang };
  const L = lang.toLowerCase().replace('_', '-');
  const base = L.split('-').slice(0, 2).join('-');
  let best = null, bs = -1e9;
  for (const v of vs) {
    const vl = v.lang.toLowerCase().replace('_', '-');
    let sc = 0;
    if (vl === L) sc += 6; else if (vl.startsWith(base)) sc += 5; else if (base !== 'en-gb' && vl.startsWith('en-gb')) sc += 1;
    if (base === 'en-gb-scotland' && /fiona|scot/i.test(v.name)) sc += 6;
    const g = voiceGender(v);
    if (gender && g) sc += g === gender ? 4 : -4;
    if (avoid.has(v.name)) sc -= 7;
    if (/premium|enhanced|natural|neural|online/i.test(v.name)) sc += 1.5;
    if (/novelty|whisper|bells|bubbles|cellos|zarvox|trinoids|organ|bahh|boing|deranged|hysterical|jester|superstar|wobble|albert|bad news|good news|junior|kathy|ralph/i.test(v.name)) sc -= 20;
    if (sc > bs) { bs = sc; best = v; }
  }
  const g = voiceGender(best);
  const pitch = gender && g !== gender ? (gender === 'female' ? 1.25 : 0.8) : 1;
  return { voice: best, pitch, lang: best.lang };
}

function chunkText(t) {
  const sentences = String(t).match(/[^.!?…]+[.!?…]+["'’”)\]]*\s*|[^.!?…]+$/g) || [t];
  const out = [];
  sentences.forEach((s) => {
    const last = out[out.length - 1];
    if (last && (last + s).length < 180) out[out.length - 1] = last + s; else out.push(s);
  });
  return out.map((x) => x.trim()).filter(Boolean);
}

const keepAlive = new Set();
function sayOnce(text, cfg, rate = 1) {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    if (cfg.voice) u.voice = cfg.voice;
    u.lang = cfg.lang || 'en-GB';
    u.pitch = cfg.pitch || 1;
    u.rate = (cfg.rate || 1) * rate;
    keepAlive.add(u);
    let done = false;
    const fin = () => { if (done) return; done = true; keepAlive.delete(u); clearTimeout(wd); resolve(); };
    u.onend = fin; u.onerror = fin;
    const wd = setTimeout(fin, (text.length / 9) * 1000 / (u.rate || 1) + 4000);
    speechSynthesis.speak(u);
  });
}
export function unlockSpeech() {
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch {}
}

class ScriptPlayer {
  constructor(L, s, hooks) {
    this.s = s; this.hooks = hooks; this.gen = 0; this.playing = false;
    this.segs = [];
    L.parts.forEach((p, pi) => p.script.forEach((seg) => this.segs.push({ seg, part: pi })));
    this.cast = {};
    L.parts.forEach((p, pi) => {
      const used = new Set();
      (p.speakers || []).forEach((sp) => {
        const c = pickVoice(accentLang(sp.accent), sp.gender, used);
        if (c.voice) used.add(c.voice.name);
        this.cast[`${pi}:${sp.id}`] = c;
      });
    });
    this.narrator = pickVoice('en-GB', null);
    this.narrator.rate = 0.95;
  }
  get index() { return this.s.sec.listening.seg || 0; }
  stop() { this.gen++; this.playing = false; try { speechSynthesis.cancel(); } catch {} this.hooks.onState?.(); }
  async play() {
    const gen = ++this.gen;
    this.playing = true; this.hooks.onState?.();
    try { speechSynthesis.cancel(); } catch {}
    while (this.index < this.segs.length) {
      if (gen !== this.gen) return;
      const i = this.index;
      const { seg, part } = this.segs[i];
      this.hooks.onSegment?.(i, seg, part);
      if (seg.kind === 'pause') {
        const total = Math.max(1, +seg.pause_seconds || 5);
        const t0 = Date.now();
        await new Promise((res) => {
          const iv = setInterval(() => {
            if (gen !== this.gen) { clearInterval(iv); return res(); }
            const left = total - (Date.now() - t0) / 1000;
            this.hooks.onPause?.(left, total, seg);
            if (left <= 0) { clearInterval(iv); res(); }
          }, 250);
        });
      } else {
        const cfg = seg.kind === 'narrator' || !seg.speaker || seg.speaker === 'NARRATOR' ? this.narrator : this.cast[`${part}:${seg.speaker}`] || this.narrator;
        for (const ch of chunkText(seg.text)) {
          if (gen !== this.gen) return;
          await sayOnce(ch, cfg, this.s.audio.rate || 1);
        }
      }
      if (gen !== this.gen) return;
      this.s.sec.listening.seg = i + 1;
      this.hooks.onProgress?.();
    }
    this.playing = false;
    if (gen === this.gen) this.hooks.onDone?.();
  }
}

// ======================================================================== Question groups
function optLabel(g, q, key) {
  if (!key) return '';
  const o = (q.options || g.options || []).find((x) => norm(x.key) === norm(key));
  return o && o.text !== o.key ? `${esc(o.key)} · ${esc(o.text)}` : esc(key);
}
function needsBox(g) {
  if (!g.options?.length || isSetGroup(g)) return false;
  return !g.options.every((o) => o.text === o.key || /^Paragraph [A-Z]+$/i.test(o.text));
}
function keysOf(g) { return (g.options || []).map((o) => o.key); }

function slotIn(q, g, s) {
  if (!q) return '<span class="gap-x">?</span>';
  const v = s.ans[q.question_id] ?? '';
  const n = q.question_number;
  if (q.answer?.type === 'text') return `<input class="gap" data-q="${esc(q.question_id)}" value="${esc(v)}" placeholder="${n}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" aria-label="Question ${n}">`;
  return `<select class="gap sel" data-q="${esc(q.question_id)}" aria-label="Question ${n}"><option value="">${n}</option>${keysOf(g).map((k) => `<option ${norm(v) === norm(k) ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>`;
}
function slotRv(q, res) {
  if (!q) return '?';
  const r = res[q.question_id] || {};
  return `<span class="gap-r ${r.st || 'skipped'}"><b>${q.question_number}</b>${esc(r.user || '—')}</span>`;
}

function templateHTML(tpl, g, slot) {
  const fill = (s) => esc(s).replace(/\[\[(\d+)\]\]/g, (_, n) => slot(+n));
  const flow = g.type === 'flowchart_completion';
  return `<div class="tpl ${flow ? 'flow' : ''}">${tpl.split('\n').map((line) => {
    if (line.startsWith('# ')) return `<div class="tp-h">${fill(line.slice(2))}</div>`;
    if (line.startsWith('- ')) {
      const t = line.slice(2).trim();
      if (/^[↓→⬇]$/.test(t)) return `<div class="tp-arrow">↓</div>`;
      return `<div class="${flow ? 'tp-box' : 'tp-li'}">${fill(t)}</div>`;
    }
    if (!line.trim()) return '<div class="tp-sp"></div>';
    return `<div class="${flow ? 'tp-box' : 'tp-p'}">${fill(line)}</div>`;
  }).join('')}</div>`;
}
function tableHTML(t, slot) {
  const fill = (s) => esc(s ?? '').replace(/\[\[(\d+)\]\]/g, (_, n) => slot(+n));
  return `<div class="v-table-wrap"><table class="v-table qt"><thead><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${fill(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function promptWithGap(prompt, gapHtml) {
  const p = esc(prompt);
  if (/_{3,}/.test(p)) return p.replace(/_{3,}/, gapHtml);
  return `${p} ${gapHtml}`;
}

function groupHead(g) {
  const [a, b] = g.question_range || [g.questions[0].question_number, g.questions[g.questions.length - 1].question_number];
  const tplHead = (g.template || '').startsWith('# ');
  return html`<div class="grp-head"><span class="qr">Questions ${a}${b !== a ? `–${b}` : ''}</span></div>
    <div class="grp-ins">${esc(g.instructions || '').split('\n').map((l) => `<div>${l.replace(/\b(ONE|TWO|THREE|NO MORE THAN [A-Z ]+?|ONLY|AND\/OR A NUMBER)\b/g, '<b>$1</b>')}</div>`).join('')}</div>
    ${g.title && !tplHead ? `<div class="grp-title">${esc(g.title)}</div>` : ''}
    ${g.visual ? visualHTML(g.visual) : ''}`;
}
function boxHTML(g) {
  return needsBox(g) ? `<div class="opt-box">${g.options.map((o) => `<div><b>${esc(o.key)}</b><span>${esc(o.text)}</span></div>`).join('')}</div>` : '';
}

/** Interactive group. */
function groupIn(g, s) {
  const byNum = Object.fromEntries(g.questions.map((q) => [q.question_number, q]));
  const slot = (n) => slotIn(byNum[n], g, s);
  let body = '';
  const inTpl = new Set();
  const scan = (txt) => String(txt || '').replace(/\[\[(\d+)\]\]/g, (_, n) => inTpl.add(+n));
  if (g.template) { scan(g.template); body += templateHTML(g.template, g, slot); }
  if (g.table) { g.table.rows.forEach((r) => r.forEach(scan)); body += tableHTML(g.table, slot); }
  if (isSetGroup(g)) {
    const chosen = s.sets[g.group_id] || [];
    const limit = g.questions.length;
    body += `<div class="tiny faint mb-1">Choose ${limit} · ${chosen.length}/${limit} chosen</div><div class="options">${g.options.map((o) => `<button class="option ${chosen.includes(o.key) ? 'on' : ''}" data-set="${esc(g.group_id)}" data-v="${esc(o.key)}" data-limit="${limit}"><span class="key sq">${esc(o.key)}</span><span>${esc(o.text)}</span></button>`).join('')}</div>`;
  } else {
    const rest = g.questions.filter((q) => !inTpl.has(q.question_number));
    body += rest.map((q) => {
      const v = s.ans[q.question_id] ?? '';
      const n = `<span class="qn">${q.question_number}</span>`;
      if (q.options?.length) {
        return `<div class="qi">${n}<div class="grow"><div class="qp">${esc(q.prompt)}</div><div class="options mt-1">${q.options.map((o) => `<button class="option ${norm(v) === norm(o.key) ? 'on' : ''}" data-q="${esc(q.question_id)}" data-v="${esc(o.key)}"><span class="key">${esc(o.key)}</span><span>${esc(o.text)}</span></button>`).join('')}</div></div></div>`;
      }
      const keys = TFNG[g.type] || (q.answer?.type === 'option' ? keysOf(g) : null);
      if (keys?.length) {
        const chips = keys.length <= 12
          ? `<div class="kchips">${keys.map((k) => `<button class="kc ${norm(v) === norm(k) ? 'on' : ''}" data-q="${esc(q.question_id)}" data-v="${esc(k)}">${esc(k)}</button>`).join('')}</div>`
          : slotIn(q, g, s);
        return `<div class="qi">${n}<div class="grow"><div class="qp">${esc(q.prompt)}</div>${chips}</div></div>`;
      }
      return `<div class="qi">${n}<div class="grow qp">${promptWithGap(q.prompt, slotIn(q, g, s))}</div></div>`;
    }).join('');
  }
  return `<section class="grp" id="g-${esc(g.group_id)}">${groupHead(g)}${boxHTML(g)}${body}</section>`;
}

/** Review of a group. res: { [question_id]: { user, st } } */
function groupRv(g, res, { onlyWrong = false } = {}) {
  const items = g.questions.filter((q) => !onlyWrong || res[q.question_id]?.st !== 'correct');
  if (!items.length) return '';
  const byNum = Object.fromEntries(g.questions.map((q) => [q.question_number, q]));
  const slot = (n) => slotRv(byNum[n], res);
  let top = '';
  if (g.template) top += templateHTML(g.template, g, slot);
  if (g.table) top += tableHTML(g.table, slot);
  const setNote = isSetGroup(g) ? `<div class="rv-set small">Your letters: <b>${esc(res[g.questions[0].question_id]?.user || '—')}</b> · Answer: <b>${esc(g.questions[0].answer.accepted.join(', '))}</b></div>
    ${g.options.filter((o) => o.explanation).map((o) => `<div class="small muted mt-1"><b>${esc(o.key)}</b> ${esc(o.text)}: ${esc(o.explanation)}</div>`).join('')}` : '';
  return `<section class="grp rv">${groupHead(g)}${boxHTML(g)}${top}${setNote}${items.map((q) => reviewItem(q, g, res[q.question_id] || {})).join('')}</section>`;
}

function reviewItem(q, g, r) {
  const st = r.st || 'skipped';
  const acc = q.answer?.accepted || [q.correct_option];
  const set = q.answer?.type === 'option_set';
  const ansTxt = q.answer?.type === 'text' ? acc.map(esc).join(' / ') : set ? esc(acc.join(', ')) : optLabel(g, q, acc[0]);
  const userTxt = !r.user ? '<span class="faint">no answer</span>' : q.answer?.type === 'text' || set ? esc(r.user) : optLabel(g, q, r.user);
  const chosenOpt = q.options?.find((o) => norm(o.key) === norm(r.user));
  const ev = q.evidence?.quote ? `<blockquote class="ev">“${esc(q.evidence.quote)}”${q.evidence.location ? ` <span class="faint">(${esc(q.evidence.location)})</span>` : ''}</blockquote>` : '';
  const more = [
    q.expert_explanation && `<p>${esc(q.expert_explanation)}</p>`,
    ev,
    chosenOpt && !chosenOpt.is_correct && chosenOpt.explanation && `<p><b>Why ${esc(chosenOpt.key)} is wrong:</b> ${esc(chosenOpt.explanation)}</p>`,
    q.trap && `<p><b>Trap:</b> ${esc(q.trap)}</p>`,
    q.key_learning_point && `<p><b>Take away:</b> ${esc(q.key_learning_point)}</p>`,
  ].filter(Boolean).join('');
  return `<div class="rv-item ${st}">
    <div class="row" style="align-items:flex-start;gap:10px"><span class="qn ${st}">${q.question_number}</span><div class="grow">
      <div class="qp">${esc(set ? q.prompt.replace(/\s*\((first|second|third) answer\)$/, '') : q.prompt)}</div>
      ${set ? '' : `<div class="rv-ans small"><span>You: <b class="${st}">${userTxt}</b></span>${st !== 'correct' ? `<span>Answer: <b class="correct">${ansTxt}</b></span>` : ''}</div>`}
      ${q.short_explanation ? `<div class="small muted mt-1">${esc(q.short_explanation)}</div>` : ''}
      ${more ? `<details class="rv-more"><summary>Explanation and evidence</summary><div class="small">${more}</div></details>` : ''}
    </div></div></div>`;
}

function passageHTML(p) {
  return html`<article class="passage">
    ${p.intro ? `<p class="small faint"><i>${esc(p.intro)}</i></p>` : ''}
    <h2 class="title mt-1">${esc(p.title)}</h2>
    ${p.subtitle ? `<p class="muted"><i>${esc(p.subtitle)}</i></p>` : ''}
    ${(p.paragraphs || []).map((x) => `<p class="para">${x.label ? `<span class="plabel">${esc(x.label)}</span>` : ''}${esc(x.text)}</p>`).join('')}
    ${p.glossary?.length ? `<div class="gloss"><div class="eyebrow">Glossary</div>${p.glossary.map((x) => `<div class="small"><b>${esc(x.term)}</b>: ${esc(x.definition)}</div>`).join('')}</div>` : ''}
  </article>`;
}

function scriptHTML(part) {
  const names = Object.fromEntries((part.speakers || []).map((s) => [s.id, s.name || s.role]));
  return `<div class="script">${part.script.map((seg) => seg.kind === 'pause'
    ? `<div class="sc-pause">${esc(seg.text || `[pause ${seg.pause_seconds}s]`)}</div>`
    : `<div class="sc-line" data-seg="${esc(seg.seg_id)}"><b>${esc(seg.kind === 'narrator' ? 'Narrator' : names[seg.speaker] || seg.speaker)}</b> ${esc(seg.text)}</div>`).join('')}</div>`;
}

// ======================================================================== Run
export async function viewMockRun(el) {
  let s = mockSession.get();
  if (!s) { H.go('/'); return; }
  const d = store.state.byId[s.domainId];
  if (!d) { mockSession.clear(); H.go('/'); return; }
  el.innerHTML = '<div class="center"><div class="spin"></div></div>';
  const m = await loadMock(d, s.mockId);
  if (!m) { mockSession.clear(); H.go('/'); return; }
  const save = () => mockSession.set(s);
  if (s.paused) {
    // Resume: give back the time that was left when paused.
    const cur = s.sec[s.plan[s.idx]];
    ['endsAt', 'reviewEndsAt'].forEach((k) => { if (cur && cur[`${k}Left`] != null) { cur[k] = Date.now() + cur[`${k}Left`]; delete cur[`${k}Left`]; } });
    delete s.paused; save();
  }
  let wake = null;
  const lockWake = async () => { try { wake = await navigator.wakeLock?.request('screen'); } catch {} };
  lockWake();
  const onVisWake = () => { if (!document.hidden) lockWake(); };
  document.addEventListener('visibilitychange', onVisWake);
  H.onCleanup(() => { document.removeEventListener('visibilitychange', onVisWake); try { wake?.release(); } catch {} });
  if (s.engine === 'apc') return runApc(el, d, m, s);

  const secName = () => s.plan[s.idx];
  const secData = () => sectionOf(m, secName());
  let local = []; // per-section cleanups
  const clearLocal = () => { local.forEach((f) => { try { f(); } catch {} }); local = []; };
  H.onCleanup(clearLocal);

  function topBar(label, right = '') {
    return html`<div class="runner-top">
      <div class="row">
        <button class="icon-btn" data-act="exit" aria-label="Pause or exit">${icon.x}</button>
        <div class="spacer"></div>
        <div class="timer" id="timer">${icon.clock}<span id="clock">--:--</span></div>
        <div class="spacer"></div>
        ${right}
      </div>
      <div class="row between mt-1"><div class="qcount" id="qcount">${label}</div><div class="tiny faint">${esc(m._meta.title)} · ${s.idx + 1}/${s.plan.length}</div></div>
      <div class="progress mt-1"><i id="prog" style="width:0"></i></div>
    </div>`;
  }

  function countdown(key, onZero) {
    const tick = () => {
      const c = $('#clock', el), t = $('#timer', el);
      const cur = s.sec[secName()];
      if (!c || !cur?.[key]) return;
      const left = (cur[key] - Date.now()) / 1000;
      c.textContent = fmtClock(left);
      t.classList.remove('free');
      t.classList.toggle('warn', left <= 300 && left > 60);
      t.classList.toggle('crit', left <= 60);
      if (left <= 0) { clearInterval(iv); onZero(); }
    };
    const iv = setInterval(tick, 500);
    local.push(() => clearInterval(iv));
    tick();
  }

  function bindAnswers(root, onChange) {
    const changed = () => { save(); onChange?.(); };
    root.addEventListener('input', (e) => {
      const i = e.target.closest('input.gap[data-q]');
      if (i) { s.ans[i.dataset.q] = i.value; i.classList.toggle('filled', !!i.value.trim()); changed(); }
    });
    root.addEventListener('change', (e) => {
      const i = e.target.closest('select.gap[data-q]');
      if (i) { s.ans[i.dataset.q] = i.value; i.classList.toggle('filled', !!i.value); changed(); }
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const i = e.target.closest('input.gap');
      if (!i) return;
      e.preventDefault();
      const all = $$('input.gap, select.gap', root);
      const nx = all[all.indexOf(i) + 1];
      nx ? nx.focus() : i.blur();
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-q][data-v]');
      if (b) {
        const same = norm(s.ans[b.dataset.q]) === norm(b.dataset.v);
        s.ans[b.dataset.q] = same ? '' : b.dataset.v;
        $$(`[data-q="${CSS.escape(b.dataset.q)}"][data-v]`, root).forEach((x) => x.classList.toggle('on', !same && x === b));
        changed(); return;
      }
      const st = e.target.closest('[data-set]');
      if (st) {
        const gid = st.dataset.set, lim = +st.dataset.limit;
        const cur = s.sets[gid] || [];
        const i = cur.indexOf(st.dataset.v);
        if (i >= 0) cur.splice(i, 1);
        else { if (cur.length >= lim) cur.shift(); cur.push(st.dataset.v); }
        s.sets[gid] = cur;
        $$(`[data-set="${CSS.escape(gid)}"]`, root).forEach((x) => x.classList.toggle('on', cur.includes(x.dataset.v)));
        const note = st.closest('.grp')?.querySelector('.tiny.faint');
        if (note) note.textContent = `Choose ${lim} · ${cur.length}/${lim} chosen`;
        changed();
      }
    });
    $$('input.gap', root).forEach((i) => i.classList.toggle('filled', !!i.value.trim()));
    $$('select.gap', root).forEach((i) => i.classList.toggle('filled', !!i.value));
  }

  function answeredIn(groups) {
    let n = 0, tot = 0;
    groups.forEach(({ g }) => {
      tot += g.questions.length;
      if (isSetGroup(g)) n += Math.min(g.questions.length, (s.sets[g.group_id] || []).length);
      else g.questions.forEach((q) => { if (String(s.ans[q.question_id] ?? '').trim()) n++; });
    });
    return { n, tot };
  }

  async function exitSheet() {
    const name = SECTIONS[secName()]?.name;
    const sh = sheet(html`
      <h3 class="title" style="font-size:22px">Pause the mock?</h3>
      <p class="muted small mt-1">Pausing stops the clock and keeps every answer on this device. The real test has no pauses, so use it sparingly.</p>
      <button class="btn primary block mt-2" data-x="pause">Pause and leave</button>
      ${s.stage === 'active' ? `<button class="btn ghost block mt-1" data-x="finish">Finish ${esc(name)} now</button>` : ''}
      <button class="btn ghost block mt-1" data-x="end">End the mock and see results</button>
      <button class="btn danger block mt-1" data-x="discard">Discard this attempt</button>
      <button class="btn ghost block mt-1" data-x="stay">Keep going</button>`);
    sh.el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      const x = b.dataset.x;
      sh.close();
      if (x === 'pause') {
        const cur = s.sec[secName()];
        if (cur) ['endsAt', 'reviewEndsAt'].forEach((k) => { if (cur[k]) cur[`${k}Left`] = Math.max(0, cur[k] - Date.now()); });
        s.paused = true; save();
        try { speechSynthesis.cancel(); } catch {}
        H.go(`/m/${encodeURIComponent(s.domainId)}/${encodeURIComponent(s.mockId)}`);
      }
      if (x === 'finish') finishSection();
      if (x === 'end') {
        const ok = await confirmSheet({ title: 'End the mock now?', body: 'Sections you have not started are left out of the result. Unanswered questions score zero.', confirm: 'End and mark' });
        if (ok) { if (s.stage === 'active') recordTime(); finalize(true); }
      }
      if (x === 'discard') {
        const ok = await confirmSheet({ title: 'Discard this attempt?', body: 'All answers in this mock are deleted.', confirm: 'Discard', danger: true });
        if (ok) { try { speechSynthesis.cancel(); } catch {} mockSession.clear(); H.go(`/d/${encodeURIComponent(s.domainId)}`); }
      }
    });
  }

  function recordTime() {
    const cur = s.sec[secName()];
    if (cur?.startedAt) s.secTime[secName()] = (s.secTime[secName()] || 0) + (Date.now() - cur.startedAt) / 1000;
  }

  function finishSection() {
    clearLocal();
    try { speechSynthesis.cancel(); } catch {}
    recordTime();
    s.idx++;
    s.stage = 'ready';
    save();
    if (s.idx >= s.plan.length) return finalize(false);
    draw();
  }

  async function confirmFinish(missing) {
    return confirmSheet({
      title: `Finish ${SECTIONS[secName()].name}?`,
      body: missing ? `${plural(missing, 'question')} still unanswered. You can't come back to this section.` : "You can't come back to this section.",
      confirm: 'Finish section',
    });
  }

  function finalize(early) {
    clearLocal();
    try { speechSynthesis.cancel(); } catch {}
    const done = early ? s.plan.slice(0, s.idx + (s.stage === 'active' ? 1 : 0)) : s.plan;
    if (!done.length) { mockSession.clear(); H.go(`/d/${encodeURIComponent(s.domainId)}`); return; }
    const a = buildAttempt(m, s, done);
    store.saveAttempt(a);
    mockSession.clear();
    H.go(`/mr/${a.id}`);
  }

  // ---------------------------------------------------------------- Ready screen
  function drawReady() {
    document.body.classList.remove('mock-wide');
    const k = secName();
    const sec = secData();
    const L = k === 'listening';
    const hasSpeech = 'speechSynthesis' in window;
    el.innerHTML = html`
      ${topBar(`${SECTIONS[k].icon} ${SECTIONS[k].name}`)}
      <div class="card mt-2 ready">
        <div class="eyebrow">Section ${s.idx + 1} of ${s.plan.length}</div>
        <h1 class="display mt-1">${SECTIONS[k].icon} ${SECTIONS[k].name}</h1>
        <div class="small muted mt-1">${k === 'speaking' ? '11–14 minutes' : `${sec.time_limit_minutes} minutes`}${L ? ' · the recording plays once' : ''}</div>
        <div class="md small mt-2">${md(sec.instructions || '')}</div>
      </div>
      ${L ? html`<div class="card mt-2">
        <div class="h3">Audio</div>
        <p class="small muted mt-1">${hasSpeech ? 'Your device reads the script aloud with a separate voice for each speaker, including the real pauses to read and check. Use headphones for the full effect.' : 'This browser has no speech voices, so Listening runs as a timed transcript.'}</p>
        <div class="chips mt-1" data-g="mode">
          <button class="chip ${s.audio.mode === 'voice' ? 'on' : ''}" data-v="voice" ${hasSpeech ? '' : 'disabled'}>Play aloud</button>
          <button class="chip ${s.audio.mode === 'transcript' || !hasSpeech ? 'on' : ''}" data-v="transcript">Read transcript instead</button>
        </div>
        <div class="eyebrow mt-2 mb-1">Speed</div>
        <div class="chips" data-g="rate">${[0.9, 1, 1.1].map((r) => `<button class="chip ${s.audio.rate === r ? 'on' : ''}" data-v="${r}">${r === 1 ? 'Normal' : r < 1 ? 'Slower' : 'Faster'}</button>`).join('')}</div>
        ${hasSpeech ? `<button class="btn ghost sm mt-2" data-act="testvoice">🔊 Test the voices</button><div class="tiny faint mt-1" id="vinfo"></div>
        <p class="tiny faint mt-1">iPhone tip: better voices are free in Settings → Accessibility → Spoken Content → Voices → English (download an Enhanced UK and Australian voice).</p>` : ''}
      </div>` : ''}
      ${k === 'speaking' ? html`<div class="card mt-2">
        <div class="h3">Record yourself</div>
        <p class="small muted mt-1">The examiner's questions are read aloud. Answer out loud as if in the room. Recording lets you listen back afterwards (kept on this screen only, never uploaded).</p>
        <div class="chips mt-1" data-g="rec"><button class="chip ${s.record ? 'on' : ''}" data-v="1" ${navigator.mediaDevices && window.MediaRecorder ? '' : 'disabled'}>Record</button><button class="chip ${!s.record ? 'on' : ''}" data-v="0">Don't record</button></div>
      </div>` : ''}
      <button class="btn primary block mt-2" data-act="begin">${icon.play}<span>Start ${SECTIONS[k].name}</span></button>`;
    $('#clock', el).textContent = k === 'speaking' ? '11–14 min' : `${sec.time_limit_minutes}:00`;
    $('#timer', el).classList.add('free');
    $('#prog', el).style.width = `${(s.idx / s.plan.length) * 100}%`;
    if (L && hasSpeech) voicesReady().then((v) => { const i = $('#vinfo', el); if (i) i.textContent = v.length ? `${plural(v.length, 'English voice')} found on this device.` : 'No English voices found yet.'; });
  }

  // ---------------------------------------------------------------- Listening
  function drawListening() {
    const sec = secData();
    const st = (s.sec.listening ||= { startedAt: Date.now(), seg: 0, phase: s.audio.mode === 'transcript' ? 'transcript' : 'audio' });
    if (st.phase === 'transcript' && !st.endsAt) st.endsAt = Date.now() + sec.time_limit_minutes * 60000;
    save();
    const groups = groupsOf(sec);
    let tab = st.tab ?? 0;
    el.innerHTML = html`
      ${topBar('🎧 Listening', `<button class="btn sm ghost" data-act="finish">Finish</button>`)}
      ${st.phase !== 'transcript' ? html`<div class="card player mt-2" id="player">
        <div class="row between"><div><div class="eyebrow" id="pl-part">Part 1</div><div class="small muted mt-1" id="pl-now">Ready</div></div>
        <button class="btn primary sm" id="pl-btn">${icon.play}<span>Play</span></button></div>
        <div class="progress mt-1"><i id="pl-prog" style="width:0"></i></div>
      </div>` : '<div class="card tight mt-2 small muted">Transcript mode: read each part\'s script, then answer. This trains the questions, not your ear.</div>'}
      <div class="seg-tabs mt-2" id="tabs">${sec.parts.map((p, i) => `<button class="${i === tab ? 'on' : ''}" data-tab="${i}">Part ${p.part_number}<small id="tc-${i}"></small></button>`).join('')}</div>
      <div id="qs" class="mt-1"></div>`;
    const qs = $('#qs', el);
    const drawTab = () => {
      const p = sec.parts[tab];
      qs.innerHTML = html`<p class="small muted">${esc(p.context || '')}</p>
        ${st.phase === 'transcript' ? `<details class="case-box" open><summary>Transcript · Part ${p.part_number}${icon.chev}</summary><div class="case-body">${scriptHTML(p)}</div></details>` : ''}
        ${p.question_groups.map((g) => groupIn(g, s)).join('')}`;
      $$('#tabs button', el).forEach((b) => b.classList.toggle('on', +b.dataset.tab === tab));
      bindAnswered();
    };
    const bindAnswered = () => {
      sec.parts.forEach((p, i) => { const c = answeredIn(p.question_groups.map((g) => ({ g }))); const e = $(`#tc-${i}`, el); if (e) e.textContent = `${c.n}/${c.tot}`; });
      const all = answeredIn(groups);
      $('#prog', el).style.width = `${(all.n / all.tot) * 100}%`;
    };
    bindAnswers(qs, bindAnswered);
    drawTab();
    $('#tabs', el).addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = +b.dataset.tab; st.tab = tab; save(); drawTab(); } });

    const startReview = () => {
      st.phase = 'review';
      st.reviewEndsAt = st.reviewEndsAt || Date.now() + (sec.review_time_minutes || 2) * 60000;
      save();
      const pl = $('#player', el);
      if (pl) pl.innerHTML = `<div class="eyebrow" style="color:var(--amber)">Recording finished</div><div class="small muted mt-1">You have ${sec.review_time_minutes || 2} minutes to check your answers.</div>`;
      countdown('reviewEndsAt', finishSection);
    };

    if (st.phase === 'transcript') { countdown('endsAt', finishSection); return; }
    if (st.phase === 'review') { startReview(); return; }

    // Audio phase
    const player = new ScriptPlayer(sec, s, {});
    const total = player.segs.length;
    const btn = $('#pl-btn', el);
    const setBtn = () => { btn.innerHTML = player.playing ? `<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg><span>Pause</span>` : `${icon.play}<span>${player.index ? 'Resume' : 'Play'}</span>`; };
    const t0 = Date.now() - (st.elapsed || 0) * 1000;
    const clockIv = setInterval(() => { const c = $('#clock', el); if (c && player.playing) { st.elapsed = (Date.now() - t0) / 1000; c.textContent = fmtClock(st.elapsed); } }, 500);
    local.push(() => clearInterval(clockIv));
    $('#timer', el).classList.add('free');
    $('#clock', el).textContent = fmtClock(st.elapsed || 0);
    let lastPart = -1;
    player.hooks = {
      onState: setBtn,
      onSegment: (i, seg, part) => {
        $('#pl-prog', el).style.width = `${(i / total) * 100}%`;
        $('#pl-part', el).textContent = `Part ${sec.parts[part].part_number} of ${sec.parts.length}`;
        $('#pl-now', el).textContent = seg.kind === 'pause' ? seg.text || 'Pause' : seg.kind === 'narrator' ? 'Narrator' : 'Recording playing…';
        if (part !== lastPart) { lastPart = part; if (tab !== part) { tab = part; st.tab = part; drawTab(); } }
      },
      onPause: (left, tot, seg) => { $('#pl-now', el).textContent = `${seg.text || 'Pause'} · ${Math.ceil(left)}s`; },
      onProgress: save,
      onDone: () => { $('#pl-prog', el).style.width = '100%'; startReview(); },
    };
    setBtn();
    btn.addEventListener('click', () => {
      if (player.playing) { player.stop(); save(); setBtn(); }
      else { unlockSpeech(); voicesReady().then(() => { player.cast = new ScriptPlayer(sec, s, {}).cast; player.narrator = pickVoice('en-GB', null); player.narrator.rate = 0.95; player.play(); }); }
    });
    local.push(() => { player.stop(); save(); });
  }

  // ---------------------------------------------------------------- Reading
  function drawReading() {
    const sec = secData();
    const st = (s.sec.reading ||= { startedAt: Date.now(), endsAt: Date.now() + sec.time_limit_minutes * 60000, tab: 0, view: 'text' });
    save();
    document.body.classList.add('mock-wide');
    local.push(() => document.body.classList.remove('mock-wide'));
    const groups = groupsOf(sec);
    el.innerHTML = html`
      ${topBar('📖 Reading', `<button class="btn sm ghost" data-act="finish">Finish</button>`)}
      <div class="seg-tabs mt-2" id="tabs">${sec.passages.map((p, i) => `<button data-tab="${i}">Passage ${p.passage_number}<small id="tc-${i}"></small></button>`).join('')}</div>
      <div class="seg-tabs mini mt-1 rd-toggle" id="view"><button data-view="text">Text</button><button data-view="qs">Questions</button></div>
      <div class="rd-split mt-1" id="split"><div class="rd-text" id="text"></div><div class="rd-qs" id="qs"></div></div>`;
    const qs = $('#qs', el), text = $('#text', el), split = $('#split', el);
    const counts = () => {
      sec.passages.forEach((p, i) => { const c = answeredIn(p.question_groups.map((g) => ({ g }))); const e = $(`#tc-${i}`, el); if (e) e.textContent = `${c.n}/${c.tot}`; });
      const all = answeredIn(groups);
      $('#prog', el).style.width = `${(all.n / all.tot) * 100}%`;
    };
    const drawTab = () => {
      const p = sec.passages[st.tab];
      text.innerHTML = passageHTML(p);
      qs.innerHTML = p.question_groups.map((g) => groupIn(g, s)).join('');
      $$('#tabs button', el).forEach((b) => b.classList.toggle('on', +b.dataset.tab === st.tab));
      $$('#view button', el).forEach((b) => b.classList.toggle('on', b.dataset.view === st.view));
      split.dataset.view = st.view;
      text.scrollTop = 0; qs.scrollTop = 0;
      counts();
    };
    bindAnswers(qs, counts);
    drawTab();
    $('#tabs', el).addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = +b.dataset.tab; save(); drawTab(); window.scrollTo({ top: 0 }); } });
    $('#view', el).addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]'); if (!b) return;
      st.view = b.dataset.view; save();
      split.dataset.view = st.view;
      $$('#view button', el).forEach((x) => x.classList.toggle('on', x === b));
      window.scrollTo({ top: 0 });
    });
    countdown('endsAt', finishSection);
  }

  // ---------------------------------------------------------------- Writing
  function drawWriting() {
    const sec = secData();
    const st = (s.sec.writing ||= { startedAt: Date.now(), endsAt: Date.now() + sec.time_limit_minutes * 60000, tab: 0 });
    save();
    el.innerHTML = html`
      ${topBar('✍️ Writing', `<button class="btn sm ghost" data-act="finish">Finish</button>`)}
      <div class="seg-tabs mt-2" id="tabs">${sec.tasks.map((t, i) => `<button data-tab="${i}">Task ${t.task_number}<small id="wc-${i}"></small></button>`).join('')}</div>
      <div id="task" class="mt-1"></div>`;
    const box = $('#task', el);
    const counts = () => {
      sec.tasks.forEach((t, i) => { const n = wordCount(s.essays[t.task_number]); const e = $(`#wc-${i}`, el); if (e) { e.textContent = `${n}w`; e.classList.toggle('ok', n >= t.min_words); } });
      const done = sec.tasks.filter((t) => wordCount(s.essays[t.task_number]) >= t.min_words).length;
      $('#prog', el).style.width = `${(done / sec.tasks.length) * 100}%`;
    };
    const drawTab = () => {
      const t = sec.tasks[st.tab];
      box.innerHTML = html`<div class="card">
          <div class="row between"><div class="eyebrow">Task ${t.task_number} · about ${t.recommended_minutes} min</div><div class="tiny faint">at least ${t.min_words} words</div></div>
          <div class="md mt-1">${md(t.prompt)}</div>
          ${t.visual ? visualHTML(t.visual) : ''}
        </div>
        <textarea class="essay mt-2" id="essay" placeholder="Write your answer here…" autocapitalize="sentences" spellcheck="false">${esc(s.essays[t.task_number] || '')}</textarea>
        <div class="row between mt-1"><div class="small" id="wcount"></div><div class="tiny faint">Spellcheck is off, as on test day</div></div>`;
      $$('#tabs button', el).forEach((b) => b.classList.toggle('on', +b.dataset.tab === st.tab));
      const ta = $('#essay', box);
      const upd = () => {
        const n = wordCount(ta.value);
        $('#wcount', box).innerHTML = `<b class="${n >= t.min_words ? 'correct' : ''}">${n}</b> words${n < t.min_words ? ` <span class="faint">· ${t.min_words - n} to go</span>` : ' ✓'}`;
        ta.style.height = 'auto'; ta.style.height = Math.max(260, ta.scrollHeight + 4) + 'px';
      };
      let tmr;
      ta.addEventListener('input', () => { s.essays[t.task_number] = ta.value; upd(); counts(); clearTimeout(tmr); tmr = setTimeout(save, 400); });
      upd(); counts();
    };
    drawTab();
    $('#tabs', el).addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { save(); st.tab = +b.dataset.tab; drawTab(); } });
    countdown('endsAt', finishSection);
  }

  // ---------------------------------------------------------------- Speaking
  let recorder = null, chunks = [];
  function speakingSteps(sec) {
    const steps = [];
    sec.parts.forEach((p) => {
      if (p.part_number === 1) {
        if (p.examiner_opening?.length) steps.push({ part: 1, kind: 'say', lines: p.examiner_opening });
        (p.frames || []).forEach((f) => f.questions.forEach((q) => steps.push({ part: 1, kind: 'q', topic: f.topic, text: q.q, secs: 30 })));
      } else if (p.part_number === 2) {
        steps.push({ part: 2, kind: 'prep', card: p.cue_card, intro: p.examiner_instructions, secs: p.prep_seconds || 60 });
        steps.push({ part: 2, kind: 'talk', card: p.cue_card, secs: p.talk_seconds_max || 120, min: p.talk_seconds_min || 60 });
        (p.rounding_off_questions || []).forEach((q) => steps.push({ part: 2, kind: 'q', text: q, secs: 20 }));
      } else {
        (p.themes || []).forEach((t) => t.questions.forEach((q) => steps.push({ part: 3, kind: 'q', topic: t.theme, text: q.q, secs: 60 })));
      }
    });
    return steps;
  }
  function drawSpeaking() {
    const sec = secData();
    const st = (s.sec.speaking ||= { startedAt: Date.now(), step: 0 });
    save();
    const steps = speakingSteps(sec);
    const examiner = pickVoice('en-GB', 'female');
    el.innerHTML = html`${topBar('🗣️ Speaking', `<button class="btn sm ghost" data-act="finish">Finish</button>`)}<div id="sp" class="mt-2"></div>`;
    const box = $('#sp', el);
    const say = async (txt) => { try { speechSynthesis.cancel(); } catch {} for (const ch of chunkText(txt.replace(/\[examiner's name\]/gi, 'Grove'))) await sayOnce(ch, examiner, s.audio.rate || 1); };
    if (s.record && !recorder && navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        recorder = new MediaRecorder(stream); chunks = [];
        recorder.ondataavailable = (e) => chunks.push(e.data);
        recorder.onstop = () => { lastRecording = { mock: s.id, url: URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType })) }; stream.getTracks().forEach((t) => t.stop()); };
        recorder.start();
        local.push(() => { try { recorder.state !== 'inactive' && recorder.stop(); } catch {} });
      }).catch(() => toast('Microphone not available', 'bad'));
    }
    let stepIv = null;
    const drawStep = () => {
      clearInterval(stepIv);
      const i = st.step;
      $('#prog', el).style.width = `${(i / steps.length) * 100}%`;
      if (i >= steps.length) {
        box.innerHTML = `<div class="card center-text"><div style="font-size:40px">🌿</div><div class="h3 mt-1">That is the end of the speaking test.</div><p class="small muted">Thank you. You'll band yourself against the model answers on the results page.</p><button class="btn primary block mt-2" data-act="spdone">Finish Speaking</button></div>`;
        return;
      }
      const stp = steps[i];
      const partLbl = `Part ${stp.part}${stp.topic ? ` · ${esc(stp.topic)}` : ''}`;
      const card = stp.card ? `<div class="cue-card"><div class="h3">${esc(stp.card.topic)}</div>${(stp.card.bullets || []).map((b, j) => j === 0 && /should say/i.test(b) ? `<div class="small muted mt-1">${esc(b)}</div>` : `<div class="cue-b">${esc(b)}</div>`).join('')}${stp.card.final_prompt ? `<div class="cue-b">${esc(stp.card.final_prompt)}</div>` : ''}</div>` : '';
      box.innerHTML = html`<div class="card sp-step">
        <div class="row between"><div class="eyebrow">${partLbl}</div><div class="tiny faint">${i + 1} / ${steps.length}</div></div>
        ${stp.kind === 'say' ? stp.lines.map((l) => `<p class="examiner">${esc(l)}</p>`).join('') : ''}
        ${stp.kind === 'q' ? `<p class="examiner big">${esc(stp.text)}</p>` : ''}
        ${stp.kind === 'prep' ? `<p class="examiner small">${esc(stp.intro || '')}</p>${card}<div class="eyebrow mt-2">Your notes</div><textarea class="essay notes" id="notes" placeholder="Jot a few words…">${esc(s.notes || '')}</textarea>` : ''}
        ${stp.kind === 'talk' ? `<p class="examiner">All right? Remember you have one to two minutes for this, so don't worry if I stop you. Please start speaking now.</p>${card}${s.notes ? `<div class="small muted mt-1">Notes: ${esc(s.notes)}</div>` : ''}` : ''}
        <div class="sp-timer mt-2" id="spt"></div>
        <div class="row mt-2" style="gap:8px">
          ${stp.kind !== 'say' ? `<button class="btn ghost sm" data-act="repeat">🔊 Repeat</button>` : ''}
          <div class="spacer"></div>
          <button class="btn primary" data-act="next">${stp.kind === 'prep' ? 'Start talking' : 'Next'}</button>
        </div></div>`;
      const notes = $('#notes', box);
      notes?.addEventListener('input', () => { s.notes = notes.value; save(); });
      const text = stp.kind === 'say' ? stp.lines.join(' ') : stp.kind === 'q' ? stp.text : stp.kind === 'prep' ? `${stp.intro || ''}` : 'Please start speaking now.';
      if ('speechSynthesis' in window) say(text);
      const t0 = Date.now();
      const tm = $('#spt', box);
      stepIv = setInterval(() => {
        const el2 = (Date.now() - t0) / 1000;
        if (stp.kind === 'prep' || stp.kind === 'talk') {
          const left = stp.secs - el2;
          tm.innerHTML = `<span class="${left < 15 ? 'warn' : ''}">${fmtClock(left)}</span> <small>${stp.kind === 'prep' ? 'to prepare' : el2 < stp.min ? `keep going · aim for at least ${stp.min / 60} min` : 'left'}</small>`;
          if (left <= 0) { clearInterval(stepIv); if (stp.kind === 'talk') say('Thank you.'); st.step++; save(); drawStep(); }
        } else if (stp.kind === 'q') {
          tm.innerHTML = `<span>${fmtClock(el2)}</span> <small>aim for about ${stp.secs < 40 ? '20–30 seconds' : '45–60 seconds'}</small>`;
        } else tm.innerHTML = '';
      }, 300);
      local.push(() => clearInterval(stepIv));
      box.querySelector('[data-act="repeat"]')?.addEventListener('click', () => say(text));
      box.querySelector('[data-act="next"]').addEventListener('click', () => { st.step++; save(); drawStep(); });
    };
    box.addEventListener('click', (e) => { if (e.target.closest('[data-act="spdone"]')) finishSection(); });
    const tick = setInterval(() => { const c = $('#clock', el); if (c) c.textContent = fmtClock((Date.now() - st.startedAt) / 1000); }, 500);
    local.push(() => clearInterval(tick));
    $('#timer', el).classList.add('free');
    drawStep();
  }

  // ---------------------------------------------------------------- Dispatcher
  function draw() {
    clearLocal();
    window.scrollTo(0, 0);
    if (s.stage === 'ready') return drawReady();
    ({ listening: drawListening, reading: drawReading, writing: drawWriting, speaking: drawSpeaking })[secName()]();
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (b) {
      const act = b.dataset.act;
      if (act === 'exit') return exitSheet();
      if (act === 'begin') {
        if (secName() === 'listening' && s.audio.mode === 'voice') unlockSpeech();
        s.stage = 'active'; save(); draw(); return;
      }
      if (act === 'testvoice') {
        unlockSpeech();
        await voicesReady();
        const L = secData();
        const sp = L.parts[0].speakers || [];
        const used = new Set();
        const lines = [];
        const n = pickVoice('en-GB', null);
        lines.push(['Narrator', n, 'This is the narrator. You will hear each recording once only.']);
        sp.forEach((x) => { const c = pickVoice(accentLang(x.accent), x.gender, used); if (c.voice) used.add(c.voice.name); lines.push([x.name || x.role, c, `Hello, I'm ${x.name || 'one of the speakers'}.`]); });
        const info = $('#vinfo', el);
        if (info) info.textContent = lines.map(([who, c]) => `${who}: ${c.voice ? c.voice.name : 'default voice'}`).join(' · ');
        for (const [, c, t] of lines) await sayOnce(t, c, s.audio.rate);
        return;
      }
      if (act === 'finish') {
        const k = secName();
        let missing = 0;
        if (k === 'listening' || k === 'reading') { const c = answeredIn(groupsOf(secData())); missing = c.tot - c.n; }
        if (await confirmFinish(missing)) finishSection();
        return;
      }
    }
    const c = e.target.closest('.chip');
    if (c && !c.disabled && s.stage === 'ready') {
      const g = c.parentElement.dataset.g;
      $$('.chip', c.parentElement).forEach((x) => x.classList.toggle('on', x === c));
      if (g === 'mode') s.audio.mode = c.dataset.v;
      if (g === 'rate') s.audio.rate = +c.dataset.v;
      if (g === 'rec') s.record = c.dataset.v === '1';
      save();
    }
  });

  draw();
}
let lastRecording = null;

// ======================================================================== Attempt
function buildAttempt(m, s, done) {
  const questions = [];
  const raw = {}, bands = {};
  let score = 0, max = 0;
  for (const k of ['listening', 'reading']) {
    if (!done.includes(k)) continue;
    const sec = sectionOf(m, k);
    const r = markSection(sec, s.ans, s.sets);
    raw[k] = r.raw;
    bands[k] = toBand(m.scoring?.[`${k}_conversion`], r.raw);
    score += r.raw; max += r.max;
    r.items.forEach((x) => questions.push({ testId: m.mock_id, qid: x.q.question_id, sec: k === 'listening' ? 'L' : 'R', tp: typeName(x.g.type), r: x.user, st: x.st, sc: x.st === 'correct' ? 1 : 0, mx: 1, t: 0 }));
  }
  const durationSec = Math.round(Object.values(s.secTime).reduce((a, b) => a + b, 0));
  const a = {
    id: s.id, domainId: s.domainId, testId: s.mockId, title: m._meta.title, mode: 'mock', engine: 'ielts',
    sections: done, startedAt: s.startedAt, finishedAt: Date.now(), durationSec, secTime: s.secTime,
    raw, bands, self: {}, essays: done.includes('writing') ? s.essays : undefined,
    notes: done.includes('speaking') ? s.notes : undefined,
    score, maxScore: max, percent: max ? Math.round((score / max) * 1000) / 10 : 0,
    counts: { correct: questions.filter((q) => q.st === 'correct').length, wrong: questions.filter((q) => q.st === 'wrong').length, skipped: questions.filter((q) => q.st === 'skipped').length },
    questions,
  };
  computeBands(a);
  return a;
}

// ======================================================================== Result
export async function viewMockResult(el, id) {
  const a = store.attempt(id);
  if (!a) return H.notFound(el);
  const d = store.state.byId[a.domainId];
  if (!d) return H.notFound(el);
  el.innerHTML = '<div class="center"><div class="spin"></div></div>';
  const m = await loadMock(d, a.testId);
  if (!m) return H.notFound(el);
  if (a.engine === 'apc') return viewApcResult(el, d, m, a);
  computeBands(a);
  const res = {};
  a.questions.forEach((q) => (res[q.qid] = { user: q.r, st: q.st }));
  let tab = a.sections[0];
  let onlyWrong = false;
  const fresh = Date.now() - a.finishedAt < 8000;

  const bandTile = (k) => {
    const v = a.bands?.[k];
    const sub = k === 'listening' || k === 'reading' ? `${a.raw?.[k] ?? 0}/40 correct` : v == null ? 'tap to band yourself' : 'self-assessed';
    return `<button class="stat band-tile ${tab === k ? 'on' : ''}" data-tab="${k}"><div class="l">${SECTIONS[k].icon} ${SECTIONS[k].name}</div><div class="v">${bandTxt(v)}</div><div class="l">${sub}</div></button>`;
  };

  const drawHead = () => {
    const h = headline(a);
    const all = a.bands.overall != null;
    return html`
      <div class="center-text mt-2">
        ${ring((h || 0) / 9, { size: 190, color: 'var(--lilac)', big: `<div class="big band-big">${bandTxt(h)}</div>`, cap: all ? 'overall band' : 'band so far' })}
        <div class="small muted mt-1">${all ? 'Average of all four sections.' : a.sections.length === 4 ? 'Band Writing and Speaking below to get your overall band.' : `Based on ${a.sections.map((k) => SECTIONS[k].name).join(', ')}.`}</div>
      </div>
      <div class="grid two mt-2 stagger">${a.sections.map(bandTile).join('')}</div>`;
  };

  const drawBody = () => {
    const k = tab;
    if (k === 'listening' || k === 'reading') {
      const sec = sectionOf(m, k);
      const units = sec.parts || sec.passages;
      const typeAgg = {};
      a.questions.filter((q) => q.sec === (k === 'listening' ? 'L' : 'R')).forEach((q) => { const t = (typeAgg[q.tp] ||= { r: 0, n: 0 }); t.n++; if (q.st === 'correct') t.r++; });
      const rows = Object.entries(typeAgg).map(([n, v]) => ({ n, pct: (v.r / v.n) * 100, v })).sort((x, y) => x.pct - y.pct);
      return html`
        <div class="card mt-2"><div class="eyebrow mb-1">By question type</div>${rows.map((r) => barRow(r.n, r.pct, `${r.v.r}/${r.v.n}`)).join('')}</div>
        <div class="row between mt-2"><div class="h3">Answer key</div>
          <div class="chips" data-g="filter"><button class="chip ${!onlyWrong ? 'on' : ''}" data-v="all">All</button><button class="chip ${onlyWrong ? 'on' : ''}" data-v="wrong">Missed only</button></div></div>
        ${units.map((u, i) => html`<div class="unit mt-2">
          <div class="eyebrow">${k === 'listening' ? `Part ${u.part_number}` : `Passage ${u.passage_number}`}</div>
          ${k === 'listening' ? `<details class="case-box mt-1"><summary>Transcript${icon.chev}</summary><div class="case-body">${scriptHTML(u)}</div></details>`
            : `<details class="case-box mt-1"><summary>${esc(u.title)}${icon.chev}</summary><div class="case-body">${passageHTML(u)}</div></details>`}
          ${u.question_groups.map((g) => groupRv(g, res, { onlyWrong })).join('')}
        </div>`).join('')}`;
    }
    if (k === 'writing') {
      const sec = sectionOf(m, 'writing');
      return sec.tasks.map((t) => {
        const essay = a.essays?.[t.task_number] || '';
        const wc = wordCount(essay);
        const self = a.self?.writing?.[t.task_number] || {};
        const crit = W_CRIT.map(([key, name]) => [key, t.task_number === 2 && key === 'ta' ? 'Task response' : key === 'ta' ? 'Task achievement' : name]);
        return html`<div class="card mt-2">
          <div class="row between"><div class="eyebrow">Task ${t.task_number}</div><div class="tiny faint">counts ${t.weight === 2 ? 'double' : 'once'}</div></div>
          <div class="md small mt-1">${md(t.prompt)}</div>
          ${t.visual ? visualHTML(t.visual) : ''}
          <div class="eyebrow mt-2">Your answer · <span class="${wc >= t.min_words ? 'correct' : 'wrong'}">${wc} words</span></div>
          <div class="essay-view">${essay ? esc(essay) : '<span class="faint">Nothing written.</span>'}</div>
          ${wc && wc < t.min_words ? `<div class="small" style="color:var(--clay)">Under ${t.min_words} words: examiners lower Task ${t.task_number === 1 ? 'Achievement' : 'Response'} for this.</div>` : ''}
          ${t.self_check?.length ? `<details class="rv-more mt-2" open><summary>Check your answer</summary><ul class="small">${t.self_check.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
          ${t.key_features?.length ? `<details class="rv-more"><summary>Key features a band 8–9 answer covers</summary><ul class="small">${t.key_features.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
          ${(t.model_answers || []).map((ma) => `<details class="rv-more"><summary>Model answer · band ${esc(ma.band)} · ${esc(ma.word_count || wordCount(ma.text))} words</summary><div class="essay-view model">${esc(ma.text)}</div>
            ${ma.examiner_commentary ? Object.entries(ma.examiner_commentary).map(([c, v]) => `<p class="small"><b>${esc(c.replace(/_/g, ' '))}:</b> ${esc(v)}</p>`).join('') : ''}</details>`).join('')}
          ${t.band_7_vs_8 ? `<details class="rv-more"><summary>Band 7 vs band 8</summary><p class="small">${esc(t.band_7_vs_8)}</p></details>` : ''}
          ${t.common_errors?.length ? `<details class="rv-more"><summary>Common errors</summary><ul class="small">${t.common_errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
          ${t.useful_language?.length ? `<details class="rv-more"><summary>Useful language</summary><ul class="small">${t.useful_language.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
          <div class="self mt-2"><div class="eyebrow">Band yourself · Task ${t.task_number}${a.bands.writingTasks?.[t.task_number] != null ? ` · <span style="color:var(--lilac)">${bandTxt(a.bands.writingTasks[t.task_number])}</span>` : ''}</div>
            ${crit.map(([key, name]) => critRow(`w${t.task_number}`, key, name, self[key])).join('')}</div>
        </div>`;
      }).join('');
    }
    if (k === 'speaking') {
      const sec = sectionOf(m, 'speaking');
      const self = a.self?.speaking || {};
      const rec = lastRecording && lastRecording.mock === a.id ? lastRecording.url : null;
      return html`
        ${rec ? `<div class="card mt-2"><div class="eyebrow mb-1">Your recording</div><audio controls src="${rec}" style="width:100%"></audio><p class="tiny faint mt-1">Only available until you leave this page.</p></div>` : ''}
        <div class="card mt-2 self"><div class="eyebrow">Band yourself · Speaking${a.bands.speaking != null ? ` · <span style="color:var(--lilac)">${bandTxt(a.bands.speaking)}</span>` : ''}</div>
          ${S_CRIT.map(([key, name]) => critRow('s', key, name, self[key])).join('')}
          ${sec.assessment_guidance ? `<details class="rv-more"><summary>What each criterion looks for</summary>${Object.entries(sec.assessment_guidance).map(([c, v]) => `<p class="small"><b>${esc(c.replace(/_/g, ' '))}:</b> ${esc(v)}</p>`).join('')}</details>` : ''}
        </div>
        ${sec.parts.map((p) => html`<div class="card mt-2"><div class="eyebrow">Part ${p.part_number}</div>
          ${p.part_number === 2 ? html`<div class="cue-card mt-1"><div class="h3">${esc(p.cue_card.topic)}</div>${(p.cue_card.bullets || []).map((b) => `<div class="cue-b">${esc(b)}</div>`).join('')}<div class="cue-b">${esc(p.cue_card.final_prompt || '')}</div></div>
            ${p.model_answer ? `<details class="rv-more"><summary>Model answer · band ${esc(p.model_answer.band)}</summary>${p.model_answer.notes_made_in_prep?.length ? `<div class="small muted">Prep notes: ${p.model_answer.notes_made_in_prep.map(esc).join(' · ')}</div>` : ''}<div class="essay-view model">${esc(p.model_answer.text)}</div></details>` : ''}
            ${p.notes ? `<p class="small muted">${esc(p.notes)}</p>` : ''}`
          : (p.frames || p.themes || []).map((f) => html`<div class="small mt-2"><b>${esc(f.topic || f.theme)}</b></div>${f.questions.map((q) => `<details class="rv-more"><summary>${esc(q.q)}</summary><div class="essay-view model">${esc(q.model_answer || '')}</div>${q.notes ? `<p class="small muted">${esc(q.notes)}</p>` : ''}</details>`).join('')}`).join('')}
        </div>`).join('')}
        ${sec.partner_examiner_tips?.length ? `<details class="card mt-2 rv-more"><summary>Practising with a partner</summary><ul class="small">${sec.partner_examiner_tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}`;
    }
    return '';
  };

  const critRow = (grp, key, name, val) => `<div class="crit"><div class="small">${esc(name)}</div><div class="kchips">${[4, 5, 6, 7, 8, 9].map((b) => `<button class="kc ${val === b ? 'on' : ''}" data-crit="${grp}" data-k="${key}" data-b="${b}">${b}</button>`).join('')}</div></div>`;

  const draw = () => {
    el.innerHTML = html`
      ${backBtn(`#/d/${encodeURIComponent(a.domainId)}`, d.name)}
      <div class="header"><div><div class="eyebrow">${fmtWhen(a.finishedAt)} · ${fmtDur(a.durationSec)}</div><h1 class="display mt-1">${esc(a.title)}</h1></div></div>
      <div id="head">${drawHead()}</div>
      <div id="body">${drawBody()}</div>
      <div class="row mt-3" style="gap:8px">
        <a class="btn ghost grow" href="#/m/${encodeURIComponent(a.domainId)}/${encodeURIComponent(a.testId)}">Retake</a>
        <button class="btn danger" data-act="del">Delete</button>
      </div>`;
    animateIn(el);
  };
  draw();
  if (fresh && (headline(a) || 0) >= 7.5) confetti();

  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; draw(); $('#body', el).scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const f = e.target.closest('[data-g="filter"] .chip');
    if (f) { onlyWrong = f.dataset.v === 'wrong'; $('#body', el).innerHTML = drawBody(); return; }
    const c = e.target.closest('[data-crit]');
    if (c) {
      a.self ||= {};
      const b = +c.dataset.b, key = c.dataset.k, grp = c.dataset.crit;
      if (grp === 's') { a.self.speaking ||= {}; a.self.speaking[key] = a.self.speaking[key] === b ? null : b; }
      else { const n = grp.slice(1); a.self.writing ||= {}; a.self.writing[n] ||= {}; a.self.writing[n][key] = a.self.writing[n][key] === b ? null : b; }
      computeBands(a);
      store.saveAttempt(a);
      const y = window.scrollY;
      $('#head', el).innerHTML = drawHead();
      $('#body', el).innerHTML = drawBody();
      animateIn($('#head', el));
      window.scrollTo(0, y);
      return;
    }
    if (e.target.closest('[data-act="del"]')) {
      const ok = await confirmSheet({ title: 'Delete this attempt?', body: 'It is removed from your history on every device.', confirm: 'Delete', danger: true });
      if (ok) { store.deleteAttempt(a.id); toast('Attempt deleted'); H.go(`/d/${encodeURIComponent(a.domainId)}`); }
    }
  });
}
