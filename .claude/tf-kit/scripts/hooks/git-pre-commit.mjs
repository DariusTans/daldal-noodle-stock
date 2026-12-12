#!/usr/bin/env node
// git pre-commit fallback (installed by `setup.mjs githook`). Fails open on any error.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readData, dataPath } from '../lib.mjs';
import { decideCommit } from './decide.mjs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
const show = ref => { try { return git('show', ref); } catch { return null; } };

try {
  const dir = git('rev-parse', '--show-toplevel').trim();
  const file = dataPath({}, dir);
  if (!fs.existsSync(file)) process.exit(0);
  const data = readData(file);
  const staged = git('diff', '--cached', '--name-only', '--diff-filter=ACMR').split('\n').filter(Boolean)
    .map(p => ({ path: p, oldSource: show(`HEAD:${p}`), newSource: show(`:${p}`) ?? '' }));
  const mtimes = {};
  for (const f of staged) { try { mtimes[f.path] = fs.statSync(path.join(dir, f.path)).mtime.toISOString(); } catch {} }
  const lastVerify = data.runs.filter(r => r.kind === 'verify').map(r => r.finishedAt || r.startedAt).sort().pop() || null;
  const r = decideCommit(data, staged, lastVerify, mtimes);
  if (r.block) { process.stderr.write(`tf-kit: ${r.message}\n`); process.exit(1); }
} catch (e) {
  process.stderr.write(`tf-kit: ข้ามการตรวจตอน commit เพราะเกิดข้อผิดพลาด (${e.message})\n`);
}
process.exit(0);
