import { md, esc } from './markdown.js';
import {
  $, $$, html, icon, backBtn, toast, sheet, confirmSheet, ring, animateIn, barRow, lineChart, confetti, ripple,
  fmtClock, fmtDur, fmtWhen, scoreClass, plural,
} from './ui.js';
import { renderInput, renderReview, verdictBlock, caseBlock, metaPills, grade, isAnswered, AUTO, TYPE_LABEL } from './questions.js';
import * as store from './store.js';
import * as gh from './github.js';
import { startScene } from './scene.js';
import { initMock, viewMockDomain, viewMockIntro, viewMockRun, viewMockResult, mockSession, resumeCard, mockDomainCard, mockAttemptRow } from './mock.js';

const app = $('#app');
let cleanup = [];
const onCleanup = (fn) => cleanup.push(fn);

// ======================================================================== Router
const routes = [
  [/^\/$/, viewHome],
  [/^\/d\/([^/]+)$/, viewDomain],
  [/^\/d\/([^/]+)\/t\/([^/]+)$/, viewTestIntro],
  [/^\/run$/, viewRun],
  [/^\/result\/([^/]+)$/, viewResult],
  [/^\/d\/([^/]+)\/history$/, viewHistory],
  [/^\/settings$/, viewSettings],
  [/^\/import$/, viewImport],
  [/^\/m\/([^/]+)\/([^/]+)$/, (el, d, m) => viewMockIntro(el, d, m)],
  [/^\/mock$/, (el) => viewMockRun(el)],
  [/^\/mr\/([^/]+)$/, (el, id) => viewMockResult(el, id)],
];

function currentPath() { return location.hash.replace(/^#/, '') || '/'; }
function routePath() { return currentPath().split('?')[0]; }
export function go(path) { if (currentPath() === path) render(); else location.hash = path; }

async function render({ keepScroll = false } = {}) {
  cleanup.forEach((f) => { try { f(); } catch {} });
  cleanup = [];
  const path = routePath();
  const scrollY = window.scrollY;
  const s = store.session.get();
  // An unfinished timed test always takes priority (e.g. after iOS reloads the tab).
  if (s && path !== '/run' && s.mode === 'test' && !s._paused) { location.replace('#/run'); return; }
  const ms = mockSession.get();
  if (ms && !ms.paused && path !== '/mock' && !s) { location.replace('#/mock'); return; }

  let match = null, view = viewNotFound;
  for (const [re, fn] of routes) { const m = path.match(re); if (m) { match = m; view = fn; break; } }
  document.body.classList.toggle('immersive', view === viewRun || path === '/mock');
  if (path !== '/mock') document.body.classList.remove('mock-wide');

  const el = document.createElement('div');
  el.className = 'view';
  const old = app.firstElementChild;
  if (old && !keepScroll) { old.classList.add('leaving'); await new Promise((r) => setTimeout(r, 120)); }
  if (keepScroll) el.style.animation = 'none';
  app.innerHTML = '';
  app.appendChild(el);
  if (!keepScroll) window.scrollTo(0, 0);
  try { await view(el, ...(match ? match.slice(1).map(decodeURIComponent) : [])); }
  catch (e) { console.error(e); el.innerHTML = `<div class="empty"><div class="leaf">🍂</div><p>Something went wrong.</p><p class="small faint">${esc(e.message)}</p></div>`; }
  animateIn(el);
  if (keepScroll) window.scrollTo(0, scrollY);
}

// ======================================================================== Home
function viewHome(el) {
  const doms = store.state.domains;
  const hour = new Date().getHours();
  const greet = hour < 5 ? 'Quiet night' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const s = store.session.get();
  const sync = store.syncInfo();

  el.innerHTML = html`
    <div class="header">
      <div>
        <div class="eyebrow">${greet}</div>
        <h1 class="display mt-1">Grow a little<br>every day.</h1>
      </div>
      <div class="row" style="gap:8px">
        <a href="#/settings" class="pill" title="${esc(sync.error || 'Sync status')}"><span class="sync-dot ${sync.enabled ? (sync.error ? 'error' : sync.pending ? 'pending' : 'on') : ''}"></span>${sync.enabled ? (sync.error ? 'Sync error' : sync.pending ? 'Syncing' : 'Synced') : 'Local'}</a>
        <a href="#/settings" class="icon-btn" aria-label="Settings">${icon.gear}</a>
      </div>
    </div>

    ${s ? html`<a class="card link mb-2" href="#/run" style="border-color:rgba(232,211,168,.3)">
      <div class="row between"><div><div class="eyebrow" style="color:var(--sand)">In progress</div><div class="h3 mt-1">${esc(s.title)}</div>
      <div class="small muted">${Object.keys(s.responses).length} of ${s.items.length} answered</div></div>${icon.chev}</div></a>` : ''}
    ${resumeCard()}

    <div class="section-head mt-3"><h2 class="h3">Your domains</h2><a href="#/import" class="small">+ Add questions</a></div>
    <div class="grid domains stagger">
      ${doms.length ? doms.map(domainCard).join('') : `<div class="empty card"><div class="leaf">🌱</div><p>No domains yet.</p><a class="btn primary mt-2" href="#/import">Import a question bank</a></div>`}
    </div>`;
}

function domainCard(d) {
  if (d.kind === 'mock') return mockDomainCard(d);
  const st = store.domainStats(d.id);
  return html`<a class="card link domain-card" href="#/d/${encodeURIComponent(d.id)}" style="--accent:${esc(d.color)}">
    <div class="row">
      <div class="icon">${esc(d.icon)}</div>
      <div style="flex:1;min-width:0"><div class="h3">${esc(d.name)}</div><div class="small faint">${plural(d.tests.length, 'set')} · ${plural(d.totalQuestions, 'question')}</div></div>
      ${st.count ? `<div class="score-badge ${scoreClass(st.avg)}">${st.avg}%</div>` : icon.chev}
    </div>
    <div class="progress mt-2"><i style="width:${st.coverage}%"></i></div>
    <div class="meta"><span><b>${st.coverage}%</b> covered</span><span><b>${st.count}</b> sessions</span>${store.streak(d.id) ? `<span>🔥 <b>${store.streak(d.id)}</b> day streak</span>` : ''}${st.mistakes.length ? `<span><b>${st.mistakes.length}</b> to review</span>` : ''}</div>
  </a>`;
}

// ======================================================================== Domain
function viewDomain(el, id) {
  const d = store.state.byId[id];
  if (!d) return viewNotFound(el);
  if (d.kind === 'mock') return viewMockDomain(el, d);
  const st = store.domainStats(id);
  const hist = store.liveAttempts(id).slice(0, 5);
  const bestByTest = {};
  store.liveAttempts(id).forEach((a) => { if (a.testId && a.mode === 'test') bestByTest[a.testId] = Math.max(bestByTest[a.testId] ?? 0, a.percent); });

  el.innerHTML = html`
    ${backBtn('#/', 'Grove')}
    <div class="header">
      <div style="min-width:0">
        <div class="row"><span style="font-size:30px">${esc(d.icon)}</span><h1 class="title">${esc(d.name)}</h1></div>
        ${d.description ? `<div class="sub md small">${md(d.description)}</div>` : ''}
      </div>
    </div>

    <div class="grid two stagger">
      <div class="stat"><div class="v"><span data-count="${st.avg}">0</span><small>%</small></div><div class="l">average score</div></div>
      <div class="stat"><div class="v"><span data-count="${st.best}">0</span><small>%</small></div><div class="l">best score</div></div>
      <div class="stat"><div class="v"><span data-count="${st.accuracy}">0</span><small>%</small></div><div class="l">answer accuracy</div></div>
      <div class="stat"><div class="v"><span data-count="${st.coverage}">0</span><small>%</small></div><div class="l">bank covered · ${st.seen}/${d.totalQuestions}</div></div>
    </div>
    ${activityCard(id)}

    <div class="section-head"><h2 class="h3">Practice</h2></div>
    <div class="grid two">
      <button class="card link tight" data-act="quick" style="text-align:left">
        <div style="font-size:22px">🍃</div><div class="h3 mt-1">Quick 10</div><div class="tiny faint">Random, instant feedback</div></button>
      <button class="card link tight" data-act="mistakes" style="text-align:left" ${st.mistakes.length ? '' : 'disabled'}>
        <div style="font-size:22px">🔁</div><div class="h3 mt-1">Review mistakes</div><div class="tiny faint">${st.mistakes.length ? plural(st.mistakes.length, 'question') : 'Nothing to review yet'}</div></button>
    </div>
    <button class="btn ghost block mt-1" data-act="custom">${icon.shuffle}<span>Build a custom session</span></button>

    <div class="section-head"><h2 class="h3">Tests</h2><span class="small faint">${plural(d.tests.length, 'set')}</span></div>
    <div class="list stagger">
      ${d.tests.map((t) => html`<a class="list-item" href="#/d/${encodeURIComponent(id)}/t/${encodeURIComponent(t.id)}">
        <div class="grow"><div class="t">${esc(t.title)}</div><div class="s">${plural(t.questions.length, 'question')}${t.durationMinutes ? ` · ${t.durationMinutes} min` : ' · untimed'}</div></div>
        ${bestByTest[t.id] != null ? `<div class="score-badge ${scoreClass(bestByTest[t.id])}">${bestByTest[t.id]}%</div>` : ''}${icon.chev}</a>`).join('') || '<div class="empty">No tests yet.</div>'}
    </div>

    ${st.count >= 2 ? html`<div class="section-head"><h2 class="h3">Progress</h2><span class="small faint">last ${st.trend.length}</span></div>
      <div class="card">${lineChart(st.trend)}</div>` : ''}

    ${st.topics.length ? html`<div class="section-head"><h2 class="h3">By topic</h2><span class="small faint">weakest first</span></div>
      <div class="card">${st.topics.map((t) => barRow(t.name, t.pct, `${t.pct}% · ${t.total}`)).join('')}</div>` : ''}

    ${st.count ? html`<div class="section-head"><h2 class="h3">Summary</h2></div>
      <div class="card tight">
        <div class="kv"><span>Sessions</span><span>${plural(st.tests, 'test')} · ${st.practice} practice</span></div>
        <div class="kv"><span>Questions answered</span><span>${st.answered}</span></div>
        <div class="kv"><span>Time spent</span><span>${fmtDur(st.time)}</span></div>
        <div class="kv"><span>Last score</span><span>${st.last}%</span></div>
        <div class="kv"><span>Last session</span><span>${fmtWhen(st.lastAt)}</span></div>
      </div>` : ''}

    ${hist.length ? html`<div class="section-head"><h2 class="h3">Recent</h2><a class="small" href="#/d/${encodeURIComponent(id)}/history">See all</a></div>
      <div class="list">${hist.map(attemptRow).join('')}</div>` : ''}
  `;

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'quick') startPractice(d, { count: 10, source: 'all' });
    if (b.dataset.act === 'mistakes') startPractice(d, { count: 999, source: 'mistakes' });
    if (b.dataset.act === 'custom') practiceBuilder(d);
  });
}

