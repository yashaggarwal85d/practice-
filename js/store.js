// Data layer: question banks, attempts history, in-progress session, GitHub sync.

import { CONFIG } from './config.js';
import { normalizeTest, grade } from './questions.js';
import * as gh from './github.js';

const LS = {
  attempts: 'grove.attempts',
  session: 'grove.session',
  domainCache: 'grove.domains',
  syncedAt: 'grove.syncedAt',
};

const read = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const state = {
  domains: [],        // normalised domains
  byId: {},
  syncing: false,
  syncAgain: false,   // a sync was requested while one was running
  syncError: null,    // message from the last failed sync, cleared on success
  listeners: new Set(),
};
export function onChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); }
function emit(reason = 'data') { state.listeners.forEach((f) => { try { f(reason); } catch (e) { console.error(e); } }); }

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const qkey = (testId, qid) => `${testId}::${qid}`;

// ---------------------------------------------------------------- Domains
export function normalizeDomain(raw) {
  const d = { ...raw };
  d.id = String(d.id);
  d.name = d.name || d.title || d.id;
  d.icon = d.icon || '🌿';
  d.color = d.color || '#8fc79a';
  d.tests = (d.tests || []).map((t) => normalizeTest(t, d));
  d.qIndex = {};
  d.tests.forEach((t) => t.questions.forEach((q) => (d.qIndex[qkey(t.id, q.id)] = { q, t })));
  d.totalQuestions = Object.keys(d.qIndex).length;
  d.topics = [...new Set(Object.values(d.qIndex).map((x) => x.q.topic))];
  return d;
}

async function fetchJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function indexIds(index) {
  const list = Array.isArray(index) ? index : index.domains || [];
  return list.map((x) => (typeof x === 'string' ? x : x.id));
}

export async function loadDomains() {
  let raws = null;
  if (gh.hasToken()) {
    try {
      const idx = await gh.getFile(CONFIG.domainsIndex);
      if (idx) {
        const files = await Promise.all(indexIds(idx.json).map((id) => gh.getFile(CONFIG.domainPath(id)).then((f) => f?.json).catch(() => null)));
        raws = files.filter(Boolean);
      }
    } catch (e) { console.warn('GitHub domain load failed, falling back to static', e); }
  }
  if (!raws) {
    try {
      const idx = await fetchJSON(CONFIG.domainsIndex);
      const files = await Promise.all(indexIds(idx).map((id) => fetchJSON(CONFIG.domainPath(id)).catch(() => null)));
      raws = files.filter(Boolean);
    } catch (e) {
      console.warn('Static domain load failed, using cache', e);
      raws = read(LS.domainCache, []);
    }
  }
  // Locally imported banks that have not reached the server yet.
  const cache = read(LS.domainCache, []);
  cache.filter((c) => c._local).forEach((c) => {
    const i = raws.findIndex((r) => r.id === c.id);
    if (i < 0) raws.push(c);
    else if ((c.updatedAt || '') > (raws[i].updatedAt || '')) raws[i] = c;
  });
  write(LS.domainCache, raws);
  setDomains(raws);
  return state.domains;
}

function setDomains(raws) {
  state.domains = raws.map(normalizeDomain).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name));
  state.byId = Object.fromEntries(state.domains.map((d) => [d.id, d]));
  emit();
}

export function rawDomain(id) {
  return read(LS.domainCache, []).find((d) => d.id === id) || null;
}

