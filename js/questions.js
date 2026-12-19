// Question types: normalisation, grading and rendering.
//
// Supported `type`s:
//   mcq        single correct option          (auto-graded)
//   multi      several correct options        (auto-graded, all-or-nothing)
//   truefalse  shorthand for a 2-option mcq   (auto-graded)
//   short      typed answer / number          (auto-graded against `accept`)
//   code       write code (SQL, Rust, DSA…)   (self-graded against reference + rubric)
//   essay      long answer / system design    (self-graded against model answer + rubric)
// Unknown types fall back to `essay` so new content never breaks the app.

import { md, esc } from './markdown.js';
import { icon } from './ui.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const AUTO = new Set(['mcq', 'multi', 'truefalse', 'short']);
export const TYPE_LABEL = { mcq: 'Single choice', multi: 'Multiple choice', truefalse: 'True / False', short: 'Short answer', code: 'Code', essay: 'Written' };

function toIndex(a, options) {
  if (typeof a === 'number') return a;
  if (typeof a === 'string') {
    const s = a.trim();
    const k = options.findIndex((o) => o.key != null && String(o.key).toUpperCase() === s.toUpperCase());
    if (k >= 0) return k;
    if (/^[A-Z]$/i.test(s)) return LETTERS.indexOf(s.toUpperCase());
    if (/^\d+$/.test(s)) return +s;
    const i = options.findIndex((o) => o.text.trim().toLowerCase() === s.toLowerCase());
    if (i >= 0) return i;
  }
  return -1;
}

export function normalizeQuestion(raw, idx = 0) {
  const q = { ...raw };
  q.id = String(q.id ?? q.question_id ?? `q${idx + 1}`);
  q.prompt = q.prompt ?? q.question ?? q.stem ?? q.question_text ?? q.text ?? '';
  q.marks = Number(q.marks ?? q.points ?? 1) || 1;
  // Mock-exam style questions (APC / IELTS JSON): short + expert explanation, trap, key point.
  const extra = [q.short_explanation, q.expert_explanation, q.trap && `**Trap:** ${q.trap}`, q.key_learning_point && `**Take away:** ${q.key_learning_point}`].filter(Boolean).join('\n\n');
  q.explanation = q.explanation ?? q.solution ?? extra ?? '';
  q.topic = q.topic ?? q.category ?? q.domain ?? (Array.isArray(q.topic_tags) ? q.topic_tags[0] : null) ?? 'General';
  if (q.answer == null && q.correct_option != null) q.answer = q.correct_option;
  if (q.answer == null && Array.isArray(q.options) && q.options.some((o) => o && o.is_correct)) {
    const c = q.options.map((o, i) => (o.is_correct ? i : -1)).filter((i) => i >= 0);
    q.answer = c.length > 1 ? c : c[0];
  }
  let type = (q.type || '').toLowerCase();
  if (type === 'tf' || type === 'boolean') type = 'truefalse';
  if (type === 'design' || type === 'system-design' || type === 'long' || type === 'text') type = 'essay';
  if (type === 'sql' || type === 'dsa' || type === 'rust') { q.language = q.language || type; type = 'code'; }
  if (type === 'numeric' || type === 'fill') type = 'short';

  if (type === 'truefalse') {
    q.options = [{ text: 'True' }, { text: 'False' }];
    const a = q.answer;
    q.answer = a === true || /^(t|true|a)$/i.test(String(a)) ? 0 : 1;
    type = 'mcq';
    q.wasTF = true;
  }
  if (Array.isArray(q.options)) {
    q.options = q.options.map((o) => (typeof o === 'string' ? { text: o } : { text: o.text ?? o.label ?? '', why: o.why ?? o.explanation, key: o.key }));
  }
  if (!type) type = q.options ? (Array.isArray(q.answer) ? 'multi' : 'mcq') : q.reference || q.starter ? 'code' : q.accept || q.answer != null ? 'short' : 'essay';
  if (type === 'mcq' && Array.isArray(q.answer) && q.answer.length > 1) type = 'multi';
  if (type === 'mcq') q.answer = toIndex(Array.isArray(q.answer) ? q.answer[0] : q.answer, q.options || []);
  if (type === 'multi') q.answer = (Array.isArray(q.answer) ? q.answer : [q.answer]).map((a) => toIndex(a, q.options || [])).sort();
  if (type === 'short') {
    const acc = q.accept ?? q.answer;
    q.accept = (Array.isArray(acc) ? acc : [acc]).filter((x) => x != null).map(String);
  }
  if (!['mcq', 'multi', 'short', 'code', 'essay'].includes(type)) type = 'essay';
  if (type === 'code' || type === 'essay') {
    q.reference = q.reference ?? q.modelAnswer ?? q.answer ?? '';
    q.rubric = Array.isArray(q.rubric) ? q.rubric : [];
  }
  q.type = type;
  return q;
}