function activityCard(domainId) {
  const heat = store.activity(domainId, 28);
  const maxHeat = Math.max(1, ...heat);
  const streak = store.streak(domainId);
  const time = store.liveAttempts(domainId).reduce((x, a) => x + (a.durationSec || 0), 0);
  return html`<div class="card mt-2">
    <div class="row between"><div class="eyebrow">Last 4 weeks</div>
      <div class="tiny faint">🔥 ${plural(streak, 'day')} streak · ${fmtDur(time)} total</div></div>
    <div class="heat mt-1">${heat.map((v) => `<i class="${v === 0 ? '' : v / maxHeat > 0.66 ? 'l3' : v / maxHeat > 0.33 ? 'l2' : 'l1'}" title="${v}"></i>`).join('')}</div>
    <div class="tiny faint mt-1">${heat.reduce((a, b) => a + b, 0)} questions in 28 days</div>
  </div>`;
}

function attemptRow(a) {
  if (a.mode === 'mock') return mockAttemptRow(a);
  const d = store.state.byId[a.domainId];
  const pend = a.counts?.pending;
  return html`<a class="list-item" href="#/result/${a.id}">
    <div class="score-badge ${scoreClass(a.percent)}">${Math.round(a.percent)}%</div>
    <div class="grow"><div class="t">${esc(a.title)}</div>
      <div class="s">${d ? esc(d.icon) + ' ' : ''}${a.mode === 'practice' ? 'Practice' : 'Test'} · ${fmtWhen(a.finishedAt)} · ${fmtDur(a.durationSec)}${pend ? ` · <span style="color:var(--sky)">${pend} to grade</span>` : ''}${a.synced === false && gh.hasToken() ? ' · <span style="color:var(--amber)">not synced</span>' : ''}</div></div>
    ${icon.chev}</a>`;
}

function practiceBuilder(d) {
  const st = store.domainStats(d.id);
  const opts = { count: 10, topics: new Set(), source: 'all', timed: false };
  const s = sheet(html`
    <h3 class="title" style="font-size:22px">Custom session</h3>
    <p class="muted small mt-1">Pulls questions from every set in ${esc(d.name)}.</p>
    <div class="eyebrow mt-2 mb-1">How many</div>
    <div class="chips" data-g="count">${[5, 10, 20, 40, 'All'].map((n) => `<button class="chip ${n === 10 ? 'on' : ''}" data-v="${n}">${n}</button>`).join('')}</div>
    <div class="eyebrow mt-2 mb-1">From</div>
    <div class="chips" data-g="source">
      <button class="chip on" data-v="all">Everything</button>
      <button class="chip" data-v="unseen">Not seen yet</button>
      <button class="chip" data-v="mistakes" ${st.mistakes.length ? '' : 'disabled'}>Mistakes (${st.mistakes.length})</button>
    </div>
    ${d.topics.length > 1 ? html`<div class="eyebrow mt-2 mb-1">Topics <span class="faint" style="text-transform:none;letter-spacing:0">· none = all</span></div>
      <div class="chips" data-g="topics" style="flex-wrap:wrap">${d.topics.map((t) => `<button class="chip" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
    <div class="eyebrow mt-2 mb-1">Mode</div>
    <div class="chips" data-g="timed"><button class="chip on" data-v="0">Instant feedback</button><button class="chip" data-v="1">Timed exam (90s / question)</button></div>
    <button class="btn primary block mt-3" data-go>${icon.play}<span>Start</span></button>`);
  s.el.addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (c && !c.disabled) {
      const g = c.parentElement.dataset.g;
      if (g === 'topics') { c.classList.toggle('on'); opts.topics.has(c.dataset.v) ? opts.topics.delete(c.dataset.v) : opts.topics.add(c.dataset.v); }
      else {
        $$('.chip', c.parentElement).forEach((x) => x.classList.toggle('on', x === c));
        if (g === 'count') opts.count = c.dataset.v === 'All' ? 9999 : +c.dataset.v;
        if (g === 'source') opts.source = c.dataset.v;
        if (g === 'timed') opts.timed = c.dataset.v === '1';
      }
    }
    if (e.target.closest('[data-go]')) { s.close(); startPractice(d, opts); }
  });
}

