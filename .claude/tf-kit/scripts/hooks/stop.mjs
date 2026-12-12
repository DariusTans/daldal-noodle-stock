#!/usr/bin/env node
// Claude Code Stop hook: the AI may not finish with unverified code changes (or a missing review).
// Exit 2 = keep working (stderr goes back to the AI). Lets go after two blocks and records a warning.
import { readStdin, loadContext, runHook } from './io.mjs';
import { decideStop } from './decide.mjs';
import { writeSession } from '../session.mjs';

runHook(async () => {
  const input = await readStdin();
  const ctx = loadContext(input);
  if (!ctx.tfExists) return 0;
  const d = decideStop(input, ctx.data, ctx.session);
  writeSession(ctx.sFile, { ...ctx.session, ...d.sessionPatch, ...(input.transcript_path ? { transcriptPath: input.transcript_path } : {}) });
  if (d.block) { process.stderr.write(d.message + '\n'); return 2; }
  return 0;
});
