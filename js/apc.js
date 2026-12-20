// APC Written Assessment mocks: 2 papers x 60 questions (15 clinical cases of
// 4 questions each), 120 minutes per paper, one mark per question, no
// negative marking. Shares loading, sessions and history with mock.js.

import { md, esc } from './markdown.js';
import { $, $$, html, icon, backBtn, toast, sheet, confirmSheet, ring, animateIn, barRow, lineChart, confetti, fmtClock, fmtDur, fmtWhen, plural, scoreClass } from './ui.js';
import * as store from './store.js';
import * as gh from './github.js';

let H = null, M = null; // helpers from app.js, shared bits from mock.js
export function initApc(helpers, shared) { H = helpers; M = shared; }

const AREA = { musculoskeletal: '🦴 Musculoskeletal', neurological: '🧠 Neurological', cardiorespiratory: '🫁 Cardiorespiratory' };
const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
const areaName = (a) => AREA[a] || cap(a);
const paperKey = (p) => `p${p.paper_number}`;
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
const passOf = (d, m) => m?.scoring?.pass_threshold_percent ?? d.passPercent ?? 60;
const badge = (p, pass = 60) => `<div class="score-badge ${p >= pass ? 'hi' : p >= pass - 10 ? 'md' : 'lo'}">${Math.round(p)}%</div>`;

function allQuestions(paper) {
  const out = [];
  paper.cases.forEach((c, ci) => c.questions.forEach((q) => out.push({ q, c, ci })));
  return out;
}

export function mark(m, ans, plan) {
  const items = [];
  const raw = {};
  for (const p of m.papers) {
    const k = paperKey(p);
    if (!plan.includes(k)) continue;
    let n = 0;
    allQuestions(p).forEach(({ q, c }) => {
      const r = ans[q.question_id] || '';
      const st = !r ? 'skipped' : r === q.correct_option ? 'correct' : 'wrong';
      if (st === 'correct') n++;
      items.push({ q, c, p: k, r, st });
    });
    raw[k] = n;
  }
  return { items, raw };
}

// ======================================================================== Domain
export function apcDomainCard(d) {
  const list = store.liveAttempts(d.id).filter((a) => a.mode === 'mock');
  const best = list.length ? Math.max(...list.map((a) => a.percent)) : null;
  const done = new Set(list.map((a) => a.testId));
  const n = (d.mocks || []).length;
  return html`<a class="card link domain-card" href="#/d/${encodeURIComponent(d.id)}" style="--accent:${esc(d.color)}">
    <div class="row">
      <div class="icon">${esc(d.icon)}</div>
      <div style="flex:1;min-width:0"><div class="h3">${esc(d.name)}</div><div class="small faint">${plural(n, 'full mock')} · 2 papers × 60 questions</div></div>
      ${best != null ? badge(best, d.passPercent ?? 60) : icon.chev}
    </div>
    <div class="progress mt-2"><i style="width:${n ? Math.round((done.size / n) * 100) : 0}%"></i></div>
    <div class="meta"><span><b>${done.size}/${n}</b> mocks taken</span><span><b>${list.length}</b> attempts</span>${store.streak(d.id) ? `<span>🔥 <b>${store.streak(d.id)}</b> day streak</span>` : ''}</div>
  </a>`;
}

export function apcAttemptRow(a) {
  const d = store.state.byId[a.domainId];
  const parts = (a.sections || []).map((k) => `P${k.slice(1)} ${a.raw?.[k] ?? 0}/60`).join(' · ');
  return html`<a class="list-item" href="#/mr/${a.id}">
    ${badge(a.percent, a.passPercent ?? 60)}
    <div class="grow"><div class="t">${esc(a.title)}${a.sections.length < 2 ? ` <span class="faint">· Paper ${a.sections[0].slice(1)}</span>` : ''}</div>
      <div class="s">${d ? esc(d.icon) + ' ' : ''}${fmtWhen(a.finishedAt)} · ${parts} · ${fmtDur(a.durationSec)}${a.synced === false && gh.hasToken() ? ' · <span style="color:var(--amber)">not synced</span>' : ''}</div></div>
    ${icon.chev}</a>`;
}