// ======================================================================== Test intro
function viewTestIntro(el, did, tid) {
  const d = store.state.byId[did];
  const t = d?.tests.find((x) => x.id === tid);
  if (!t) return viewNotFound(el);
  const past = store.liveAttempts(did).filter((a) => a.testId === tid);
  const best = past.length ? Math.max(...past.map((a) => a.percent)) : null;
  const types = [...new Set(t.questions.map((q) => TYPE_LABEL[q.type]))];
  const marks = t.questions.reduce((s, q) => s + q.marks, 0);
  let mode = 'test', shuffle = !!t.shuffle;

  el.innerHTML = html`
    ${backBtn(`#/d/${encodeURIComponent(did)}`, d.name)}
    <div class="header"><div>
      <div class="eyebrow">${esc(d.icon)} ${esc(d.name)}</div>
      <h1 class="title mt-1">${esc(t.title)}</h1>
      ${t.description ? `<div class="sub md small">${md(t.description)}</div>` : ''}
    </div></div>

    <div class="grid three stagger">
      <div class="stat"><div class="v">${t.questions.length}</div><div class="l">questions</div></div>
      <div class="stat"><div class="v">${t.durationMinutes || '∞'}<small>${t.durationMinutes ? 'min' : ''}</small></div><div class="l">time limit</div></div>
      <div class="stat"><div class="v">${marks}</div><div class="l">marks</div></div>
    </div>

    <div class="card mt-2 tight">
      <div class="kv"><span>Question types</span><span>${types.join(', ')}</span></div>
      ${Object.keys(t.caseMap).length ? `<div class="kv"><span>Clinical cases</span><span>${Object.keys(t.caseMap).length}</span></div>` : ''}
      <div class="kv"><span>Negative marking</span><span>${t.negativeMarking ? `−${t.negativeMarking} per wrong` : 'None'}</span></div>
      ${t.passPercent != null ? `<div class="kv"><span>Pass mark</span><span>${t.passPercent}%</span></div>` : ''}
      <div class="kv"><span>Your best</span><span>${best != null ? best + '%' : '—'} ${past.length ? `<span class="faint">· ${plural(past.length, 'attempt')}</span>` : ''}</span></div>
    </div>

    <div class="eyebrow mt-3 mb-1">Mode</div>
    <div class="chips" data-g="mode">
      <button class="chip on" data-v="test">Exam · answers at the end</button>
      <button class="chip" data-v="practice">Practice · feedback as you go</button>
    </div>
    <div class="chips mt-1" data-g="shuffle"><button class="chip ${shuffle ? 'on' : ''}" data-v="1">${icon.shuffle.replace('<svg', '<svg style="width:14px;height:14px;display:inline;vertical-align:-2px;stroke:currentColor;fill:none;stroke-width:2"')} Shuffle order</button></div>

    <button class="btn primary block mt-3" data-start>${icon.play}<span>Begin</span></button>
    ${past.length ? html`<div class="section-head"><h2 class="h3">Past attempts</h2></div><div class="list">${past.slice(0, 6).map(attemptRow).join('')}</div>` : ''}
  `;
  el.addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (c) {
      const g = c.parentElement.dataset.g;
      if (g === 'mode') { mode = c.dataset.v; $$('.chip', c.parentElement).forEach((x) => x.classList.toggle('on', x === c)); }
      if (g === 'shuffle') { shuffle = !shuffle; c.classList.toggle('on', shuffle); }
    }
    if (e.target.closest('[data-start]')) {
      let items = t.questions.map((q) => ({ testId: t.id, qid: q.id }));
      if (shuffle) items = shuffleCases(items, t);
      startSession({
        domainId: did, testId: t.id, title: t.title, mode, items,
        timeLimitSec: mode === 'test' ? t.durationMinutes * 60 : 0,
        negative: t.negativeMarking, passPercent: t.passPercent, shuffleOptions: !!t.shuffleOptions,
      });
    }
  });
}

function shuffleArr(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// Shuffle while keeping questions of the same case together.
function shuffleCases(items, t) {
  const groups = [];
  const byCase = {};
  items.forEach((it) => {
    const q = t.questions.find((x) => x.id === it.qid);
    if (q?.case) { if (!byCase[q.case]) { byCase[q.case] = []; groups.push(byCase[q.case]); } byCase[q.case].push(it); }
    else groups.push([it]);
  });
  return shuffleArr(groups).flat();
}

function startPractice(d, { count, source, topics, timed }) {
  let pool = Object.entries(d.qIndex);
  const st = store.domainStats(d.id);
  if (source === 'mistakes') { const m = new Set(st.mistakes); pool = pool.filter(([k]) => m.has(k)); }
  if (source === 'unseen') {
    const seen = new Set();
    store.liveAttempts(d.id).forEach((a) => a.questions.forEach((q) => q.st !== 'skipped' && seen.add(store.qkey(q.testId, q.qid))));
    pool = pool.filter(([k]) => !seen.has(k));
  }
  if (topics?.size) pool = pool.filter(([, v]) => topics.has(v.q.topic));
  if (!pool.length) { toast('No questions match that selection', 'warn'); return; }
  const picked = shuffleArr(pool).slice(0, count);
  const items = picked.map(([, v]) => ({ testId: v.t.id, qid: v.q.id }));
  const title = source === 'mistakes' ? 'Mistake review' : source === 'unseen' ? 'Fresh questions' : count >= 9999 ? 'Full bank' : `Quick ${items.length}`;
  startSession({
    domainId: d.id, testId: null, title, mode: timed ? 'test' : 'practice', items,
    timeLimitSec: timed ? items.length * 90 : 0, negative: 0, passPercent: null,
  });
}

function startSession(cfg) {
  const d = store.state.byId[cfg.domainId];
  const order = {};
  if (cfg.shuffleOptions) cfg.items.forEach((it) => {
    const q = d.qIndex[store.qkey(it.testId, it.qid)]?.q;
    if (q?.options && !q.wasTF) order[store.qkey(it.testId, it.qid)] = shuffleArr(q.options.map((_, i) => i));
  });
  const now = Date.now();
  store.session.set({
    id: store.uid(), ...cfg, order, responses: {}, flags: [], times: {}, revealed: {}, self: {}, current: 0,
    startedAt: now, endsAt: cfg.timeLimitSec ? now + cfg.timeLimitSec * 1000 : null,
  });
  go('/run');
}

// ======================================================================== Runner
function viewRun(el) {
  let s = store.session.get();
  if (!s) { go('/'); return; }
  const d = store.state.byId[s.domainId];
  if (!d) { store.session.clear(); go('/'); return; }
  delete s._paused;
  const items = s.items.map((it) => ({ ...it, key: store.qkey(it.testId, it.qid), ...d.qIndex[store.qkey(it.testId, it.qid)] })).filter((x) => x.q);
  const practice = s.mode === 'practice';
  let enteredAt = Date.now();
  let dir = 1;
  const save = () => store.session.set(s);

  el.innerHTML = html`
    <div class="runner-top">
      <div class="row">
        <button class="icon-btn" data-act="exit" aria-label="Exit">${icon.x}</button>
        <div class="spacer"></div>
        <div class="timer ${s.endsAt ? '' : 'free'}" id="timer">${icon.clock}<span id="clock">--:--</span></div>
        <div class="spacer"></div>
        <button class="icon-btn" data-act="grid" aria-label="All questions">${icon.grid}</button>
      </div>
      <div class="row between mt-1"><div class="qcount" id="qcount"></div><div class="tiny faint">${esc(s.title)}</div></div>
      <div class="progress mt-1"><i id="prog" style="width:0"></i></div>
    </div>
    <div class="q-stage" id="stage"></div>
    <div class="runner-nav"><div class="inner">
      <button class="icon-btn" data-act="prev" aria-label="Previous">${icon.left}</button>
      <button class="icon-btn" data-act="flag" aria-label="Flag for review">${icon.flag}</button>
      <button class="btn primary" data-act="next" id="nextBtn"></button>
    </div></div>`;

  const stage = $('#stage', el);
  // Keep the bottom bar outside the animated view so position:fixed is never
  // affected by the view's enter transform.
  const navBar = $('.runner-nav', el);
  document.body.appendChild(navBar);
  onCleanup(() => navBar.remove());

  function tick() {
    const clock = $('#clock', el), tm = $('#timer', el);
    if (!clock) return;
    if (s.endsAt) {
      const left = (s.endsAt - Date.now()) / 1000;
      clock.textContent = fmtClock(left);
      tm.classList.toggle('warn', left <= 300 && left > 60);
      tm.classList.toggle('crit', left <= 60);
      if (left <= 0) { finish(true); }
    } else {
      clock.textContent = fmtClock((Date.now() - s.startedAt) / 1000);
    }
  }
  const iv = setInterval(tick, 500);
  onCleanup(() => clearInterval(iv));
  tick();

  function logTime() {
    const it = items[s.current];
    if (!it) return;
    s.times[it.key] = (s.times[it.key] || 0) + (Date.now() - enteredAt) / 1000;
    enteredAt = Date.now();
  }
  const onVis = () => { if (document.hidden) { logTime(); save(); } else enteredAt = Date.now(); };
  document.addEventListener('visibilitychange', onVis);
  onCleanup(() => document.removeEventListener('visibilitychange', onVis));
  onCleanup(() => { logTime(); if (store.session.get()) save(); });

  function draw() {
    const it = items[s.current];
    const { q, t, key } = it;
    const r = s.responses[key];
    const revealed = practice && s.revealed[key];
    const prevCase = s.current > 0 && items[s.current - 1].q.case === q.case && items[s.current - 1].t.id === t.id;
    const result = revealed ? grade(q, r, s.self[key], s.negative) : null;
    stage.innerHTML = html`<div class="q-card ${dir < 0 ? 'from-left' : ''}">
      ${caseBlock(t, q, !prevCase || window.innerHeight > 700)}
      ${metaPills(q)}
      <div class="q-prompt md">${md(q.prompt)}</div>
      ${revealed ? (AUTO.has(q.type) ? verdictBlock(result) : '') + `<div class="mt-2">${renderReview(q, r, result, { order: s.order[key], selfScore: s.self[key], rubricChecks: s.rubric?.[key] || [] })}</div>`
        : renderInput(q, r, { order: s.order[key] })}
    </div>`;
    $('#qcount', el).innerHTML = `Question <b>${s.current + 1}</b> of ${items.length}`;
    const answered = items.filter((x) => isAnswered(x.q, s.responses[x.key])).length;
    $('#prog', el).style.width = `${(answered / items.length) * 100}%`;
    $('[data-act=flag]', navBar).classList.toggle('on', s.flags.includes(key));
    $('[data-act=prev]', navBar).disabled = s.current === 0;
    const last = s.current === items.length - 1;
    const nb = $('#nextBtn', navBar);
    if (practice && !revealed) { nb.innerHTML = `<span>${isAnswered(q, r) ? 'Check' : 'Show answer'}</span>`; nb.dataset.mode = 'check'; }
    else { nb.innerHTML = last ? `<span>Finish</span>${icon.check}` : `<span>Next</span>${icon.right}`; nb.dataset.mode = last ? 'finish' : 'next'; }
    wireInputs();
  }

  function wireInputs() {
    const it = items[s.current];
    $$('textarea, input[data-input]', stage).forEach((inp) => {
      inp.addEventListener('input', () => { s.responses[it.key] = inp.value; if (!inp.value.trim()) delete s.responses[it.key]; save(); updateProgress(); });
      if (inp.tagName === 'TEXTAREA' && inp.classList.contains('code')) {
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Tab') { e.preventDefault(); const p = inp.selectionStart; inp.setRangeText('  ', p, inp.selectionEnd, 'end'); inp.dispatchEvent(new Event('input')); }
        });
      }
    });
  }
  function updateProgress() {
    const answered = items.filter((x) => isAnswered(x.q, s.responses[x.key])).length;
    $('#prog', el).style.width = `${(answered / items.length) * 100}%`;
    const nb = $('#nextBtn', navBar);
    const it = items[s.current];
    if (nb.dataset.mode === 'check') nb.innerHTML = `<span>${isAnswered(it.q, s.responses[it.key]) ? 'Check' : 'Show answer'}</span>`;
  }

  function goTo(i) {
    if (i < 0 || i >= items.length || i === s.current) return;
    logTime();
    dir = i > s.current ? 1 : -1;
    s.current = i;
    save();
    draw();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  stage.addEventListener('click', (e) => {
    const it = items[s.current];
    const opt = e.target.closest('.option[data-opt]');
    if (opt && !opt.disabled) {
      ripple(opt, e);
      const oi = +opt.dataset.opt;
      if (it.q.type === 'multi') {
        const set = new Set(s.responses[it.key] || []);
        set.has(oi) ? set.delete(oi) : set.add(oi);
        if (set.size) s.responses[it.key] = [...set].sort(); else delete s.responses[it.key];
        opt.classList.toggle('selected', set.has(oi));
        opt.setAttribute('aria-checked', set.has(oi));
      } else {
        const same = s.responses[it.key] === oi;
        if (same) delete s.responses[it.key]; else s.responses[it.key] = oi;
        $$('.option', stage).forEach((o) => { const on = !same && +o.dataset.opt === oi; o.classList.toggle('selected', on); o.setAttribute('aria-checked', on); });
      }
      save(); updateProgress();
      return;
    }
    const seg = e.target.closest('.seg button');
    if (seg) {
      s.self[it.key] = +seg.dataset.v;
      $$('button', seg.parentElement).forEach((b) => b.classList.toggle('on', b === seg));
      save();
      return;
    }
    const chk = e.target.closest('.check[data-rubric]');
    if (chk) {
      s.rubric ||= {};
      const arr = new Set(s.rubric[it.key] || []);
      const i = +chk.dataset.rubric;
      arr.has(i) ? arr.delete(i) : arr.add(i);
      s.rubric[it.key] = [...arr];
      chk.classList.toggle('on', arr.has(i));
      const n = it.q.rubric.length;
      if (n && s.self[it.key] == null) { /* hint only */ }
      save();
    }
  });

  const onAct = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const it = items[s.current];
    if (act === 'prev') goTo(s.current - 1);
    if (act === 'flag') {
      const i = s.flags.indexOf(it.key);
      i >= 0 ? s.flags.splice(i, 1) : s.flags.push(it.key);
      b.classList.toggle('on', i < 0);
      save();
      toast(i < 0 ? 'Flagged for review' : 'Flag removed', 'warn', 1400);
    }
    if (act === 'next') {
      const mode = b.dataset.mode;
      if (mode === 'check') { s.revealed[it.key] = true; logTime(); save(); dir = 0; draw(); return; }
      if (mode === 'next') goTo(s.current + 1);
      if (mode === 'finish') confirmFinish();
    }
    if (act === 'grid') openNavigator();
    if (act === 'exit') {
      const timed = !!s.endsAt;
      const choice = await exitSheet(timed);
      if (choice === 'submit') finish(false);
      if (choice === 'discard') { store.session.clear(); go(s.testId ? `/d/${encodeURIComponent(s.domainId)}/t/${encodeURIComponent(s.testId)}` : `/d/${encodeURIComponent(s.domainId)}`); }
      if (choice === 'pause') { logTime(); s._paused = true; save(); go(`/d/${encodeURIComponent(s.domainId)}`); }
    }
  };
  el.addEventListener('click', onAct);
  navBar.addEventListener('click', onAct);

  // Swipe between questions.
  let sx = null, sy = 0;
  stage.addEventListener('touchstart', (e) => {
    if (e.target.closest('textarea, input, pre, .md table')) { sx = null; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) goTo(s.current + (dx < 0 ? 1 : -1));
  }, { passive: true });

  function openNavigator() {
    const answered = (x) => isAnswered(x.q, s.responses[x.key]);
    const n = items.filter(answered).length;
    const sh = sheet(html`
      <div class="row between"><h3 class="title" style="font-size:22px">Questions</h3><span class="pill">${n}/${items.length} answered</span></div>
      <div class="nav-grid mt-2">${items.map((x, i) => {
        let cls = answered(x) ? 'answered' : '';
        if (practice && s.revealed[x.key]) { const g = grade(x.q, s.responses[x.key], s.self[x.key]); cls = g.status === 'correct' ? 'correct' : g.status === 'wrong' ? 'wrong' : cls; }
        return `<button class="nav-cell ${cls} ${i === s.current ? 'current' : ''} ${s.flags.includes(x.key) ? 'flagged' : ''}" data-i="${i}">${i + 1}</button>`;
      }).join('')}</div>
      <div class="legend"><span><i style="background:rgba(143,199,154,.5)"></i>Answered</span><span><i style="background:var(--lilac);border-radius:50%"></i>Flagged</span><span><i style="border:2px solid var(--sand)"></i>Current</span></div>
      <button class="btn primary block mt-3" data-sub>Submit ${practice ? 'session' : 'test'}</button>`);
    sh.el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-i]');
      if (c) { sh.close(); goTo(+c.dataset.i); }
      if (e.target.closest('[data-sub]')) { sh.close(); setTimeout(confirmFinish, 250); }
    });
  }

  async function confirmFinish() {
    const un = items.filter((x) => !isAnswered(x.q, s.responses[x.key])).length;
    const fl = s.flags.length;
    const ok = await confirmSheet({
      title: practice ? 'Finish this session?' : 'Submit your test?',
      body: un || fl ? `${un ? `<span class="pill warn">${un} unanswered</span> ` : ''}${fl ? `<span class="pill flag">${fl} flagged</span>` : ''}` : 'Every question has an answer. Nicely done.',
      confirm: practice ? 'Finish' : 'Submit',
      cancel: 'Keep going',
    });
    if (ok) finish(false);
  }

  let finished = false;
  function finish(timedOut) {
    if (finished) return;
    finished = true;
    logTime();
    const now = Date.now();
    const a = {
      id: s.id, domainId: s.domainId, testId: s.testId, title: s.title, mode: s.mode,
      startedAt: s.startedAt, finishedAt: now,
      durationSec: Math.round((Math.min(now, s.endsAt || now) - s.startedAt) / 1000),
      timeLimitSec: s.timeLimitSec || 0, timedOut, negative: s.negative || 0, passPercent: s.passPercent,
      questions: items.map((x) => ({
        testId: x.t.id, qid: x.q.id, tp: x.q.topic, r: s.responses[x.key] ?? null,
        self: s.self[x.key] ?? null, rub: s.rubric?.[x.key], flag: s.flags.includes(x.key) || undefined,
        t: Math.round(s.times[x.key] || 0), o: s.order[x.key],
      })),
    };
    store.regrade(a);
    store.saveAttempt(a);
    store.session.clear();
    if (timedOut) toast("Time's up. Your answers were submitted.", 'warn', 3500);
    go(`/result/${a.id}`);
  }

  draw();
}

function exitSheet(timed) {
  return new Promise((resolve) => {
    let v = null;
    const sh = sheet(html`
      <h3 class="title" style="font-size:22px">Leave this session?</h3>
      <p class="muted small mt-1">${timed ? 'The timer keeps running while you are away.' : 'Your answers are saved on this device.'}</p>
      <div class="stack mt-2">
        <button class="btn ghost block" data-v="stay">Keep going</button>
        <button class="btn ghost block" data-v="pause">${timed ? 'Step out (timer continues)' : 'Pause and come back later'}</button>
        <button class="btn primary block" data-v="submit">Submit now</button>
        <button class="btn danger block" data-v="discard">Discard session</button>
      </div>`, { onClose: () => resolve(v) });
    sh.el.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { v = b.dataset.v; sh.close(); } });
  });
}

// ======================================================================== Result
const celebrated = new Set();
function viewResult(el, id) {
  const a = store.attempt(id);
  if (!a) return viewNotFound(el);
  if (a.mode === 'mock') { location.replace(`#/mr/${a.id}`); return; }
  const d = store.state.byId[a.domainId];
  if (d) store.regrade(a);
  const pct = a.percent;
  const pass = a.passPercent != null ? pct >= a.passPercent : null;
  const fresh = Date.now() - a.finishedAt < 8000 && !celebrated.has(a.id);
  const c = a.counts || {};
  const topicAgg = {};
  a.questions.forEach((q) => {
    if (q.st === 'pending') return;
    const t = (topicAgg[q.tp || 'General'] ||= { r: 0, n: 0 });
    t.n++; t.r += q.st === 'correct' ? 1 : q.st === 'partial' ? 0.5 : 0;
  });
  const topics = Object.entries(topicAgg).map(([k, v]) => ({ k, pct: (v.r / v.n) * 100, v })).sort((x, y) => x.pct - y.pct);
  const msg = pct >= 85 ? 'Flourishing. Beautiful work.' : pct >= 70 ? 'Strong growth. Keep the rhythm.' : pct >= 50 ? 'Taking root. Review the misses below.' : 'Every seed starts small. Study the key and try again.';
  let filter = 'all';

  el.innerHTML = html`
    ${backBtn(d ? `#/d/${encodeURIComponent(a.domainId)}` : '#/', d ? d.name : 'Grove')}
    <div class="eyebrow" style="text-align:center">${a.mode === 'practice' ? 'Practice' : 'Test'} · ${esc(a.title)}</div>
    <div class="center" style="min-height:auto;margin:18px 0 8px">
      ${ring(pct / 100, { size: 200, stroke: 14, big: `<div class="big"><span data-count="${pct}">0</span><span style="font-size:22px;color:var(--text-2)">%</span></div>`, cap: `${a.score} / ${a.maxScore} marks` })}
    </div>
    <p class="muted" style="text-align:center;margin:6px 0 4px">${msg}</p>
    <div class="row wrap" style="justify-content:center;gap:8px;margin-bottom:18px">
      ${pass != null ? `<span class="pill ${pass ? 'good' : 'bad'}">${pass ? 'Pass' : 'Below pass mark'} · ${a.passPercent}%</span>` : ''}
      ${a.timedOut ? '<span class="pill warn">Time ran out</span>' : ''}
      <span class="pill">${fmtWhen(a.finishedAt)}</span>
    </div>

    <div class="grid two stagger">
      <div class="stat"><div class="v" style="color:var(--moss)">${(c.correct || 0) + (c.partial ? `<small>+${c.partial}½</small>` : '')}</div><div class="l">correct</div></div>
      <div class="stat"><div class="v" style="color:var(--clay)">${c.wrong || 0}</div><div class="l">wrong</div></div>
      <div class="stat"><div class="v">${c.skipped || 0}</div><div class="l">skipped</div></div>
      <div class="stat"><div class="v">${fmtClock(a.durationSec)}</div><div class="l">${a.timeLimitSec ? `of ${fmtClock(a.timeLimitSec)}` : 'time taken'} · ${Math.round(a.durationSec / Math.max(1, a.questions.length))}s/q</div></div>
    </div>
    ${c.pending ? `<div class="card mt-2" style="border-color:rgba(124,194,199,.3)"><div class="row">${icon.info.replace('<svg', '<svg style="width:22px;height:22px;stroke:var(--sky);fill:none;stroke-width:2;flex:none"')}<div class="small"><b>${plural(c.pending, 'answer')}</b> to grade yourself. Compare with the model answer below and pick how you did.</div></div></div>` : ''}

    ${topics.length > 1 ? html`<div class="section-head"><h2 class="h3">By topic</h2></div><div class="card">${topics.map((t) => barRow(t.k, t.pct, `${t.v.r}/${t.v.n}`)).join('')}</div>` : ''}

    <div class="grid two mt-2">
      ${a.testId ? `<a class="btn ghost" href="#/d/${encodeURIComponent(a.domainId)}/t/${encodeURIComponent(a.testId)}">Retake</a>` : `<a class="btn ghost" href="#/d/${encodeURIComponent(a.domainId)}">Domain</a>`}
      <button class="btn primary" data-act="mistakes" ${(c.wrong || 0) + (c.partial || 0) ? '' : 'disabled'}>Practice misses</button>
    </div>

    <div class="section-head"><h2 class="h3">Answer key</h2></div>
    <div class="chips mb-2" id="filters">
      <button class="chip on" data-f="all">All ${a.questions.length}</button>
      <button class="chip" data-f="wrong">Wrong ${c.wrong || 0}</button>
      ${c.partial ? `<button class="chip" data-f="partial">Partial ${c.partial}</button>` : ''}
      <button class="chip" data-f="skipped">Skipped ${c.skipped || 0}</button>
      ${c.pending ? `<button class="chip" data-f="pending">To grade ${c.pending}</button>` : ''}
      ${a.questions.some((q) => q.flag) ? `<button class="chip" data-f="flag">Flagged</button>` : ''}
    </div>
    <div id="review"></div>
    <button class="btn danger block mt-3 sm" data-act="delete">Delete this session</button>`;

  const reviewEl = $('#review', el);
  function drawReview() {
    const list = a.questions.map((x, i) => ({ x, i })).filter(({ x }) => filter === 'all' || (filter === 'flag' ? x.flag : x.st === filter));
    reviewEl.innerHTML = list.map(({ x, i }) => {
      const ref = d?.qIndex[store.qkey(x.testId, x.qid)];
      if (!ref) return `<div class="card review-item"><div class="faint small">Question ${i + 1} is no longer in the bank.</div></div>`;
      const { q, t } = ref;
      const n = x.st === 'correct' ? 'good' : x.st === 'wrong' ? 'bad' : x.st === 'pending' || x.st === 'partial' ? 'self' : 'skip';
      const label = { correct: 'Correct', wrong: 'Wrong', skipped: 'Skipped', pending: 'Grade yourself', partial: 'Partly right' }[x.st];
      return html`<div class="card review-item" data-k="${i}">
        <div class="review-head"><div class="n ${n}">${i + 1}</div><span class="pill ${n === 'good' ? 'good' : n === 'bad' ? 'bad' : n === 'self' ? 'info' : ''}">${label}</span>
          ${x.sc < 0 ? `<span class="pill bad">${x.sc}</span>` : ''}${x.flag ? '<span class="pill flag">Flagged</span>' : ''}<span class="spacer"></span><span class="tiny faint">${x.t ? fmtDur(x.t) : ''}</span></div>
        ${caseBlock(t, q, false)}
        <div class="q-prompt md">${md(q.prompt)}</div>
        ${renderReview(q, x.r, x, { order: x.o, selfScore: x.self, rubricChecks: x.rub || [] })}
      </div>`;
    }).join('') || '<div class="empty small">Nothing here.</div>';
  }
  drawReview();

  el.addEventListener('click', async (e) => {
    const f = e.target.closest('#filters .chip');
    if (f) { filter = f.dataset.f; $$('#filters .chip', el).forEach((c) => c.classList.toggle('on', c === f)); drawReview(); return; }
    const seg = e.target.closest('.seg button');
    if (seg) {
      const i = +seg.closest('[data-k]').dataset.k;
      a.questions[i].self = +seg.dataset.v;
      store.regrade(a); store.saveAttempt(a);
      toast('Saved', 'good', 1000);
      render({ keepScroll: true });
      return;
    }
    const chk = e.target.closest('.check[data-rubric]');
    if (chk) {
      const i = +chk.closest('[data-k]').dataset.k;
      const set = new Set(a.questions[i].rub || []);
      const r = +chk.dataset.rubric;
      set.has(r) ? set.delete(r) : set.add(r);
      a.questions[i].rub = [...set];
      chk.classList.toggle('on', set.has(r));
      store.saveAttempt(a);
      return;
    }
    const b = e.target.closest('[data-act]');
    if (b?.dataset.act === 'mistakes' && d) {
      const items = a.questions.filter((q) => q.st === 'wrong' || q.st === 'partial').map((q) => ({ testId: q.testId, qid: q.qid }));
      startSession({ domainId: d.id, testId: null, title: `Misses · ${a.title}`, mode: 'practice', items, timeLimitSec: 0, negative: 0 });
    }
    if (b?.dataset.act === 'delete') {
      if (await confirmSheet({ title: 'Delete this session?', body: 'It will be removed from your history and analytics.', confirm: 'Delete', danger: true })) {
        store.deleteAttempt(a.id); toast('Session deleted'); go(d ? `/d/${encodeURIComponent(d.id)}` : '/');
      }
    }
  });

  if (fresh) {
    celebrated.add(a.id);
    if (pct >= (a.passPercent ?? 70)) setTimeout(() => confetti(), 700);
  }
}

// ======================================================================== History
function viewHistory(el, dom) {
  const d = store.state.byId[dom];
  if (!d) return viewNotFound(el);
  const draw = () => {
    const list = store.liveAttempts(dom);
    const groups = {};
    list.forEach((a) => (groups[new Date(a.finishedAt).toDateString()] ||= []).push(a));
    const total = list.reduce((s, a) => s + (a.durationSec || 0), 0);
    const avg = list.length ? Math.round(list.reduce((s, a) => s + a.percent, 0) / list.length) : 0;
    el.innerHTML = html`
      ${backBtn(`#/d/${encodeURIComponent(dom)}`, d.name)}
      <div class="header"><div><div class="eyebrow">${esc(d.icon)} ${esc(d.name)}</div><h1 class="display mt-1">History</h1></div></div>
      <div class="grid three stagger">
        <div class="stat"><div class="v">${list.length}</div><div class="l">sessions</div></div>
        <div class="stat"><div class="v">${avg}<small>%</small></div><div class="l">average</div></div>
        <div class="stat"><div class="v">${fmtDur(total).split(' ')[0]}</div><div class="l">time</div></div>
      </div>
      ${list.length >= 2 ? `<div class="card mt-2">${lineChart(list.slice(0, 20).reverse().map((a) => a.percent))}</div>` : ''}
      ${Object.entries(groups).map(([day, arr]) => html`
        <div class="section-head"><h2 class="eyebrow">${fmtWhen(arr[0].finishedAt).split(',')[0]}</h2><span class="tiny faint">${plural(arr.length, 'session')}</span></div>
        <div class="list">${arr.map(attemptRow).join('')}</div>`).join('') || `<div class="empty card mt-2"><div class="leaf">🌿</div><p>No sessions yet. Your growth will show up here.</p></div>`}
    `;
    animateIn(el);
  };
  draw();
  const off = store.onChange((why) => { if (why !== 'sync' && routePath() === `/d/${dom}/history`) draw(); });
  onCleanup(off);
}

// ======================================================================== Settings
function viewSettings(el) {
  const cfg = gh.ghConfig();
  const info = store.syncInfo();
  el.innerHTML = html`
    ${backBtn('#/', 'Grove')}
    <div class="header"><div><div class="eyebrow">Make it yours</div><h1 class="display mt-1">Settings</h1></div></div>

    <div class="section-head mt-0"><h2 class="h3">GitHub sync</h2><span class="pill"><span class="sync-dot ${info.enabled ? (info.error ? 'error' : info.pending ? 'pending' : 'on') : ''}"></span>${info.enabled ? (info.error ? 'Error' : info.pending ? `${info.pending} pending` : 'On') : 'Off'}</span></div>
    <div class="card">
      <p class="small muted" style="margin-top:0">Your sessions are saved on this device and, with a token, committed to <span class="mono">data/history/</span> in your repo so every device shares the same history.
      Use a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">fine-grained token</a> limited to this one repository with <b>Contents: Read and write</b>. It is stored only in this browser.</p>
      <div class="grid two mt-2">
        <div><label class="lbl">Owner</label><input class="field" id="owner" value="${esc(cfg.owner)}" autocapitalize="off" autocorrect="off"></div>
        <div><label class="lbl">Repository</label><input class="field" id="repo" value="${esc(cfg.repo)}" autocapitalize="off" autocorrect="off"></div>
      </div>
      <div class="mt-1"><label class="lbl">Branch</label><input class="field" id="branch" value="${esc(cfg.branch)}" autocapitalize="off" autocorrect="off"></div>
      <div class="mt-1"><label class="lbl">Token</label><input class="field mono" id="token" type="password" value="${esc(cfg.token)}" placeholder="github_pat_…" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"></div>
      <div class="grid two mt-2">
        <button class="btn ghost" data-act="save">Save & test</button>
        <button class="btn primary" data-act="sync" ${cfg.token ? '' : 'disabled'}>${icon.sync}<span>Sync now</span></button>
      </div>
      ${info.enabled && info.error ? `<div class="small mt-1" style="color:var(--clay)">Last sync failed: ${esc(info.error)}</div>` : ''}
      <div class="tiny faint mt-1" id="syncNote">${info.at ? `Last synced ${fmtWhen(info.at)}` : 'Not synced yet'}</div>
    </div>

    <div class="section-head"><h2 class="h3">Question banks</h2></div>
    <div class="list">
      <a class="list-item" href="#/import"><div class="grow"><div class="t">Import questions</div><div class="s">Add a JSON file to an existing domain or a new one</div></div>${icon.chev}</a>
      <a class="list-item" href="https://github.com/${esc(cfg.owner)}/${esc(cfg.repo)}/blob/${esc(cfg.branch)}/docs/QUESTION_FORMAT.md" target="_blank" rel="noopener"><div class="grow"><div class="t">Question format guide</div><div class="s">MCQ, multi-select, short answer, code, system design</div></div>${icon.chev}</a>
      <button class="list-item" data-act="reload"><div class="grow"><div class="t">Reload question banks</div><div class="s">${plural(store.state.domains.length, 'domain')} · ${store.state.domains.reduce((s, d) => s + d.totalQuestions, 0)} questions</div></div>${icon.sync.replace('<svg', '<svg class="chev"')}</button>
    </div>

    <div class="section-head"><h2 class="h3">Data</h2></div>
    <div class="list">
      <button class="list-item" data-act="export"><div class="grow"><div class="t">Export history</div><div class="s">Download every session as JSON</div></div>${icon.chev}</button>
      <button class="list-item" data-act="wipe"><div class="grow"><div class="t" style="color:var(--clay)">Clear this device</div><div class="s">Removes local history and the token. Synced data stays in GitHub.</div></div>${icon.chev}</button>
    </div>
    <p class="tiny faint mt-3" style="text-align:center">Grove · calm practice, steady growth 🌿</p>`;

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'save') {
      const next = { owner: $('#owner').value.trim(), repo: $('#repo').value.trim(), branch: $('#branch').value.trim() || 'main', token: $('#token').value.trim() };
      gh.saveGhConfig(next);
      if (!next.token) { toast('Saved. Sync is off without a token.', 'warn'); render(); return; }
      b.disabled = true; b.innerHTML = '<div class="spin"></div>';
      try {
        const v = await gh.verify(next);
        if (!v.canWrite) toast(`Connected to ${v.name}, but the token cannot write. Give it Contents: Read and write.`, 'bad', 5000);
        else { toast(`Connected to ${v.name}`); await store.sync(); await store.loadDomains(); }
      } catch (err) { toast(`Could not connect: ${err.detail || err.message}`, 'bad', 4500); }
      render();
    }
    if (act === 'sync') {
      b.disabled = true; b.innerHTML = '<div class="spin"></div>';
      try { await store.sync(); toast('All synced'); } catch (err) { toast(`Sync failed: ${err.detail || err.message}`, 'bad', 4500); }
      render();
    }
    if (act === 'reload') { await store.loadDomains(); toast('Question banks reloaded'); render(); }
    if (act === 'export') {
      const blob = new Blob([JSON.stringify(store.attempts(), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `grove-history-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    if (act === 'wipe') {
      const pending = store.syncInfo().pending;
      if (await confirmSheet({ title: 'Clear this device?', body: pending ? `<span class="pill bad">${pending} sessions are not synced and will be lost.</span>` : 'Your synced history stays safe in GitHub.', confirm: 'Clear', danger: true })) {
        Object.keys(localStorage).filter((k) => k.startsWith('grove.')).forEach((k) => localStorage.removeItem(k));
        toast('Device cleared'); await store.loadDomains(); go('/');
      }
    }
  });
}

