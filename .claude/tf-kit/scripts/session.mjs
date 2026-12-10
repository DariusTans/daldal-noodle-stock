// Working state between hook calls and runs: which files changed since the last verify,
// how many times Stop has blocked, the transcript to count tokens from, and the run mode.
import fs from 'node:fs';
import path from 'node:path';

const DEFAULTS = () => ({
  changedFiles: [], lastCodeChangeAt: null, transcriptPath: null, stopBlocks: 0,
  pendingWarnings: [], mode: null, bashSnapshot: null, lastCostAt: null,
});

export function sessionPath(dataFile) {
  return path.join(path.dirname(dataFile), 'session.json');
}

export function readSession(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    return { ...DEFAULTS(), ...(s && typeof s === 'object' ? s : {}) };
  } catch { return DEFAULTS(); }
}

export function writeSession(file, s) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ ...DEFAULTS(), ...s }, null, 2));
  fs.renameSync(tmp, file);
}

const NOT_APP = [/^tests\/tf\//, /^\.tf-kit\//, /^\.claude\//, /^\.git\//, /(^|\/)node_modules\//, /\.md$/i, /(^|\/)\.gitignore$/];

export function isAppCode(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  return !!p && !NOT_APP.some(re => re.test(p));
}

export function recordChange(session, rel, at) {
  const s = { ...session, changedFiles: [...(session.changedFiles || [])] };
  const i = s.changedFiles.findIndex(c => c.path === rel);
  if (i >= 0) s.changedFiles[i] = { path: rel, at }; else s.changedFiles.push({ path: rel, at });
  if (isAppCode(rel) && (!s.lastCodeChangeAt || at > s.lastCodeChangeAt)) s.lastCodeChangeAt = at;
  return s;
}

// Sum token usage in a Claude Code transcript (JSONL) after `since`.
// Streamed assistant chunks repeat the same usage under one message id, so count each id once.
export function sumTokens(transcriptFile, since) {
  let text;
  try { text = fs.readFileSync(transcriptFile, 'utf8'); } catch { return null; }
  const seen = new Set();
  const out = { total: 0, input: 0, output: 0, cacheCreation: 0, cacheRead: 0 };
  const sinceMs = since ? new Date(since).getTime() : 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const u = e?.message?.usage;
    if (!u) continue;
    if (sinceMs && new Date(e.timestamp || 0).getTime() <= sinceMs) continue;
    const id = e.message.id || e.uuid;
    if (id) { if (seen.has(id)) continue; seen.add(id); }
    out.input += u.input_tokens || 0;
    out.output += u.output_tokens || 0;
    out.cacheCreation += u.cache_creation_input_tokens || 0;
    out.cacheRead += u.cache_read_input_tokens || 0;
  }
  out.total = out.input + out.output + out.cacheCreation + out.cacheRead;
  return out;
}
