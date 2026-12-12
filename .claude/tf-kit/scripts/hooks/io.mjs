// Shared plumbing for hook CLIs: read the Claude Code payload, find the project, load state.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { projectDir as resolveProject, dataPath, readJson, normalize } from '../lib.mjs';
import { readSession, sessionPath } from '../session.mjs';

export async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '');
  return text.trim() ? JSON.parse(text) : {};
}

export function loadContext(input) {
  const projectDir = resolveProject(input);
  const dataFile = dataPath({}, projectDir);
  const tfExists = fs.existsSync(path.dirname(dataFile));
  let data = null, dataError = null;
  if (tfExists && fs.existsSync(dataFile)) {
    try { data = normalize(readJson(dataFile)); } catch (e) { dataError = e; }
  }
  const sFile = sessionPath(dataFile);
  return {
    projectDir, dataFile, sFile, tfExists, data, dataError,
    session: readSession(sFile),
    readFile: rel => { try { return fs.readFileSync(path.join(projectDir, rel), 'utf8'); } catch { return null; } },
  };
}

export function gitPorcelain(cwd) {
  try { return execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { return null; }
}

// Run a hook body; any crash allows the action (fail open) and explains on stderr.
export async function runHook(body) {
  try { process.exitCode = (await body()) || 0; }
  catch (e) { process.stderr.write(`tf-kit hook error (ปล่อยผ่าน): ${e.message}\n`); process.exitCode = 0; }
}