// ======================================================================== Import
function viewImport(el) {
  let parsed = null;
  el.innerHTML = html`
    ${backBtn('#/settings', 'Settings')}
    <div class="header"><div><div class="eyebrow">Plant new seeds</div><h1 class="title mt-1">Import questions</h1>
      <div class="sub small">Drop a JSON file with a whole domain, one test, or a list of questions. Existing tests and questions with the same id are updated, new ones are added.</div></div></div>
    <label class="dropzone" id="drop">
      <input type="file" accept="application/json,.json" id="file" hidden>
      <div style="font-size:30px">📄</div><div class="mt-1"><b>Choose a JSON file</b></div><div class="tiny faint">or paste it below</div>
    </label>
    <textarea class="field code mt-2" id="paste" placeholder='{ "id": "my-domain", "name": "…", "tests": [ … ] }' style="min-height:140px"></textarea>
    <div id="preview" class="mt-2"></div>`;

  const preview = $('#preview', el);
  const parse = (text) => {
    preview.innerHTML = '';
    parsed = null;
    if (!text.trim()) return;
    let j;
    try { j = JSON.parse(text); } catch (e) { preview.innerHTML = `<div class="card" style="border-color:rgba(224,144,122,.4)"><b style="color:var(--clay)">Not valid JSON</b><div class="small muted mono mt-1">${esc(e.message)}</div></div>`; return; }
    let shape, incoming;
    if (Array.isArray(j)) { shape = 'questions'; incoming = { id: null, title: 'Imported set', questions: j }; }
    else if (j.tests) { shape = 'domain'; incoming = j; }
    else if (j.questions) { shape = 'test'; incoming = j; }
    else { preview.innerHTML = `<div class="card"><b style="color:var(--clay)">Unrecognised shape</b><div class="small muted mt-1">Expected an object with <span class="mono">tests</span>, an object with <span class="mono">questions</span>, or an array of questions.</div></div>`; return; }
    const tests = incoming.tests || [incoming];
    const nq = tests.reduce((s, t) => s + (t.questions || []).length, 0);
    const doms = store.state.domains;
    const match = shape === 'domain' && j.id && store.state.byId[j.id];
    parsed = { shape, incoming, j };
    preview.innerHTML = html`<div class="card">
      <div class="row between"><b>Found ${plural(tests.length, 'test')} · ${plural(nq, 'question')}</b><span class="pill info">${shape}</span></div>
      <div class="mt-2"><label class="lbl">Add to</label>
        <select class="field" id="target">
          ${doms.map((d) => `<option value="${esc(d.id)}" ${match && match.id === d.id ? 'selected' : ''}>${esc(d.icon)} ${esc(d.name)}</option>`).join('')}
          <option value="__new" ${!match && (shape === 'domain' || !doms.length) ? 'selected' : ''}>＋ New domain</option>
        </select></div>
      <div id="newFields" class="grid two mt-1">
        <div><label class="lbl">Name</label><input class="field" id="nname" value="${esc(j.name || '')}" placeholder="e.g. SQL"></div>
        <div><label class="lbl">Icon</label><input class="field" id="nicon" value="${esc(j.icon || '🌱')}" maxlength="4"></div>
      </div>
      ${shape === 'questions' ? `<div class="mt-1"><label class="lbl">Test name</label><input class="field" id="tname" value="Imported set"></div>` : ''}
      <button class="btn primary block mt-2" id="doImport">${icon.upload}<span>${gh.hasToken() ? 'Import & commit' : 'Import to this device'}</span></button>
      ${gh.hasToken() ? '' : '<div class="tiny faint mt-1">Add a GitHub token in Settings to commit banks to the repo for all devices.</div>'}
    </div>`;
    const toggle = () => $('#newFields', preview).classList.toggle('hide', $('#target', preview).value !== '__new');
    $('#target', preview).addEventListener('change', toggle);
    toggle();
    $('#doImport', preview).addEventListener('click', doImport);
  };

  async function doImport(e) {
    const btn = e.currentTarget;
    const target = $('#target', preview).value;
    let { incoming, shape } = parsed;
    incoming = JSON.parse(JSON.stringify(incoming));
    if (shape === 'questions') { incoming.title = $('#tname', preview).value || 'Imported set'; incoming.id = store.slug(incoming.title); }
    let existing = null, meta = {};
    if (target === '__new') {
      const name = $('#nname', preview).value.trim();
      if (!name) { toast('Give the new domain a name', 'warn'); return; }
      meta = { id: shape === 'domain' && incoming.id && !store.state.byId[incoming.id] ? incoming.id : store.slug(name), name, icon: $('#nicon', preview).value || '🌱' };
      if (store.state.byId[meta.id]) meta.id += '-' + store.uid().slice(-4);
      if (shape === 'domain') { incoming.name = name; incoming.icon = meta.icon; }
    } else existing = store.rawDomain(target);
    const { domain, summary } = store.mergeIntoDomain(existing, incoming, meta);
    if (target === '__new') { domain.id = meta.id; domain.name = meta.name; domain.icon = meta.icon; }
    btn.disabled = true; btn.innerHTML = '<div class="spin"></div>';
    try {
      const r = await store.saveDomain(domain);
      toast(`${summary.newQuestions} new, ${summary.updatedQuestions} updated${r.pushed ? ' · committed' : ''}`);
      go(`/d/${encodeURIComponent(domain.id)}`);
    } catch (err) {
      toast(`Saved here, but commit failed: ${err.detail || err.message}`, 'bad', 5000);
      go(`/d/${encodeURIComponent(domain.id)}`);
    }
  }

  const file = $('#file', el), drop = $('#drop', el);
  file.addEventListener('change', async () => { const f = file.files[0]; if (f) { const t = await f.text(); $('#paste', el).value = t; parse(t); } });
  $('#paste', el).addEventListener('input', (e) => parse(e.target.value));
  ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
  drop.addEventListener('drop', async (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { const t = await f.text(); $('#paste', el).value = t; parse(t); } });
}

