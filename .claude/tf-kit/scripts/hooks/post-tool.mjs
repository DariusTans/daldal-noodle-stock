#!/usr/bin/env node
// Claude Code PostToolUse hook: remember which files changed (for Stop and affected features),
// the transcript (for token cost), and re-lock a test after an approved expect change.
import { readStdin, loadContext, gitPorcelain, runHook } from './io.mjs';
import { postToolEffects } from './decide.mjs';
import { writeData, hashExpectLines } from '../lib.mjs';
import { writeSession, recordChange } from '../session.mjs';

runHook(async () => {
  const input = await readStdin();
  const ctx = loadContext(input);
  if (!ctx.tfExists) return 0;
  const porcelainNow = input.tool_name === 'Bash' ? gitPorcelain(ctx.projectDir) : null;
  const fx = postToolEffects(input, { ...ctx, porcelainNow });
  const now = new Date().toISOString();
  let s = { ...ctx.session, bashSnapshot: null };
  for (const p of fx.changed) s = recordChange(s, p, now);
  if (fx.transcriptPath) s.transcriptPath = fx.transcriptPath;
  if (fx.recomputeLockFor && ctx.data) {
    const src = ctx.readFile(fx.recomputeLockFor);
    for (const t of ctx.data.testCases) if (t.locked && t.file === fx.recomputeLockFor && src !== null) t.lockHash = hashExpectLines(src);
    const q = ctx.data.requests.find(r => r.id === fx.consumeRequestId);
    if (q) Object.assign(q, { consumed: true, consumedAt: now });
    writeData(ctx.dataFile, ctx.data);
    delete s.consumeRequestId;
  }
  writeSession(ctx.sFile, s);
  return 0;
});