export function normalizeTest(raw, domain) {
  const t = { ...raw };
  t.id = String(t.id ?? t.mock_id ?? t.test_id);
  t.title = t.title || t.name || t.id;
  if (t.durationMinutes == null && t.time_limit_minutes != null) t.durationMinutes = t.time_limit_minutes;
  // Cases that carry their own questions (mock-exam JSON): flatten them.
  if (Array.isArray(t.cases)) {
    t.cases = t.cases.map((c, i) => ({ ...c, id: String(c.id ?? c.case_id ?? `case-${i + 1}`), title: c.title ?? c.case_title ?? `Case ${i + 1}`, text: c.text ?? c.stem ?? c.scenario ?? c.vignette ?? c.case_text ?? '' }));
    if (!(t.questions || []).length) t.questions = t.cases.flatMap((c) => (c.questions || []).map((q) => ({ ...q, case: c.id })));
  }
  t.durationMinutes = Number(t.durationMinutes ?? t.duration ?? domain?.defaults?.durationMinutes ?? 0) || 0;
  t.negativeMarking = Number(t.negativeMarking ?? domain?.defaults?.negativeMarking ?? 0) || 0;
  t.passPercent = t.passPercent ?? domain?.defaults?.passPercent ?? null;
  const cases = {};
  (t.cases || []).forEach((c) => (cases[c.id] = c));
  t.caseMap = cases;
  t.questions = (t.questions || []).map((q, i) => {
    const nq = normalizeQuestion(q, i);
    // Allow inline case objects on questions too.
    if (nq.case && typeof nq.case === 'object') { cases[nq.case.id || `case-${i}`] = nq.case; nq.case = nq.case.id || `case-${i}`; }
    return nq;
  });
  return t;
}

// ---------- Grading ----------
function normText(s) { return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.。]$/, ''); }

export function isAnswered(q, r) {
  if (r == null) return false;
  if (Array.isArray(r)) return r.length > 0;
  if (typeof r === 'string') return r.trim().length > 0;
  return true;
}

/** Returns { status: correct|wrong|partial|skipped|pending, score, max } */
export function grade(q, response, selfScore, negative = 0) {
  const max = q.marks;
  if (!isAnswered(q, response)) {
    if ((q.type === 'code' || q.type === 'essay') && selfScore != null) return selfResult(max, selfScore);
    return { status: 'skipped', score: 0, max };
  }
  const neg = q.negative ?? negative;
  if (q.type === 'mcq') return response === q.answer ? { status: 'correct', score: max, max } : { status: 'wrong', score: -neg, max };
  if (q.type === 'multi') {
    const r = [...response].sort();
    const ok = r.length === q.answer.length && r.every((v, i) => v === q.answer[i]);
    return ok ? { status: 'correct', score: max, max } : { status: 'wrong', score: -neg, max };
  }
  if (q.type === 'short') {
    const r = normText(response);
    const ok = q.accept.some((a) => {
      if (q.tolerance != null && !isNaN(+a) && !isNaN(+r)) return Math.abs(+a - +r) <= +q.tolerance;
      if (q.caseSensitive) return String(response).trim() === a.trim();
      return normText(a) === r;
    });
    return ok ? { status: 'correct', score: max, max } : { status: 'wrong', score: -neg, max };
  }
  if (selfScore == null) return { status: 'pending', score: 0, max };
  return selfResult(max, selfScore);
}
function selfResult(max, s) {
  return { status: s >= 1 ? 'correct' : s > 0 ? 'partial' : 'wrong', score: max * s, max };
}