/** Merge an uploaded JSON into an existing domain (or create one). Returns the merged raw domain + a change summary. */
export function mergeIntoDomain(existing, incoming, meta = {}) {
  const base = existing ? JSON.parse(JSON.stringify(existing)) : { id: meta.id, name: meta.name, icon: meta.icon || '🌱', color: meta.color || '#8fc79a', description: meta.description || '', tests: [] };
  const summary = { newTests: 0, updatedTests: 0, newQuestions: 0, updatedQuestions: 0 };
  const tests = incoming.tests ? incoming.tests : [incoming];
  if (incoming.tests) {
    ['name', 'description', 'icon', 'color', 'defaults', 'order'].forEach((k) => { if (incoming[k] != null && (!existing || k !== 'name')) base[k] = incoming[k]; });
  }
  for (const t of tests) {
    if (!t.id) t.id = slug(t.title || `set-${base.tests.length + 1}`);
    const cur = base.tests.find((x) => x.id === t.id);
    if (!cur) { base.tests.push(t); summary.newTests++; summary.newQuestions += (t.questions || []).length; continue; }
    summary.updatedTests++;
    const { questions = [], cases = [], ...rest } = t;
    Object.assign(cur, rest);
    cur.cases = cur.cases || [];
    cases.forEach((c) => { const i = cur.cases.findIndex((x) => x.id === c.id); i >= 0 ? (cur.cases[i] = c) : cur.cases.push(c); });
    cur.questions = cur.questions || [];
    questions.forEach((q, n) => {
      if (!q.id) q.id = `q${cur.questions.length + 1}`;
      const i = cur.questions.findIndex((x) => String(x.id) === String(q.id));
      if (i >= 0) { cur.questions[i] = q; summary.updatedQuestions++; } else { cur.questions.push(q); summary.newQuestions++; }
    });
  }
  base.updatedAt = new Date().toISOString();
  return { domain: base, summary };
}

export function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || uid(); }

export async function saveDomain(raw) {
  // Keep locally first so it shows up immediately.
  const cache = read(LS.domainCache, []);
  const i = cache.findIndex((d) => d.id === raw.id);
  const local = { ...raw, _local: true };
  if (i >= 0) cache[i] = local; else cache.push(local);
  write(LS.domainCache, cache);
  setDomains(cache);
  if (!gh.hasToken()) return { pushed: false };
  const clean = { ...raw }; delete clean._local;
  await gh.updateJSON(CONFIG.domainPath(raw.id), () => clean, `Update question bank: ${raw.name}`);
  await gh.updateJSON(CONFIG.domainsIndex, (idx) => {
    const cur = idx || { domains: [] };
    const ids = indexIds(cur);
    if (ids.includes(raw.id)) return undefined;
    const list = Array.isArray(cur) ? cur : cur.domains;
    list.push({ id: raw.id });
    return Array.isArray(cur) ? list : { ...cur, domains: list };
  }, `Add domain: ${raw.name}`);
  const c2 = read(LS.domainCache, []);
  const j = c2.findIndex((d) => d.id === raw.id);
  if (j >= 0) { delete c2[j]._local; write(LS.domainCache, c2); }
  return { pushed: true };
}

// ---------------------------------------------------------------- Attempts
export function attempts(domainId) {
  const all = read(LS.attempts, []);
  return (domainId ? all.filter((a) => a.domainId === domainId) : all).sort((a, b) => b.finishedAt - a.finishedAt);
}
export function attempt(id) { return read(LS.attempts, []).find((a) => a.id === id) || null; }

export function saveAttempt(a) {
  const all = read(LS.attempts, []);
  a.updatedAt = Date.now();
  a.synced = false;
  const i = all.findIndex((x) => x.id === a.id);
  if (i >= 0) all[i] = a; else all.push(a);
  write(LS.attempts, all);
  emit();
  scheduleSync();
}

export function deleteAttempt(id) {
  const all = read(LS.attempts, []);
  const a = all.find((x) => x.id === id);
  if (!a) return;
  a.deleted = true; a.updatedAt = Date.now(); a.synced = false;
  write(LS.attempts, all);
  emit();
  scheduleSync();
}

export function liveAttempts(domainId) { return attempts(domainId).filter((a) => !a.deleted); }

/** Recompute an attempt's score after self-grading changes. */
export function regrade(a) {
  const d = state.byId[a.domainId];
  let score = 0, max = 0;
  const counts = { correct: 0, wrong: 0, partial: 0, skipped: 0, pending: 0 };
  a.questions.forEach((x) => {
    const ref = d?.qIndex[qkey(x.testId, x.qid)];
    if (ref) {
      const r = grade(ref.q, x.r, x.self, a.negative || 0);
      x.st = r.status; x.sc = r.score; x.mx = r.max;
    }
    score += x.sc || 0; max += x.mx || 0; counts[x.st] = (counts[x.st] || 0) + 1;
  });
  a.score = Math.round(score * 100) / 100;
  a.maxScore = max;
  a.percent = max ? Math.max(0, Math.round((score / max) * 1000) / 10) : 0;
  a.counts = counts;
  return a;
}

