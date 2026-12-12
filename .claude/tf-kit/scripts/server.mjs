#!/usr/bin/env node
// Local dashboard server for tf-kit.
// Usage: node server.mjs [--data .tf-kit/data.json] [--port 4321]
// Binds to 127.0.0.1 only. No dependencies.
// People change data through POST /api/actions/<name>; there is no whole-file write.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { KIT_DIR, parseArgs, dataPath, readData, writeData } from './lib.mjs';
import { readSession, sessionPath } from './session.mjs';
import { applyAction, ActionError } from './actions.mjs';

const HOST = '127.0.0.1';
const INDEX = path.join(KIT_DIR, 'dashboard', 'index.html');
const LOGIC = path.join(KIT_DIR, 'dashboard', 'logic.mjs');
const APP = path.join(KIT_DIR, 'dashboard', 'app.mjs');
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webm': 'video/webm', '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json' };

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function gitUser() {
  try { return execFileSync('git', ['config', 'user.name'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
}

// Only answer to our own address, so a web page that rebinds its domain to 127.0.0.1 can't read or press anything.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

export function createServer({ dataFile, user = '' }) {
  dataFile = path.resolve(dataFile);
  const ARTIFACTS = path.join(path.dirname(dataFile), 'artifacts');
  const sFile = sessionPath(dataFile);
  const state = () => {
    const s = readSession(sFile);
    return { data: readData(dataFile), session: { lastCodeChangeAt: s.lastCodeChangeAt, mode: s.mode }, user };
  };
  return http.createServer(async (req, res) => {
    try {
      if (!LOCAL_HOST.test(String(req.headers.host || ''))) return send(res, 403, { error: 'forbidden host' });
      const url = new URL(req.url, `http://${HOST}`);
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) return send(res, 200, fs.readFileSync(INDEX), 'text/html; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/app.mjs') return send(res, 200, fs.readFileSync(APP), 'text/javascript; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/logic.mjs') return send(res, 200, fs.readFileSync(LOGIC), 'text/javascript; charset=utf-8');
      if (url.pathname === '/api/data') return req.method === 'GET' ? send(res, 200, state()) : send(res, 405, { error: 'method not allowed' });
      if (url.pathname.startsWith('/api/actions/')) {
        if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
        // Browsers can't add this header cross-site without a preflight we never answer.
        if (req.headers['x-tf-kit'] !== '1') return send(res, 403, { error: 'forbidden' });
        let body;
        try { body = JSON.parse(await readBody(req) || '{}'); } catch { return send(res, 400, { error: 'invalid JSON' }); }
        const current = state();
        if (body.rev !== current.data.rev) return send(res, 409, { error: 'conflict', message: 'ข้อมูลเพิ่งถูกบันทึกจากที่อื่น (เช่น AI บันทึกผล) โหลดใหม่ให้แล้ว ลองกดอีกครั้ง', current });
        const name = decodeURIComponent(url.pathname.slice('/api/actions/'.length));
        const s = readSession(sFile);
        try {
          const next = applyAction(current.data, name, body, { user: user || String(body.user || ''), session: s });
          writeData(dataFile, next);
          return send(res, 200, state());
        } catch (e) {
          if (e instanceof ActionError) return send(res, e.status, { error: 'action', message: e.message });
          throw e;
        }
      }
      if (req.method === 'GET' && url.pathname.startsWith('/artifacts/')) {
        const rel = decodeURIComponent(url.pathname.slice('/artifacts/'.length));
        const file = path.resolve(ARTIFACTS, rel);
        if (!file.startsWith(ARTIFACTS + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'not found' });
        return send(res, 200, fs.readFileSync(file), MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      send(res, 500, { error: String(e.message || e) });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = parseArgs();
  const dataFile = dataPath(args);
  const port = Number(args.port || process.env.PORT || 4321);
  readData(dataFile); // creates the file from the template if missing
  createServer({ dataFile, user: gitUser() }).listen(port, HOST, () => {
    console.log(`tf-kit dashboard: http://${HOST}:${port}`);
    console.log(`Data file: ${dataFile}`);
  });
}