// ---------- Rendering ----------
export function caseBlock(test, q, open = true) {
  if (!q.case || !test.caseMap?.[q.case]) return '';
  const c = test.caseMap[q.case];
  return `<details class="case-box" ${open ? 'open' : ''}>
    <summary>${icon.info.replace('<svg', '<svg style="width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2"')}<span>${esc(c.title || 'Case')}</span>${icon.chev}</summary>
    <div class="case-body md">${md(c.text || c.body || '')}</div>
  </details>`;
}

export function metaPills(q) {
  const bits = [];
  if (q.topic && q.topic !== 'General') bits.push(`<span class="pill">${esc(q.topic)}</span>`);
  if (q.type !== 'mcq') bits.push(`<span class="pill info">${TYPE_LABEL[q.type]}${q.language ? ' · ' + esc(q.language) : ''}</span>`);
  if (q.difficulty) bits.push(`<span class="pill ${q.difficulty === 'hard' ? 'warn' : ''}">${esc(q.difficulty)}</span>`);
  if (q.marks !== 1) bits.push(`<span class="pill">${q.marks} marks</span>`);
  return bits.length ? `<div class="q-meta">${bits.join('')}</div>` : '';
}

/** Interactive input for the runner. `order` = display order of option indices. */
export function renderInput(q, response, { order, locked = false } = {}) {
  if (q.type === 'mcq' || q.type === 'multi') {
    const ord = order || q.options.map((_, i) => i);
    const multi = q.type === 'multi';
    const sel = multi ? new Set(response || []) : new Set(response != null ? [response] : []);
    return `${multi ? '<div class="q-hint">Select all that apply</div>' : ''}<div class="options" role="${multi ? 'group' : 'radiogroup'}">${ord.map((oi, pos) => {
      const o = q.options[oi];
      const on = sel.has(oi);
      return `<button class="option ${multi ? 'multi' : ''} ${on ? 'selected' : ''}" data-opt="${oi}" role="${multi ? 'checkbox' : 'radio'}" aria-checked="${on}" ${locked ? 'disabled' : ''}>
        <span class="key">${LETTERS[pos]}</span><span class="txt md">${md(o.text)}</span></button>`;
    }).join('')}</div>`;
  }
  if (q.type === 'short') {
    return `<input class="field" data-input="short" type="text" inputmode="${q.tolerance != null ? 'decimal' : 'text'}" autocomplete="off" autocapitalize="off" spellcheck="false"
      placeholder="Type your answer" value="${esc(response || '')}" ${locked ? 'disabled' : ''}>`;
  }
  if (q.type === 'code') {
    return `<label class="lbl">${esc(q.language || 'Code')}</label>
      <textarea class="field code" data-input="code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" ${locked ? 'disabled' : ''}>${esc(response ?? q.starter ?? '')}</textarea>`;
  }
  return `<textarea class="field" data-input="essay" placeholder="${q.type === 'essay' ? 'Write your answer. Outline, trade-offs, diagrams in words…' : ''}" ${locked ? 'disabled' : ''}>${esc(response || '')}</textarea>`;
}

const LETTER = (order, oi) => LETTERS[(order || []).indexOf(oi) >= 0 ? order.indexOf(oi) : oi];

