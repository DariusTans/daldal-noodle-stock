#!/usr/bin/env node
// Claude Code PreToolUse hook. Exit 2 = blocked (stderr goes back to the AI).
import { readStdin, loadContext, gitPorcelain, runHook } from './io.mjs';
import { decidePreTool } from './decide.mjs';
import { writeData, nextId } from '../lib.mjs';
import { writeSession } from '../session.mjs';

runHook(async () => {
  const input = await readStdin();
  const ctx = loadContext(input);
  if (ctx.dataError) process.stderr.write(`tf-kit: อ่าน ${ctx.dataFile} ไม่ได้ (${ctx.dataError.message}) จึงไม่ได้ตรวจการแก้ครั้งนี้\n`);
  const d = decidePreTool(input, ctx);
  const fx = d.effects || {};
  let message = d.message;
  if (fx.newRequest) {
    const id = nextId(ctx.data.requests, 'Q');
    ctx.data.requests.push({ id, ...fx.newRequest, createdAt: new Date().toISOString() });
    writeData(ctx.dataFile, ctx.data);
    message = message.replaceAll('Q-xxx', id);
  }
  if (fx.consumeRequestId) writeSession(ctx.sFile, { ...ctx.session, consumeRequestId: fx.consumeRequestId });
  if (fx.bashSnapshot && ctx.tfExists) {
    const snap = gitPorcelain(ctx.projectDir);
    if (snap !== null) writeSession(ctx.sFile, { ...ctx.session, bashSnapshot: snap });
  }
  if (!d.allow) { process.stderr.write(message + '\n'); return 2; }
  return 0;
});
