// Minimal GitHub Contents API client used to persist history and question
// banks back into the repository. The token lives only in this device's
// localStorage and is never written anywhere else.

import { CONFIG } from './config.js';

const KEY = 'grove.github';

export function ghConfig() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
  const inferred = inferRepo();
  return {
    owner: saved.owner || inferred.owner || CONFIG.owner,
    repo: saved.repo || inferred.repo || CONFIG.repo,
    branch: saved.branch || CONFIG.branch,
    token: saved.token || '',
  };
}

export function saveGhConfig(cfg) {
  localStorage.setItem(KEY, JSON.stringify(cfg));
}

export function hasToken() { return !!ghConfig().token; }

function inferRepo() {
  const m = location.hostname.match(/^([\w-]+)\.github\.io$/i);
  if (!m) return {};
  const seg = location.pathname.split('/').filter(Boolean)[0];
  return { owner: m[1], repo: seg || `${m[1]}.github.io` };
}

const enc = new TextEncoder();
const dec = new TextDecoder();
function b64encode(str) {
  const bytes = enc.encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return dec.decode(bytes);
}

async function api(path, { method = 'GET', body, cfg = ghConfig() } = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`https://api.github.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  if (!res.ok) {
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    try { err.detail = (await res.json()).message; } catch {}
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

const contentsPath = (cfg, path) => `/repos/${cfg.owner}/${cfg.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;

export async function getFile(path, cfg = ghConfig()) {
  try {
    const data = await api(`${contentsPath(cfg, path)}?ref=${encodeURIComponent(cfg.branch)}`, { cfg });
    let text;
    if (data.content) text = b64decode(data.content);
    else {
      // >1MB files come back without content; use the blob API.
      const blob = await api(`/repos/${cfg.owner}/${cfg.repo}/git/blobs/${data.sha}`, { cfg });
      text = b64decode(blob.content);
    }
    return { sha: data.sha, json: JSON.parse(text) };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export async function putFile(path, json, message, sha, cfg = ghConfig()) {
  const body = { message, content: b64encode(JSON.stringify(json, null, 2) + '\n'), branch: cfg.branch };
  if (sha) body.sha = sha;
  return api(contentsPath(cfg, path), { method: 'PUT', body, cfg });
}

/** Read-modify-write with retry if someone else changed the file meanwhile. */
export async function updateJSON(path, mutate, message, cfg = ghConfig()) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await getFile(path, cfg);
    const next = mutate(cur ? cur.json : null);
    if (next === undefined) return cur?.json;
    try {
      await putFile(path, next, message, cur?.sha, cfg);
      return next;
    } catch (e) {
      if ((e.status === 409 || e.status === 422) && attempt < 2) continue;
      throw e;
    }
  }
}

export async function listDir(path, cfg = ghConfig()) {
  try {
    const data = await api(`${contentsPath(cfg, path)}?ref=${encodeURIComponent(cfg.branch)}`, { cfg });
    return Array.isArray(data) ? data : [];
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
}

export async function verify(cfg = ghConfig()) {
  const repo = await api(`/repos/${cfg.owner}/${cfg.repo}`, { cfg });
  // repo.permissions describes the account, not what a fine-grained token may
  // do, so prove write access for real: creating a loose blob needs
  // Contents: write but makes no commit and does not trigger a Pages deploy.
  let canWrite = false;
  try {
    await api(`/repos/${cfg.owner}/${cfg.repo}/git/blobs`, { method: 'POST', body: { content: 'grove write check', encoding: 'utf-8' }, cfg });
    canWrite = true;
  } catch (e) {
    if (e.status !== 403 && e.status !== 404) throw e;
  }
  // The branch must exist or every history write will 404/422.
  try { await api(`/repos/${cfg.owner}/${cfg.repo}/branches/${encodeURIComponent(cfg.branch)}`, { cfg }); }
  catch (e) { if (e.status === 404) { const err = new Error(`Branch "${cfg.branch}" not found`); err.detail = err.message; throw err; } throw e; }
  return { name: repo.full_name, canWrite, defaultBranch: repo.default_branch };
}
