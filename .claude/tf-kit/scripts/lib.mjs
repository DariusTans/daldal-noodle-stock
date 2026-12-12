// Shared helpers for reading/writing the tf-kit database (data v2).
// No dependencies: Node 18+ only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
export { LEVELS, effectiveLevel } from '../dashboard/logic.mjs';

export const KIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_DATA = '.tf-kit/data.json';
const LISTS = ['features', 'journeys', 'testCases', 'runs', 'requests', 'feedback'];

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

export function projectDir(input = {}) {
  return path.resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
}

export function dataPath(args = {}, dir) {
  if (args.data) return path.resolve(args.data);
  if (process.env.TF_KIT_DATA) return path.resolve(process.env.TF_KIT_DATA);
  return dir ? path.join(dir, DEFAULT_DATA) : path.resolve(DEFAULT_DATA);
}

export function ensureData(file) {
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tpl = fs.readFileSync(path.join(KIT_DIR, 'templates', 'data.empty.json'), 'utf8');
    fs.writeFileSync(file, tpl);
  }
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
}

export function readData(file) {
  ensureData(file);
  return normalize(readJson(file));
}

export function normalize(data) {
  const d = data && typeof data === 'object' ? data : {};
  d.version = 2;
  d.rev = Number.isInteger(d.rev) ? d.rev : 0;
  d.project ??= {};
  const p = d.project;
  p.name ??= ''; p.baseUrl ??= ''; p.stack ??= []; p.analyzedAt ??= null;
  p.level ??= 'standard';
  if (!Array.isArray(p.signoffs)) p.signoffs = [];
  for (const k of LISTS) if (!Array.isArray(d[k])) d[k] = [];
  for (const f of d.features) { f.code ??= []; f.risk ??= 'none'; f.riskConfirmed ??= false; }
  for (const j of d.journeys) { j.approved ??= false; j.approvedAt ??= null; j.approvedBy ??= null; j.persona ??= ''; }
  for (const t of d.testCases) {
    t.layer ??= 'browser';
    if (!t.file && t.specFile) t.file = t.specFile;
    t.file ??= '';
    t.locked ??= false; t.lockedAt ??= null; t.lockHash ??= null; t.redRunId ??= null;
  }
  return d;
}

// v1 (app-test-kit) -> v2. Journeys must be re-approved by a person.
export function migrateV1(v1) {
  const d = normalize(JSON.parse(JSON.stringify(v1 || {})));
  for (const j of d.journeys) { j.approved = false; j.approvedAt = null; j.approvedBy = null; }
  for (const t of d.testCases) {
    t.layer = 'browser';
    t.file = t.file || t.specFile || '';
    delete t.specFile;
  }
  return d;
}

export function validate(data) {
  const errors = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['root must be an object'];
  for (const k of LISTS) if (!Array.isArray(data[k])) errors.push(`${k} must be an array`);
  const ids = new Set();
  for (const k of LISTS) {
    for (const item of data[k] || []) {
      if (!item || typeof item.id !== 'string' || !item.id) errors.push(`${k}: every item needs a string id`);
      else if (ids.has(item.id)) errors.push(`duplicate id ${item.id}`);
      else ids.add(item.id);
    }
  }
  return errors;
}

// Atomic write with a single rolling backup. Bumps rev.
export function writeData(file, data) {
  const d = normalize(data);
  const errors = validate(d);
  if (errors.length) throw new Error('Invalid data: ' + errors.join('; '));
  d.rev += 1;
  d.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
  fs.renameSync(tmp, file);
  return d;
}

export function nextId(items, prefix) {
  let max = 0;
  const re = new RegExp('^' + prefix + '-(\\d+)$');
  for (const it of items) {
    const m = re.exec(it.id || '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

export function globToRegExp(glob) {
  let re = '';
  const g = String(glob).replace(/\\/g, '/');
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}

export function matchesAny(relPath, globs = []) {
  const p = String(relPath).replace(/\\/g, '/');
  return globs.some(g => globToRegExp(g).test(p));
}

// Relative, forward-slash path. Works for Windows paths on any OS.
export function toRel(dir, p) {
  const norm = s => String(s || '').replace(/\\/g, '/');
  const P = norm(p), D = norm(dir).replace(/\/+$/, '');
  const isAbs = /^([a-zA-Z]:)?\//.test(P);
  if (!isAbs) return P.replace(/^\.\//, '');
  const lower = /^[a-zA-Z]:/.test(P);
  const a = lower ? P.toLowerCase() : P, b = lower ? D.toLowerCase() : D;
  if (a === b) return '';
  if (a.startsWith(b + '/')) return P.slice(D.length + 1);
  return P;
}

export function expectLines(source) {
  return String(source || '').split(/\r?\n/).filter(l => /expect\(|test\.step\(/.test(l)).map(l => l.trim());
}

export function hashExpectLines(source) {
  return crypto.createHash('sha256').update(expectLines(source).join('\n')).digest('hex').slice(0, 16);
}