/** Read-only answer review block for one question (results page / practice reveal). */
export function renderReview(q, response, result, { order, selfScore, rubricChecks = [], showSelf = true } = {}) {
  let body = '';
  if (q.type === 'mcq' || q.type === 'multi') {
    const ord = order || q.options.map((_, i) => i);
    const correct = new Set(q.type === 'multi' ? q.answer : [q.answer]);
    const mine = new Set(Array.isArray(response) ? response : response != null ? [response] : []);
    body = `<div class="options">${ord.map((oi, pos) => {
      const o = q.options[oi];
      const isC = correct.has(oi), isM = mine.has(oi);
      const cls = isC ? 'correct' : isM ? 'wrong' : 'dim';
      const tag = isC && isM ? '<span class="pill good" style="margin-left:auto">Your answer</span>' : isM ? '<span class="pill bad" style="margin-left:auto">Your answer</span>' : '';
      return `<div class="option ${cls}" style="flex-wrap:wrap"><span class="key">${LETTERS[pos]}</span><span class="txt md">${md(o.text)}</span>${tag}
        ${o.why ? `<div class="md small muted" style="flex-basis:100%;padding-left:44px">${md(o.why)}</div>` : ''}</div>`;
    }).join('')}</div>`;
  } else if (q.type === 'short') {
    body = `<div class="answer-block"><div class="eyebrow">Your answer</div>${isAnsweredStr(response) ? esc(response) : '<span class="faint">No answer</span>'}</div>
      <div class="answer-block"><div class="eyebrow" style="color:var(--moss)">Accepted</div>${q.accept.map(esc).join(' · ')}</div>`;
  } else {
    const lang = q.language || '';
    const mine = isAnsweredStr(response) ? (q.type === 'code' ? md('```' + lang + '\n' + response + '\n```') : md(response)) : '<span class="faint">No answer</span>';
    const ref = q.reference ? (q.type === 'code' && !/```/.test(q.reference) ? md('```' + lang + '\n' + q.reference + '\n```') : md(q.reference)) : '';
    body = `<div class="answer-block"><div class="eyebrow">Your answer</div><div class="md">${mine}</div></div>
      ${ref ? `<div class="answer-block"><div class="eyebrow" style="color:var(--moss)">${q.type === 'code' ? 'Reference solution' : 'Model answer'}</div><div class="md">${ref}</div></div>` : ''}
      ${q.rubric.length ? `<div class="answer-block"><div class="eyebrow">Rubric · tick what you covered</div><ul class="rubric">${q.rubric.map((r, i) => `
        <li><button class="check ${rubricChecks.includes(i) ? 'on' : ''}" data-rubric="${i}" aria-label="Covered">${icon.check}</button><span class="md">${md(typeof r === 'string' ? r : r.text)}</span></li>`).join('')}</ul></div>` : ''}
      ${showSelf ? `<div class="mt-2"><div class="eyebrow mb-1">How did you do?</div>
        <div class="seg" data-self="${esc(q.id)}">
          <button data-v="0" class="${selfScore === 0 ? 'on' : ''}">Missed</button>
          <button data-v="0.5" class="${selfScore === 0.5 ? 'on' : ''}">Partly</button>
          <button data-v="1" class="${selfScore === 1 ? 'on' : ''}">Nailed it</button>
        </div></div>` : ''}`;
  }
  const ex = q.explanation ? `<div class="explain"><div class="eyebrow">Explanation</div><div class="body md">${md(q.explanation)}</div>
    ${q.reference && (q.type === 'mcq' || q.type === 'multi') ? `<div class="small faint mt-1">${esc(q.reference)}</div>` : ''}</div>` : '';
  return body + ex;
}
function isAnsweredStr(r) { return r != null && String(r).trim().length > 0; }

export function verdictBlock(result) {
  if (result.status === 'correct') return `<div class="verdict good">${icon.check}<span>Correct</span></div>`;
  if (result.status === 'partial') return `<div class="verdict neutral">${icon.check}<span>Partly right</span></div>`;
  if (result.status === 'wrong') return `<div class="verdict bad">${icon.x}<span>Not quite</span></div>`;
  if (result.status === 'pending') return `<div class="verdict neutral">${icon.info.replace('<svg', '<svg')}<span>Compare with the reference and grade yourself</span></div>`;
  return '';
}

export { LETTERS, LETTER };