function aggregate(list, key) {
  const agg = {};
  list.forEach((a) => a.questions.forEach((q) => {
    const k = q[key]; if (!k) return;
    const t = (agg[k] ||= { r: 0, n: 0 }); t.n++; if (q.st === 'correct') t.r++;
  }));
  return Object.entries(agg).map(([k, v]) => ({ k, pct: (v.r / v.n) * 100, v })).sort((x, y) => x.pct - y.pct);
}

export function viewApcDomain(el, d) {
  const all = store.liveAttempts(d.id);
  const list = all.filter((a) => a.mode === 'mock');
  const pass = d.passPercent ?? 60;
  const byMock = {};
  list.forEach((a) => (byMock[a.testId] ||= []).push(a));
  const full = list.filter((a) => a.sections.length === 2);
  const avgP = list.length ? Math.round(list.reduce((s, a) => s + a.percent, 0) / list.length) : null;
  const time = list.reduce((x, a) => x + (a.durationSec || 0), 0);
  const areas = aggregate(list, 'tp');
  const tags = aggregate(list, 'tag').filter((t) => t.v.n >= 3).slice(0, 12);

  el.innerHTML = html`
    ${backBtn('#/', 'Grove')}
    <div class="header"><div style="min-width:0">
      <div class="row"><span style="font-size:30px">${esc(d.icon)}</span><h1 class="title">${esc(d.name)}</h1></div>
      ${d.description ? `<div class="sub md small">${md(d.description)}</div>` : ''}
    </div></div>

    <div class="grid two stagger">
      <div class="stat"><div class="v">${list.length ? Math.round(Math.max(...list.map((a) => a.percent))) : '–'}<small>%</small></div><div class="l">best score</div></div>
      <div class="stat"><div class="v">${avgP ?? '–'}<small>%</small></div><div class="l">average · pass ≈ ${pass}%</div></div>
      <div class="stat"><div class="v">${full.filter((a) => a.percent >= pass).length}<small>/${full.length}</small></div><div class="l">full mocks passed</div></div>
      <div class="stat"><div class="v">${fmtDur(time).split(' ')[0]}</div><div class="l">time practised</div></div>
    </div>
    ${H.activityCard(d.id)}

    ${list.length >= 2 ? html`<div class="section-head"><h2 class="h3">Progress</h2><span class="small faint">score per attempt</span></div>
      <div class="card">${lineChart(list.slice().reverse().map((a) => a.percent).slice(-20))}</div>` : ''}

    ${areas.length ? html`<div class="section-head"><h2 class="h3">By clinical area</h2></div>
      <div class="card">${areas.map((t) => barRow(areaName(t.k), t.pct, `${Math.round(t.pct)}% · ${t.v.n}`)).join('')}</div>` : ''}
    ${tags.length ? html`<div class="section-head"><h2 class="h3">Weakest topics</h2><span class="small faint">3+ questions</span></div>
      <div class="card">${tags.map((t) => barRow(cap(t.k), t.pct, `${t.v.r}/${t.v.n}`)).join('')}</div>` : ''}

    <div class="section-head"><h2 class="h3">Mock exams</h2><span class="small faint">${plural((d.mocks || []).length, 'mock')}</span></div>
    <div class="list stagger">
      ${(d.mocks || []).map((m) => {
        const at = byMock[m.id] || [];
        const best = at.length ? Math.max(...at.map((a) => a.percent)) : null;
        return html`<a class="list-item" href="#/m/${encodeURIComponent(d.id)}/${encodeURIComponent(m.id)}">
          <div class="mock-num">${esc(m.number)}</div>
          <div class="grow"><div class="t">${esc(m.title)}</div><div class="s">2 papers · 120 questions${at.length ? ` · ${plural(at.length, 'attempt')}` : ''}</div></div>
          ${best != null ? badge(best, pass) : ''}${icon.chev}</a>`;
      }).join('')}
    </div>

    ${d.tests?.length ? html`<div class="section-head"><h2 class="h3">Short practice sets</h2></div>
      <div class="list">${d.tests.map((t) => html`<a class="list-item" href="#/d/${encodeURIComponent(d.id)}/t/${encodeURIComponent(t.id)}">
        <div class="grow"><div class="t">${esc(t.title)}</div><div class="s">${plural(t.questions.length, 'question')}${t.durationMinutes ? ` · ${t.durationMinutes} min` : ''}</div></div>${icon.chev}</a>`).join('')}</div>` : ''}

    ${all.length ? html`<div class="section-head"><h2 class="h3">Attempts</h2><a class="small" href="#/d/${encodeURIComponent(d.id)}/history">See all</a></div>
      <div class="list">${all.slice(0, 8).map((a) => H.attemptRow(a)).join('')}</div>` : ''}
  `;
}

