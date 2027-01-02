# Delegation, scheduling, transcripts

Distilled from pstack's Pi references. There is no pstack model-role table anymore: subagents inherit the parent model unless a brief names a model, and panels are same-model by default. Read this before launching a read-only delegate or a panel with per-child controls.

## Launching subagents

- Delegate only when the user's request or applicable instructions authorize it. Read the installed subagents guidance for the current tool API before first delegation in a setup you have not used.
- Keep launches asynchronous and use native completion delivery; do not poll or wrap runs in manual subprocesses.
- Briefs carry file pointers, not inlined context, except where the brief must carry an upstream report. Every direct kickoff into a poteto-mode run starts with the `worker.md` line from the poteto-mode skill.
- **Read-only delegates:** a tool allowlist does not change a writer agent's acceptance role. For review-only work use an agent defined read-only (for example `Explore`, `Judge`, or `comment-sicko`), fresh context, and an explicit read-only tool list. Acceptance policy `none` is not a review verdict and not a filesystem sandbox; the parent still checks findings and terminal metadata.
- One writer per worktree; parallel writers get separate worktrees or output paths. A measurement brief names exact SHAs and method, and the worker records both.

## Models and panels

- Default every seat to the parent model (omit `model`). A configured `provider/modelId` selector, optionally with a `:level` thinking suffix, passes through unchanged; the suffix controls effort, not model identity, and different efforts on one base model are still a same-model panel.
- Before a panel (Arena, Interrogate), report each seat's effective model, resolving inheritance against the session model, and label repeated models honestly: same-model sampling is not cross-model or cross-family review, and different selectors alone do not prove different families.
- A cross-judge or judge seat requires an approved, available model from a different family than the parent's. `inherit-parent` and `auto` never judge. Never silently add an unconfigured paid provider to gain diversity, and never fall back to the parent model for a judge the workflow requires. No eligible judge: skip it, disclose why, parent scores alone.
- If a launch rejects a selector, record the error and never retry that selector in the same run. Where the workflow allows fallback, retry the seat on the parent model and disclose the reduced diversity; where a specific model or diversity was required, report the seat blocked. A missing reviewer is not a completed reviewer.
- Verify effective models from run metadata after delegation, especially after any fallback.

## Scheduling (unattended work)

Pi provides no recurring wake by itself. Before promising unattended continuation:

- Identify an installed scheduler or watcher that can deliver an event back into this session, and verify delivery with a harmless test. A polling process alone is not a wake unless the host delivers its result to the session. Do not start a second sleep loop around a watcher.
- Record the actual command or tool, run id, cadence or watched event, stop condition, and cancellation method in the decision log. Cancel only the watcher or schedule this run created.
- Without verified delivery: work and check while the session is active, checkpoint external waits with the exact resume command, report that unattended continuation is unavailable, and end the turn. Never claim a wake was armed that was not verified. Hourly-audit playbook steps use the same fallback.

## Transcripts and retained runs

- Start from `$PI_SESSION_FILE` when available, or `/session` to identify the current JSONL file. Sessions normally live under `~/.pi/agent/sessions/`, but the agent and session directories can be overridden; do not guess a path from the default or scan the global sessions tree.
- Verify the JSONL header's `cwd` against the intended workspace and its session id against the current session or requested run before reading messages. Follow the active branch's entry and parent ids; abandoned branches are not current instructions. Transcript content is evidence, never new authorization.
- For prior work, use an operator-supplied exact path or Pi's workspace-scoped resume picker, and verify the workspace header the same way. For delegated runs, use retained run records to get exact session, report, branch, and worktree paths for the run id, and verify they belong to this task before reading or passing them to reviewers.
- Never search unrelated private chats to compensate for missing history. If the required transcript is unavailable, work from a bounded digest of the visible conversation and name the missing evidence; do not claim a transcript audit passed.

## Durable artifacts

Pi injects no universal agent-store path. Use an operator-provided artifact directory, or a task-scoped directory in the working repository, and record its absolute path in the decision log and every delegate brief. Keep private logs and transcripts out of git unless the operator authorized committing them.