// ---------------------------------------------------------------- Session
export const session = {
  get() { return read(LS.session, null); },
  set(s) { write(LS.session, s); },
  clear() { localStorage.removeItem(LS.session); },
};

// ---------------------------------------------------------------- Sync
let syncTimer = null;
export function scheduleSync(ms = 400) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync().catch((e) => console.warn('sync', e)), ms);
}

export function syncInfo() {
  const pending = read(LS.attempts, []).filter((a) => !a.synced).length;
  return { enabled: gh.hasToken(), pending, syncing: state.syncing, error: state.syncError, at: read(LS.syncedAt, null) };
}

function mergeRemote(remoteList) {
  const all = read(LS.attempts, []);
  const map = new Map(all.map((a) => [a.id, a]));
  let changed = false;
  for (const r of remoteList) {
    const l = map.get(r.id);
    if (!l || (l.synced && (r.updatedAt || 0) > (l.updatedAt || 0))) { map.set(r.id, { ...r, synced: true }); changed = true; }
  }
  if (changed) { write(LS.attempts, [...map.values()]); emit(); }
}

const strip = (a) => { const { synced, ...rest } = a; return rest; };

export async function sync({ pull = true } = {}) {
  // Don't drop a request made mid-sync (e.g. a test finished while the boot
  // pull was running): run once more when the current pass ends.
  if (state.syncing) { state.syncAgain = true; return; }
  const domainIds = new Set([...state.domains.map((d) => d.id), ...read(LS.attempts, []).map((a) => a.domainId)]);
  if (!gh.hasToken()) {
    // Read-only: pick up history committed from other devices via the static site.
    if (!pull) return;
    await Promise.all([...domainIds].map(async (id) => {
      try { const f = await fetchJSON(CONFIG.historyPath(id)); mergeRemote(f.attempts || []); } catch {}
    }));
    return;
  }
  state.syncing = true; emit('sync');
  try {
    const pending = read(LS.attempts, []).filter((a) => !a.synced);
    const byDomain = {};
    pending.forEach((a) => (byDomain[a.domainId] ||= []).push(a));
    for (const id of domainIds) {
      const mine = byDomain[id] || [];
      if (!mine.length) {
        if (pull) { const f = await gh.getFile(CONFIG.historyPath(id)); if (f) mergeRemote(f.json.attempts || []); }
        continue;
      }
      let merged = null;
      await gh.updateJSON(CONFIG.historyPath(id), (cur) => {
        const file = cur || { domainId: id, attempts: [] };
        const map = new Map((file.attempts || []).map((a) => [a.id, a]));
        mine.forEach((a) => { const r = map.get(a.id); if (!r || (a.updatedAt || 0) >= (r.updatedAt || 0)) map.set(a.id, strip(a)); });
        file.attempts = [...map.values()].sort((a, b) => a.finishedAt - b.finishedAt);
        file.updatedAt = new Date().toISOString();
        file.summary = summarize(file.attempts.filter((a) => !a.deleted));
        merged = file;
        return file;
      }, `Log ${mine.length} session${mine.length > 1 ? 's' : ''}: ${state.byId[id]?.name || id}`);
      const all = read(LS.attempts, []);
      const ids = new Set(mine.map((a) => a.id));
      all.forEach((a) => { if (ids.has(a.id) && mine.find((m) => m.id === a.id).updatedAt === a.updatedAt) a.synced = true; });
      write(LS.attempts, all);
      if (merged) mergeRemote(merged.attempts);
    }
    write(LS.syncedAt, Date.now());
    state.syncError = null;
  } catch (e) {
    state.syncError = e.status === 401 ? 'Token rejected (expired or revoked)'
      : e.status === 403 || e.status === 404 ? 'Token cannot write to this repository'
      : (e.detail || e.message || 'Sync failed');
    throw e;
  } finally {
    state.syncing = false;
    emit('synced');
    if (state.syncAgain) { state.syncAgain = false; scheduleSync(0); }
  }
}

