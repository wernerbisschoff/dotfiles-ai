---
name: explain
description: "Use for \"how does X work\", code walkthroughs before changing something, placement/ownership/layering questions, \"teach me this\", \"why does X work this way\", design rationale, regressions, or data-backed thresholds. Also restates the last message, catches the user up in this chat, and recalls recent work across chats. Pick the mode below from the request."
---

# Explain

One skill, several modes. Pick by intent, not by keyword. Write every reply through the `writing` skill's unslop rules: plain words, short sentences, no jargon unless the mode is reframe.

## Mode: how

Use for "how does X work", walkthroughs before a change, and "where should this live / which package owns this / is this the right layer".

- If scope is ambiguous, state your interpretation and explore. The user can redirect.
- Delegate one read-only explorer (see the `poteto-mode` skill's Subagents section for read-only launch rules) with this brief: "You are writing an architectural explanation for a senior engineer. Explore the codebase and write an explanation that a senior engineer unfamiliar with this area could read and walk away with a solid mental model. They should understand the architecture well enough to start working in it confidently. You have read-only access to the codebase."
- Present the result with light edits for clarity or context. Do not substantially rewrite it.
- Default shape when no delegate is warranted: Overview / Key Concepts / How It Works / Where Things Live / Gotchas.

## Mode: why

Use for "why does X work this way", "why we picked Y", rationale, regressions, postmortems, data-backed thresholds.

Answer from the record, not the code. Read the commits and PR discussions that introduced the target and each later change, plus issue trackers or docs if the trail is thin. Cite what the authors wrote. Mark your own inferences as inferences. Say what the record does not answer. Keep confidence hedges intact: a hedge is a finding, not style.

## Mode: teach

Use for "teach me this", "help me really understand X". Runs `how` and `why` and weaves them into one plain explanation.

1. Decide the few things the person should walk away understanding, from why they ask (about to change it, reviewing, debugging, new to it) and what they already know in this conversation. Skip what they plainly know. Put depth where the question is.
2. Run `how` and `why` in parallel for a subsystem; one may suffice for a small change. Do not redo their digging.
3. Start with a plain definition and the common name if there is one, then tie it to the case in front of you: how it works, deeper reasons, edge cases. Give each idea as the problem it solves plus how it works. Prefer walking through what happens as the person does the thing over listing functions. Smallest complete answer first (a sentence or two, not a dense paragraph), then stop. Add layers when asked. No framing labels ("the key insight", "at its core", "TL;DR"), no quizzes, no pacing theater, no flagging a part as tricky or worth slowing down on. Just say it. One-shot with no live human: deliver cleanly, offer to go deeper at the end.
4. For three or more moving parts, build the picture up diagram by diagram: redraw the last diagram and add one part. A single all-at-once diagram is reference, not teaching. Mermaid fits flows where labels carry meaning. For spatial ideas (layout, overlap, scroll, before/after), generate an image with few short labels instead of describing it. A single simple point needs no figure.

Reply is the explanation itself, never a report about what you delivered.

## Mode: bro

Restate your last message in plain human language, no jargon, simply and concisely, like one human talking to another.

## Mode: in-your-own-words

Restate in your own words what you think the user's goals are and what problem they are trying to solve. Say it back before starting work when the request is easy to misread.

## Mode: ketchup

Catch the user up on what changed in this chat since their last message, and list every call waiting on them decidable from the reply alone. Read-only turn. Notifications and subagent results are not their messages. Assume they remember their last message and nothing after it.

- Voice: bro mode. Plain words, short sentences. Say "the tests pass", not "CI is green". Leave out hashes, paths, commands, build numbers, and test counts unless needed to act. Name PRs, branches, and agents by names the user knows.
- Gather: your work since that message, subagent reports, other people's messages, current state of each touched PR/CI/agent. Check each number you show against its source; say so when you correct one. Visuals come only from artifacts that already exist; never start apps or jobs to make one.
- An action item is a call only the user can take (product choice, approval, irreversible action, missing access), including ones raised before their last message. Work you can still do is not an item. Never invent a call.
- Reply: open with one sentence naming what waits on the user, or that nothing does. Summary of what happened under 100 words (one short bullet per thing asked for: outcome and done/running/failed/not checked; true read alone; a visible change with no screenshot is marked "No screenshot yet"). Then at most three lines that change what the user knows or must do, plus any work left that you can do yourself. Then the items: for each, the call, your pick (including anything that must happen first and anything that cannot be undone), link, what it changes for users, evidence behind the pick, risk. One call covering many items: state call and pick once, then riskiest first. Write "unknown" for a needed fact you do not know. Leave out links you do not have. Never cut items to fit a word count.
- Visuals are pictures (screenshots, video, Mermaid, charts). At most six boxes, eight words each. Never draw a status list or a list of calls. Never repeat a fact in text and picture.

## Mode: recall

Rebuild recent working context from chat history, live state, and the shared record, then hand back a tight brief. Use before starting or resuming work, or for "what have I been working on".

1. Route first: one specific prior chat to resume is the `poteto-mode` Session pickup playbook. If the user already gave a full state capsule (paths, branch, change), use it and skip the mining.
2. Lock scope before searching: window ("recent" defaults to 7 days), topic, workspace (default the active one; never read another project's transcripts unasked). State the scope back. Never quietly shrink "all" to "recent N".
3. Fan out over chat history when there is more than a chat or two. Sessions live under `~/.pi/agent/sessions/`; `<slug>` is the workspace path with the leading slash dropped and `/` turned into `-`. Verify the JSONL header's `cwd` and session id before trusting a transcript (see `poteto-mode/references/delegation.md`). Order candidates by real modification time (`ls -t`), grep the topic first, read only matching chats and regions, skip the current chat and obvious subagent/eval/test noise. Each worker returns: topic, user goal, decisions, open threads, struggles and corrections, artifacts (PRs, tickets, branches), citing chat UUIDs. Raw transcripts stay in the workers.
4. Sweep the shared record whenever the topic names a feature, file, subsystem, area, or bug: source control, issue tracker, chats, docs, error tracking. Ask per source: current state, what was tried and did not hold, what users still report. Null results are findings. Skip only for pure activity recall with no named target.
5. Verify surfaced PRs, branches, and tickets against live state with `git` and `gh`. When the answer hinges on what an agent actually did, read the full transcript.
6. Output contract: capsule first (at most 5 bullets), then threads one line each prefixed with exactly one tag (`[merged #N]`, `[open PR #N]`, `[in flight <branch>]`, `[verified, uncommitted]`, `[reverted #N]`, `[planned, not started]`), then at most 5 recurring problems (include user-reported symptoms and reverted fixes), then the single next move. Cut detail before cutting threads. Cite chat findings by UUID, shared-record findings by source. Sanitize private context before any public output.

## Mode: reframe

Teach the expert words for what the operator is building, borrow from neighboring fields, rewrite their description. Start from their files, code, and description, not a summary.

1. If the description names more than one problem, list the two or three it could be, each with the term that names it and the sign that tells them apart. Teach the most likely and say why you picked it.
2. Give 8 to 12 terms ranked by how much each changes what gets built. Per term: word, meaning in one plain sentence, the part of their description it names, one real project, paper, or system using it that way with a link, and what it lets them ask an agent for.
3. Pick 2 or 3 neighboring fields that solved the same shape under other names: what carries over, where the analogy breaks, which terms come back.
4. Name what they did not mention but should care about.
5. Rewrite their description with the new words.

Open every link and confirm it uses the term that way. Cut citations you cannot confirm. No padding.