// ======================================================================== Intro
export function viewApcIntro(el, d, m) {
  const past = store.liveAttempts(d.id).filter((a) => a.testId === m.mock_id);
  const plan = new Set(m.papers.map(paperKey));
  const areas = (p) => { const c = {}; p.cases.forEach((x) => (c[x.clinical_area] = (c[x.clinical_area] || 0) + 1)); return Object.entries(c).map(([k, v]) => `${v} ${k.slice(0, 5)}.`).join(' · '); };
  const draw = () => {
    el.innerHTML = html`
      ${backBtn(`#/d/${encodeURIComponent(d.id)}`, d.name)}
      <div class="header"><div><div class="eyebrow">APC Written Assessment</div><h1 class="display mt-1">Mock ${esc(m.mock_number)}</h1>
        <div class="small muted mt-1">${esc(m.difficulty_note || '')}</div></div></div>
      <div class="eyebrow mb-1">Papers <span class="faint" style="text-transform:none;letter-spacing:0">· tap to include or skip</span></div>
      <div class="list stagger">
        ${m.papers.map((p) => html`<button class="list-item sec-pick ${plan.has(paperKey(p)) ? 'on' : ''}" data-sec="${paperKey(p)}">
          <div class="sec-ic">📝</div>
          <div class="grow" style="text-align:left"><div class="t">Paper ${p.paper_number} <span class="faint small">· ${p.time_limit_minutes} min</span></div>
          <div class="s">${p.case_count} cases · ${p.question_count} questions · ${areas(p)}</div></div>
          <span class="tick">${icon.check}</span></button>`).join('')}
      </div>
      <p class="tiny faint mt-1">One mark per question, no negative marking. About 2 minutes per question. You can pause between papers.</p>
      <button class="btn primary block mt-2" data-act="start" ${plan.size ? '' : 'disabled'}>${icon.play}<span>${plan.size === 2 ? 'Start full mock (4 h)' : plan.size ? `Start Paper ${[...plan][0].slice(1)}` : 'Pick a paper'}</span></button>
      <div class="card tight mt-2 small muted">
        <div class="kv"><span>Pass mark</span><span>≈ ${passOf(d, m)}% (estimate)</span></div>
        <div class="kv"><span>Real exam</span><span>Rasch-scaled, pass = 500</span></div>
      </div>
      ${m.scoring?.pass_threshold_note ? `<p class="tiny faint mt-1">${esc(m.scoring.pass_threshold_note)}</p>` : ''}
      ${m.disclaimer ? `<p class="tiny faint">${esc(m.disclaimer)}</p>` : ''}
      ${past.length ? html`<div class="section-head"><h2 class="h3">Your attempts</h2></div><div class="list">${past.map(apcAttemptRow).join('')}</div>` : ''}`;
  };
  draw();
  el.addEventListener('click', async (e) => {
    const p = e.target.closest('[data-sec]');
    if (p) { plan.has(p.dataset.sec) ? plan.delete(p.dataset.sec) : plan.add(p.dataset.sec); draw(); return; }
    if (e.target.closest('[data-act="start"]')) {
      const cur = M.mockSession.get();
      if (cur) {
        const ok = await confirmSheet({ title: 'Replace the mock in progress?', body: `${esc(cur.title)} is unfinished. Starting this one discards it.`, confirm: 'Discard and start', danger: true });
        if (!ok) return;
      }
      M.mockSession.set({
        id: store.uid(), domainId: d.id, mockId: m.mock_id, engine: 'apc', title: `Mock ${m.mock_number}`,
        plan: m.papers.map(paperKey).filter((k) => plan.has(k)), idx: 0, stage: 'ready', startedAt: Date.now(),
        sec: {}, ans: {}, flags: {}, secTime: {},
      });
      H.go('/mock');
    }
  });
}

// ======================================================================== Run
export function runApc(el, d, m, s) {
  const save = () => M.mockSession.set(s);
  let local = [];
  const clearLocal = () => { local.forEach((f) => { try { f(); } catch {} }); local = []; };
  H.onCleanup(clearLocal);
  const key = () => s.plan[s.idx];
  const paper = () => m.papers.find((p) => paperKey(p) === key());

  const top = (label, right = '') => html`<div class="runner-top">
    <div class="row">
      <button class="icon-btn" data-act="exit" aria-label="Pause or exit">${icon.x}</button>
      <div class="spacer"></div>
      <div class="timer" id="timer">${icon.clock}<span id="clock">--:--</span></div>
      <div class="spacer"></div>
      ${right}
    </div>
    <div class="row between mt-1"><div class="qcount" id="qcount">${label}</div><div class="tiny faint">Mock ${esc(m.mock_number)} · ${s.idx + 1}/${s.plan.length}</div></div>
    <div class="progress mt-1"><i id="prog" style="width:0"></i></div>
  </div>`;

  const recordTime = () => { const cur = s.sec[key()]; if (cur?.startedAt) s.secTime[key()] = (s.secTime[key()] || 0) + (Date.now() - cur.startedAt) / 1000; };

  function finishPaper() {
    clearLocal(); recordTime();
    s.idx++; s.stage = 'ready'; save();
    if (s.idx >= s.plan.length) return finalize(s.plan);
    draw();
  }

  function finalize(done) {
    clearLocal();
    if (!done.length) { M.mockSession.clear(); H.go(`/d/${encodeURIComponent(d.id)}`); return; }
    const { items, raw } = mark(m, s.ans, done);
    const score = items.filter((x) => x.st === 'correct').length;
    const a = {
      id: s.id, domainId: d.id, testId: m.mock_id, title: `Mock ${m.mock_number}`, mode: 'mock', engine: 'apc',
      sections: done, startedAt: s.startedAt, finishedAt: Date.now(), durationSec: Math.round(Object.values(s.secTime).reduce((x, y) => x + y, 0)),
      secTime: s.secTime, raw, score, maxScore: items.length, percent: pct(score, items.length), passPercent: passOf(d, m),
      flags: Object.keys(s.flags || {}).filter((k) => s.flags[k]),
      counts: { correct: score, wrong: items.filter((x) => x.st === 'wrong').length, skipped: items.filter((x) => x.st === 'skipped').length },
      questions: items.map((x) => ({ testId: m.mock_id, qid: x.q.question_id, sec: x.p.toUpperCase(), tp: x.c.clinical_area, tag: x.q.topic_tags?.[0], r: x.r, st: x.st, sc: x.st === 'correct' ? 1 : 0, mx: 1, t: 0 })),
    };
    store.saveAttempt(a);
    M.mockSession.clear();
    H.go(`/mr/${a.id}`);
  }

  async function exitSheet() {
    const sh = sheet(html`
      <h3 class="title" style="font-size:22px">Pause the mock?</h3>
      <p class="muted small mt-1">Pausing stops the clock and keeps your answers on this device.</p>
      <button class="btn primary block mt-2" data-x="pause">Pause and leave</button>
      ${s.stage === 'active' ? `<button class="btn ghost block mt-1" data-x="finish">Finish Paper ${key().slice(1)} now</button>` : ''}
      <button class="btn ghost block mt-1" data-x="end">End the mock and see results</button>
      <button class="btn danger block mt-1" data-x="discard">Discard this attempt</button>
      <button class="btn ghost block mt-1" data-x="stay">Keep going</button>`);
    sh.el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-x]'); if (!b) return;
      sh.close();
      const x = b.dataset.x;
      if (x === 'pause') {
        const cur = s.sec[key()];
        if (cur?.endsAt) cur.endsAtLeft = Math.max(0, cur.endsAt - Date.now());
        s.paused = true; save();
        H.go(`/m/${encodeURIComponent(d.id)}/${encodeURIComponent(m.mock_id)}`);
      }
      if (x === 'finish') finishPaper();
      if (x === 'end') {
        const ok = await confirmSheet({ title: 'End the mock now?', body: 'Papers you have not started are left out. Unanswered questions score zero.', confirm: 'End and mark' });
        if (ok) { if (s.stage === 'active') recordTime(); finalize(s.plan.slice(0, s.idx + (s.stage === 'active' ? 1 : 0))); }
      }
      if (x === 'discard') {
        const ok = await confirmSheet({ title: 'Discard this attempt?', body: 'All answers in this mock are deleted.', confirm: 'Discard', danger: true });
        if (ok) { M.mockSession.clear(); H.go(`/d/${encodeURIComponent(d.id)}`); }
      }
    });
  }

  function drawReady() {
    const p = paper();
    el.innerHTML = html`${top(`📝 Paper ${p.paper_number}`)}
      <div class="card mt-2 ready">
        <div class="eyebrow">Paper ${s.idx + 1} of ${s.plan.length}</div>
        <h1 class="display mt-1">📝 Paper ${p.paper_number}</h1>
        <div class="small muted mt-1">${p.time_limit_minutes} minutes · ${p.case_count} cases · ${p.question_count} questions</div>
        <p class="small mt-2">Each case has four questions. Choose the <b>most appropriate</b> answer as the treating physiotherapist. Flag anything to revisit; you can move freely between cases until time runs out.</p>
      </div>
      <button class="btn primary block mt-2" data-act="begin">${icon.play}<span>Start Paper ${p.paper_number}</span></button>`;
    $('#clock', el).textContent = `${p.time_limit_minutes}:00`;
    $('#timer', el).classList.add('free');
    $('#prog', el).style.width = `${(s.idx / s.plan.length) * 100}%`;
  }

  function drawPaper() {
    const p = paper();
    const st = (s.sec[key()] ||= { startedAt: Date.now(), endsAt: Date.now() + p.time_limit_minutes * 60000, ci: 0 });
    s.flags ||= {};
    save();
    const qs = allQuestions(p);
    el.innerHTML = html`${top(`📝 Paper ${p.paper_number}`, `<button class="icon-btn" data-act="grid" aria-label="All questions">${icon.grid}</button>`)}
      <div id="case" class="mt-2"></div>`;
    const box = $('#case', el);
    const counts = () => {
      const n = qs.filter(({ q }) => s.ans[q.question_id]).length;
      $('#prog', el).style.width = `${(n / qs.length) * 100}%`;
      $('#qcount', el).innerHTML = `📝 Paper ${p.paper_number} · <b>${n}</b>/${qs.length} answered`;
    };
    const drawCase = () => {
      const c = p.cases[st.ci];
      box.innerHTML = html`<div class="row between"><div class="eyebrow">Case ${st.ci + 1} of ${p.cases.length}</div><div class="tiny faint">${esc(areaName(c.clinical_area))}</div></div>
        <div class="card mt-1 vignette"><div class="h3">${esc(c.title)}</div><div class="md mt-1">${md(c.vignette)}</div></div>
        ${c.questions.map((q) => {
          const v = s.ans[q.question_id];
          const n = q.exam_question_number ?? q.question_number;
          return html`<div class="grp apc-q" id="q-${esc(q.question_id)}">
            <div class="row between"><span class="qr" style="color:var(--sky);font-weight:700;font-size:12px;letter-spacing:.12em">QUESTION ${n}</span>
              <button class="flag-btn ${s.flags[q.question_id] ? 'on' : ''}" data-flag="${esc(q.question_id)}" aria-label="Flag">${icon.flag}</button></div>
            ${q.lead_in ? `<div class="small muted mt-1">${esc(q.lead_in)}</div>` : ''}
            <div class="qp mt-1"><b>${esc(q.stem)}</b></div>
            <div class="options mt-1">${q.options.map((o) => `<button class="option ${v === o.key ? 'on' : ''}" data-q="${esc(q.question_id)}" data-v="${esc(o.key)}"><span class="key">${esc(o.key)}</span><span>${esc(o.text)}</span></button>`).join('')}</div>
          </div>`;
        }).join('')}
        <div class="row mt-2" style="gap:8px">
          <button class="btn ghost" data-act="prev" ${st.ci === 0 ? 'disabled' : ''}>${icon.left}<span>Case ${st.ci}</span></button>
          <div class="spacer"></div>
          ${st.ci < p.cases.length - 1 ? `<button class="btn primary" data-act="nextc"><span>Case ${st.ci + 2}</span>${icon.right}</button>` : `<button class="btn primary" data-act="finish">Finish paper</button>`}
        </div>`;
      counts();
    };
    box.addEventListener('click', (e) => {
      const o = e.target.closest('[data-q][data-v]');
      if (o) {
        s.ans[o.dataset.q] = s.ans[o.dataset.q] === o.dataset.v ? '' : o.dataset.v;
        $$(`[data-q="${CSS.escape(o.dataset.q)}"]`, box).forEach((x) => x.classList.toggle('on', x.dataset.v === s.ans[o.dataset.q]));
        save(); counts(); return;
      }
      const f = e.target.closest('[data-flag]');
      if (f) { s.flags[f.dataset.flag] = !s.flags[f.dataset.flag]; f.classList.toggle('on', !!s.flags[f.dataset.flag]); save(); return; }
      const b = e.target.closest('[data-act]');
      if (b?.dataset.act === 'prev') { st.ci--; save(); drawCase(); window.scrollTo(0, 0); }
      if (b?.dataset.act === 'nextc') { st.ci++; save(); drawCase(); window.scrollTo(0, 0); }
    });
    drawCase();
    showGrid = () => {
      const sh = sheet(html`<h3 class="title" style="font-size:22px">Paper ${p.paper_number}</h3>
        <div class="tiny faint mt-1">Answered · <span style="color:var(--lilac)">flagged</span> · tap to jump</div>
        <div class="nav-grid mt-2">${qs.map(({ q, ci }) => {
          const n = q.exam_question_number ?? q.question_number;
          return `<button class="nav-cell ${s.ans[q.question_id] ? 'answered' : ''} ${s.flags[q.question_id] ? 'flagged' : ''} ${ci === st.ci ? 'current' : ''}" data-ci="${ci}" data-qid="${esc(q.question_id)}">${n}</button>`;
        }).join('')}</div>`);
      sh.el.addEventListener('click', (e) => {
        const c = e.target.closest('[data-ci]'); if (!c) return;
        sh.close(); st.ci = +c.dataset.ci; save(); drawCase();
        setTimeout(() => document.getElementById(`q-${c.dataset.qid}`)?.scrollIntoView({ block: 'center' }), 60);
      });
    };
    const tick = () => {
      const c = $('#clock', el), t = $('#timer', el);
      if (!c) return;
      const left = (st.endsAt - Date.now()) / 1000;
      c.textContent = fmtClock(left);
      t.classList.toggle('warn', left <= 600 && left > 120);
      t.classList.toggle('crit', left <= 120);
      if (left <= 0) { clearInterval(iv); toast("Time's up"); finishPaper(); }
    };
    const iv = setInterval(tick, 500);
    local.push(() => clearInterval(iv));
    tick();
  }
  let showGrid = () => {};

  function draw() {
    clearLocal();
    window.scrollTo(0, 0);
    if (s.stage === 'ready') drawReady(); else drawPaper();
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'exit') return exitSheet();
    if (act === 'grid') return showGrid();
    if (act === 'begin') { s.stage = 'active'; save(); draw(); }
    if (act === 'finish') {
      const p = paper();
      const missing = allQuestions(p).filter(({ q }) => !s.ans[q.question_id]).length;
      const flagged = allQuestions(p).filter(({ q }) => s.flags?.[q.question_id]).length;
      const ok = await confirmSheet({
        title: `Finish Paper ${p.paper_number}?`,
        body: [missing && `${plural(missing, 'question')} unanswered.`, flagged && `${plural(flagged, 'question')} flagged.`, "You can't come back to this paper."].filter(Boolean).join(' '),
        confirm: 'Finish paper',
      });
      if (ok) finishPaper();
    }
  });

  draw();
}

// ======================================================================== Result
export function viewApcResult(el, d, m, a) {
  const res = {};
  a.questions.forEach((q) => (res[q.qid] = q));
  const pass = a.passPercent ?? passOf(d, m);
  const passed = a.percent >= pass;
  const flagged = new Set(a.flags || []);
  const open = d.openQuestions || {};
  let filter = 'all';
  const areas = aggregate([a], 'tp');
  const tags = aggregate([a], 'tag').slice(0, 8);

  const review = () => m.papers.filter((p) => a.sections.includes(paperKey(p))).map((p) => html`
    <div class="eyebrow mt-3">Paper ${p.paper_number} · ${a.raw?.[paperKey(p)] ?? 0}/${p.question_count}</div>
    ${p.cases.map((c) => {
      const qs = c.questions.filter((q) => {
        const r = res[q.question_id] || {};
        return filter === 'all' || (filter === 'missed' && r.st !== 'correct') || (filter === 'flagged' && flagged.has(q.question_id));
      });
      if (!qs.length) return '';
      const got = c.questions.filter((q) => res[q.question_id]?.st === 'correct').length;
      return html`<div class="grp rv">
        <div class="row between"><div class="h3">${esc(c.title)}</div><span class="small ${got === 4 ? 'correct' : got >= 2 ? '' : 'wrong'}">${got}/4</span></div>
        <div class="tiny faint">${esc(areaName(c.clinical_area))} · ${esc(cap(c.lifespan))} · ${esc(cap(c.setting))}</div>
        <details class="rv-more"><summary>Case</summary><div class="md small mt-1">${md(c.vignette)}</div></details>
        ${qs.map((q) => {
          const r = res[q.question_id] || {};
          const st = r.st || 'skipped';
          const mine = q.options.find((o) => o.key === r.r);
          const right = q.options.find((o) => o.key === q.correct_option);
          return html`<div class="rv-item ${st}">
            <div class="row" style="align-items:flex-start;gap:10px"><span class="qn ${st}">${q.exam_question_number ?? q.question_number}</span><div class="grow">
              <div class="qp">${esc(q.stem)}${flagged.has(q.question_id) ? ' <span class="pill flag" style="padding:1px 8px">flagged</span>' : ''}</div>
              <div class="rv-ans small"><span>You: <b class="${st}">${mine ? `${esc(mine.key)} · ${esc(mine.text)}` : 'no answer'}</b></span>
                ${st !== 'correct' ? `<span>Answer: <b class="correct">${esc(right.key)} · ${esc(right.text)}</b></span>` : ''}</div>
              ${open[q.question_id] ? `<div class="small mt-1" style="color:var(--amber)">⚠ Answer still under review: ${esc(open[q.question_id])}</div>` : ''}
              <div class="small muted mt-1">${esc(q.short_explanation || '')}</div>
              <details class="rv-more"><summary>Explanation and every option</summary><div class="small">
                ${q.expert_explanation ? `<p>${esc(q.expert_explanation)}</p>` : ''}
                ${q.options.map((o) => `<p><b class="${o.is_correct ? 'correct' : o.key === r.r ? 'wrong' : ''}">${esc(o.key)}${o.is_correct ? ' ✓' : ''}</b> ${esc(o.text)}<br><span class="faint">${esc(o.explanation || '')}</span></p>`).join('')}
                ${q.key_learning_point ? `<p><b>Take away:</b> ${esc(q.key_learning_point)}</p>` : ''}
              </div></details>
            </div></div></div>`;
        }).join('')}
        ${c.expert_case_explanation || c.references?.length ? `<details class="rv-more"><summary>Case notes and references</summary><div class="small">
          ${c.expert_case_explanation ? `<p>${esc(c.expert_case_explanation)}</p>` : ''}
          ${c.references?.length ? `<ul>${c.references.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div></details>` : ''}
      </div>`;
    }).join('')}`).join('');

  el.innerHTML = html`
    ${backBtn(`#/d/${encodeURIComponent(d.id)}`, d.name)}
    <div class="header"><div><div class="eyebrow">${fmtWhen(a.finishedAt)} · ${fmtDur(a.durationSec)}</div><h1 class="display mt-1">${esc(a.title)}</h1></div></div>
    <div class="center-text mt-2">
      ${ring(a.percent / 100, { size: 190, big: `<div class="big"><span data-count="${a.percent}">0</span><span style="font-size:22px;color:var(--text-2)">%</span></div>`, cap: `${a.score} / ${a.maxScore} correct` })}
      <div class="mt-1"><span class="pill ${passed ? 'good' : 'bad'}">${passed ? 'Above' : 'Below'} the ≈${pass}% pass estimate</span></div>
    </div>
    <div class="grid two mt-2 stagger">
      ${a.sections.map((k) => `<div class="stat"><div class="l">Paper ${k.slice(1)}</div><div class="v">${a.raw?.[k] ?? 0}<small>/60</small></div><div class="l">${pct(a.raw?.[k] ?? 0, 60)}% · ${fmtDur(a.secTime?.[k] || 0)}</div></div>`).join('')}
    </div>
    <div class="card mt-2"><div class="eyebrow mb-1">By clinical area</div>${areas.map((t) => barRow(areaName(t.k), t.pct, `${t.v.r}/${t.v.n}`)).join('')}</div>
    ${tags.length ? `<div class="card mt-2"><div class="eyebrow mb-1">Weakest topics this time</div>${tags.map((t) => barRow(cap(t.k), t.pct, `${t.v.r}/${t.v.n}`)).join('')}</div>` : ''}
    <div class="row between mt-3"><div class="h3">Answer key</div>
      <div class="chips" data-g="filter"><button class="chip on" data-v="all">All</button><button class="chip" data-v="missed">Missed</button>${flagged.size ? `<button class="chip" data-v="flagged">Flagged</button>` : ''}</div></div>
    <div id="rv">${review()}</div>
    <div class="row mt-3" style="gap:8px">
      <a class="btn ghost grow" href="#/m/${encodeURIComponent(d.id)}/${encodeURIComponent(m.mock_id)}">Retake</a>
      <button class="btn danger" data-act="del">Delete</button>
    </div>`;
  animateIn(el);
  if (Date.now() - a.finishedAt < 8000 && passed) confetti();

  el.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-g="filter"] .chip');
    if (f) { filter = f.dataset.v; $$('[data-g="filter"] .chip', el).forEach((x) => x.classList.toggle('on', x === f)); $('#rv', el).innerHTML = review(); return; }
    if (e.target.closest('[data-act="del"]')) {
      const ok = await confirmSheet({ title: 'Delete this attempt?', body: 'It is removed from your history on every device.', confirm: 'Delete', danger: true });
      if (ok) { store.deleteAttempt(a.id); toast('Attempt deleted'); H.go(`/d/${encodeURIComponent(d.id)}`); }
    }
  });
}
