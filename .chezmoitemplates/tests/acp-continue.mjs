// Verifies acp-continue nudges the model to resume the task after a successful
// ACP compress, without firing for failed compresses, idle-compact runs, or
// runs that already resumed on their own.
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const here = path.dirname(new URL(import.meta.url).pathname);
const extension = pathToFileURL(
  path.resolve(here, "../../dot_pi/agent/extensions/acp-continue.ts"),
).href;

const { default: install } = await import(extension);

function harness() {
  const handlers = new Map();
  return {
    pi: { on: (name, handler) => handlers.set(name, handler) },
    turnEnd: (event) => handlers.get("turn_end")?.(event),
  };
}

const SUCCESS_PANEL =
  "▣ ACP | 140.0K → 61.9K tokens (~78.2K reclaimed, blocks: b82=m03460–m03599*, b83=m03610–m03621)\nNew block summaries stay visible in this call's arguments; do not decompress them to re-read.";
const FAILED_PANEL =
  "▣ ACP | 61.9K → 61.9K tokens (~0 reclaimed, 0 blocks) Errors: unknown refs";

const user = (text) => ({ role: "user", content: text, timestamp: 1 });
const assistant = (content) => ({ role: "assistant", content, timestamp: 2 });
const text = (value) => [{ type: "text", text: value }];
const compressCall = assistant([{ type: "toolCall", id: "c1", name: "compress", arguments: {} }]);
const toolResult = (panel, isError = false) => ({
  role: "toolResult",
  toolCallId: "c1",
  toolName: "compress",
  content: text(panel),
  isError,
  timestamp: 3,
});
const stoppingResponse = assistant(text("Nothing worth compressing — the recent messages are already covered."));

function event(messages, { toolResults = [], outcome = "completed", entries = [] } = {}) {
  return {
    type: "turn_end",
    outcome,
    entries,
    toolResults,
    message: messages.at(-1),
    context: { contextMessages: messages },
  };
}

// The failure case: compress succeeds, then the model stops.
{
  const { pi, turnEnd } = harness();
  install(pi);
  const result = turnEnd(event([user("do the task"), compressCall, toolResult(SUCCESS_PANEL), stoppingResponse]));
  assert.equal(result?.continue, true, "continues after a successful compress");
  assert.equal(result.entries.at(-1).type, "custom_message");
  assert.equal(result.entries.at(-1).display, false);
  assert.match(result.entries.at(-1).content, /continue the user's request/i);
}

// Existing boundary drafts are preserved.
{
  const { pi, turnEnd } = harness();
  install(pi);
  const prior = { type: "custom", customType: "other", data: 1 };
  const result = turnEnd(
    event([user("do the task"), compressCall, toolResult(SUCCESS_PANEL), stoppingResponse], { entries: [prior] }),
  );
  assert.equal(result?.entries?.[0], prior, "keeps entries proposed by earlier handlers");
  assert.equal(result?.entries?.length, 2);
}

// A failed/no-op compress must not continue.
{
  const { pi, turnEnd } = harness();
  install(pi);
  const result = turnEnd(event([user("do the task"), compressCall, toolResult(FAILED_PANEL), stoppingResponse]));
  assert.equal(result, undefined, "no continuation for a 0-block compress");
}

// The model already resumed with tool calls, then finished normally.
{
  const { pi, turnEnd } = harness();
  install(pi);
  const bashCall = assistant([{ type: "toolCall", id: "b1", name: "bash", arguments: {} }]);
  const bashResult = { role: "toolResult", toolCallId: "b1", toolName: "bash", content: text("ok"), isError: false };
  const finalResponse = assistant(text("Done."));
  const result = turnEnd(
    event([user("do the task"), compressCall, toolResult(SUCCESS_PANEL), bashCall, bashResult, finalResponse]),
  );
  assert.equal(result, undefined, "does not continue once the model resumed on its own");
}

// Idle compact runs are meant to stop after compressing.
{
  const { pi, turnEnd } = harness();
  install(pi);
  const idle = { role: "custom", customType: "acp-idle-check", content: "[ACP idle compact]", timestamp: 1 };
  const result = turnEnd(event([idle, compressCall, toolResult(SUCCESS_PANEL), stoppingResponse]));
  assert.equal(result, undefined, "idle compact must stay quiet");
}

// Errors and aborted turns stay hard exits.
{
  const { pi, turnEnd } = harness();
  install(pi);
  const messages = [user("do the task"), compressCall, toolResult(SUCCESS_PANEL), stoppingResponse];
  assert.equal(turnEnd(event(messages, { outcome: "aborted" })), undefined);
  assert.equal(turnEnd(event(messages, { outcome: "error" })), undefined);
}

// A turn that still has tool results is already continuing naturally.
{
  const { pi, turnEnd } = harness();
  install(pi);
  const result = turnEnd(
    event([user("do the task"), compressCall, toolResult(SUCCESS_PANEL), stoppingResponse], {
      toolResults: [{ role: "toolResult", toolCallId: "c1", toolName: "compress", content: text(SUCCESS_PANEL) }],
    }),
  );
  assert.equal(result, undefined, "tool results already trigger the next turn");
}

// The second stopping response after our continuation must not loop.
{
  const { pi, turnEnd } = harness();
  install(pi);
  const continued = turnEnd(event([user("do the task"), compressCall, toolResult(SUCCESS_PANEL), stoppingResponse]));
  const nudge = { role: "custom", customType: "acp-continue", content: continued.entries.at(-1).content, timestamp: 4 };
  const secondStop = assistant(text("All done."));
  const result = turnEnd(event([user("do the task"), compressCall, toolResult(SUCCESS_PANEL), stoppingResponse, nudge, secondStop]));
  assert.equal(result, undefined, "continuation does not repeat");
}

console.log("acp-continue: all checks passed");
