#!/usr/bin/env node
// Project setup steps used by the tf-setup skill.
//
//   node setup.mjs hooks              merge tf-kit hooks into .claude/settings.json (idempotent)
//   node setup.mjs rules              add the tf-kit section to CLAUDE.md
//   node setup.mjs gitignore          add tf-kit working files to .gitignore
//   node setup.mjs superpowers [--disable]   look for Superpowers; optionally turn it off for this project
//   node setup.mjs githook            install the git pre-commit fallback (for agents without Claude hooks)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { KIT_DIR, parseArgs, readJson } from './lib.mjs';

const readJsonOr = (file, fallback) => { try { return readJson(file); } catch { return fallback; } };
const writeJson = (file, obj) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n'); };

export function mergeHooks(settings = {}, template) {
  const out = JSON.parse(JSON.stringify(settings || {}));
  out.hooks ??= {};
  for (const [event, groups] of Object.entries(template.hooks || {})) {
    out.hooks[event] ??= [];
    for (const group of groups) {
      const have = out.hooks[event].some(g => (g.matcher || '') === (group.matcher || '') && (g.hooks || []).some(h => group.hooks.some(x => x.command === h.command)));
      if (!have) out.hooks[event].push(JSON.parse(JSON.stringify(group)));
    }
  }
  return out;
}

export function detectSuperpowers(homeDir, projectDir) {
  const installed = readJsonOr(path.join(homeDir, '.claude', 'plugins', 'installed_plugins.json'), {});
  const keys = Object.keys(installed.plugins || installed || {});
  const pluginKey = keys.find(k => /^superpowers@/.test(k)) || null;
  const settings = readJsonOr(path.join(projectDir, '.claude', 'settings.json'), {});
  return { installed: !!pluginKey, pluginKey, disabledHere: !!pluginKey && settings.enabledPlugins?.[pluginKey] === false };
}

export function disableSuperpowersHere(projectDir, key) {
  const file = path.join(projectDir, '.claude', 'settings.json');
  const s = readJsonOr(file, {});
  s.enabledPlugins = { ...(s.enabledPlugins || {}), [key]: false };
  writeJson(file, s);
}

export function appendClaudeRules(projectDir) {
  const rules = fs.readFileSync(path.join(KIT_DIR, 'templates', 'CLAUDE.tf-rules.md'), 'utf8');
  const file = path.join(projectDir, 'CLAUDE.md');
  const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (cur.includes(rules.split('\n')[0])) return false;
  fs.writeFileSync(file, (cur && !cur.endsWith('\n') ? cur + '\n\n' : cur ? cur + '\n' : '') + rules);
  return true;
}

const IGNORE = ['.tf-kit/session.json', '.tf-kit/report-*.json', '.tf-kit/test-results/', '.tf-kit/*.bak', '.tf-kit/*.tmp'];
export function appendGitignore(projectDir) {
  const file = path.join(projectDir, '.gitignore');
  const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const have = new Set(cur.split(/\r?\n/).map(l => l.trim()));
  const add = IGNORE.filter(l => !have.has(l));
  if (add.length) fs.writeFileSync(file, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + '# tf-kit\n' + add.join('\n') + '\n');
  return add;
}

const PRECOMMIT = '#!/bin/sh\n# tf-kit\nnode .claude/tf-kit/scripts/hooks/git-pre-commit.mjs\n';
export function installGitHook(projectDir) {
  const file = path.join(projectDir, '.git', 'hooks', 'pre-commit');
  if (!fs.existsSync(path.join(projectDir, '.git'))) return { ok: false, message: 'โปรเจกต์นี้ยังไม่ได้ใช้ git จึงติดตั้ง git hook ไม่ได้' };
  if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes('# tf-kit')) return { ok: false, message: 'มี pre-commit hook อื่นอยู่แล้ว ไม่เขียนทับ ให้เพิ่มบรรทัด node .claude/tf-kit/scripts/hooks/git-pre-commit.mjs เอง' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PRECOMMIT, { mode: 0o755 });
  return { ok: true, message: 'ติดตั้ง git pre-commit hook แล้ว' };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = parseArgs();
  const dir = path.resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
  const cmd = args._[0];
  if (cmd === 'hooks') {
    const file = path.join(dir, '.claude', 'settings.json');
    writeJson(file, mergeHooks(readJsonOr(file, {}), readJson(path.join(KIT_DIR, 'templates', 'claude-settings.hooks.json'))));
    console.log(`ติดตั้ง hooks ของ tf-kit ใน ${file} แล้ว (ระบบจะห้าม AI จบงานถ้ายังไม่ verify และกันการแก้เทสต์ที่ล็อก)`);
  } else if (cmd === 'rules') {
    console.log(appendClaudeRules(dir) ? 'เพิ่มกฎ tf-kit ใน CLAUDE.md แล้ว' : 'CLAUDE.md มีกฎ tf-kit อยู่แล้ว');
  } else if (cmd === 'gitignore') {
    const add = appendGitignore(dir);
    console.log(add.length ? `เพิ่มใน .gitignore: ${add.join(', ')}` : '.gitignore ครบแล้ว');
  } else if (cmd === 'superpowers') {
    const found = detectSuperpowers(os.homedir(), dir);
    if (!found.installed) console.log('ไม่พบ Superpowers ในเครื่อง');
    else if (args.disable) { disableSuperpowersHere(dir, found.pluginKey); console.log(`ปิด ${found.pluginKey} เฉพาะโปรเจกต์นี้แล้ว (เริ่ม Claude Code ใหม่ให้มีผล)`); }
    else console.log(found.disabledHere ? `พบ ${found.pluginKey} แต่ปิดไว้ในโปรเจกต์นี้แล้ว` : `พบ ${found.pluginKey} และยังเปิดอยู่ในโปรเจกต์นี้`);
  } else if (cmd === 'githook') {
    const r = installGitHook(dir);
    console.log(r.message); if (!r.ok) process.exitCode = 1;
  } else {
    console.log('คำสั่ง: hooks | rules | gitignore | superpowers [--disable] | githook');
    process.exitCode = cmd ? 1 : 0;
  }
}