function summarize(list) {
  if (!list.length) return { attempts: 0 };
  const tests = list.filter((a) => a.mode === 'test');
  const pct = list.map((a) => a.percent);
  return {
    attempts: list.length,
    tests: tests.length,
    practice: list.length - tests.length,
    averagePercent: Math.round((pct.reduce((s, x) => s + x, 0) / pct.length) * 10) / 10,
    bestPercent: Math.max(...pct),
    lastPercent: list[list.length - 1].percent,
    questionsAnswered: list.reduce((s, a) => s + a.questions.filter((q) => q.st !== 'skipped').length, 0),
    timeSpentSec: list.reduce((s, a) => s + (a.durationSec || 0), 0),
    lastAt: new Date(list[list.length - 1].finishedAt).toISOString(),
  };
}

// ---------------------------------------------------------------- Analytics
export function domainStats(domainId) {
  const list = liveAttempts(domainId).slice().reverse(); // oldest first
  const d = state.byId[domainId];
  const s = { count: list.length, tests: 0, practice: 0, avg: 0, best: 0, last: null, trend: [], topics: [], time: 0, answered: 0, seen: 0, coverage: 0, mistakes: [], lastAt: null, accuracy: 0 };
  if (!list.length) return s;
  s.tests = list.filter((a) => a.mode === 'test').length;
  s.practice = s.count - s.tests;
  s.avg = Math.round(list.reduce((x, a) => x + a.percent, 0) / list.length);
  s.best = Math.round(Math.max(...list.map((a) => a.percent)));
  s.last = Math.round(list[list.length - 1].percent);
  s.lastAt = list[list.length - 1].finishedAt;
  s.trend = list.slice(-20).map((a) => a.percent);
  s.time = list.reduce((x, a) => x + (a.durationSec || 0), 0);
  const topics = {};
  const latest = {};
  let right = 0, tried = 0;
  for (const a of list) {
    for (const q of a.questions) {
      const k = qkey(q.testId, q.qid);
      const tp = q.tp || d?.qIndex[k]?.q.topic || 'General';
      if (q.st === 'skipped' || q.st === 'pending') { latest[k] = latest[k] || q.st; continue; }
      const t = (topics[tp] ||= { name: tp, right: 0, total: 0 });
      const v = q.st === 'correct' ? 1 : q.st === 'partial' ? 0.5 : 0;
      t.right += v; t.total += 1;
      right += v; tried += 1;
      latest[k] = q.st;
    }
  }
  s.answered = tried;
  s.accuracy = tried ? Math.round((right / tried) * 100) : 0;
  s.topics = Object.values(topics).map((t) => ({ ...t, pct: Math.round((t.right / t.total) * 100) })).sort((a, b) => a.pct - b.pct);
  s.seen = Object.keys(latest).filter((k) => d?.qIndex[k]).length;
  s.coverage = d?.totalQuestions ? Math.round((s.seen / d.totalQuestions) * 100) : 0;
  s.mistakes = Object.entries(latest).filter(([k, st]) => (st === 'wrong' || st === 'partial') && d?.qIndex[k]).map(([k]) => k);
  return s;
}

export function activity(domainId, days = 28) {
  const list = liveAttempts(domainId);
  const out = [];
  const today = new Date(new Date().toDateString()).getTime();
  for (let i = days - 1; i >= 0; i--) {
    const start = today - i * 864e5, end = start + 864e5;
    out.push(list.filter((a) => a.finishedAt >= start && a.finishedAt < end).reduce((s, a) => s + a.questions.length, 0));
  }
  return out;
}

export function streak(domainId) {
  const days = new Set(liveAttempts(domainId).map((a) => new Date(a.finishedAt).toDateString()));
  let n = 0;
  const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