function viewNotFound(el) {
  el.innerHTML = `<div class="empty"><div class="leaf">🍂</div><p>This path has grown over.</p><a class="btn ghost mt-2" href="#/">Back home</a></div>`;
}

// ======================================================================== Boot
async function boot() {
  initMock({ go, onCleanup, notFound: viewNotFound, attemptRow, activityCard });
  startScene();
  app.innerHTML = '<div class="center"><div class="spin"></div></div>';
  await store.loadDomains();
  window.addEventListener('hashchange', render);
  await render();
  // Pull history from other devices in the background.
  store.sync().catch((e) => console.warn('sync', e));
  let rerenderTimer;
  store.onChange((why) => {
    if (why === 'sync') return;
    const p = routePath();
    if (why === 'synced' && p === '/settings') { clearTimeout(rerenderTimer); rerenderTimer = setTimeout(() => { if (!document.querySelector('.sheet') && !document.activeElement?.matches('input')) render({ keepScroll: true }); }, 300); return; }
    if (p === '/' || /^\/d\/[^/]+$/.test(p)) { clearTimeout(rerenderTimer); rerenderTimer = setTimeout(() => { if (!document.querySelector('.sheet')) render({ keepScroll: true }); }, 600); }
  });
  window.addEventListener('online', () => store.scheduleSync(0));
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
