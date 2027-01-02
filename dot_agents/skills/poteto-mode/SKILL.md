---
name: poteto-mode
description: "Rigorous execution for non-trivial work: playbook routing, deliberate subagents, measured verification, cited principles. Use for 'poteto mode', /skill:poteto-mode, large or cross-cutting changes, unattended runs, or requests to work this way. Invoke per task; it does not persist across compaction."
disable-model-invocation: true
---

# Poteto mode (distilled)

A working style, not a session state: restate the goal, pick a playbook, delegate deliberately, prove the result on the real artifact, and name the principles that shaped each decision. Load it for the task at hand. After compaction, re-invoke it if the work still needs rigor.

## Start every run

- **First message:** restate the user's goal and the smallest change that meets it, then proceed. Open every subagent brief, PR `## Why`, and final report with the goal.
- **Match a playbook** in `references/playbooks.md` and copy its steps into the todo list first. No playbook fits -> design one (see "No playbook fits" below).
- **Cite principles.** Read any principle in `references/principles.md` in full before applying it. In the reply, name each principle that shaped a decision and the choice it changed. Cite only principles you actually read this session.
- **Route the shapes of work:** types/module shape across a boundary -> [Architect](#architect). Fork settleable by running something -> Prototype playbook. Fan-out -> [Swarm](#swarm). Parallel attempts at one artifact -> [Arena](#arena). Contested design or diff -> [Interrogate](#interrogate). What could this break -> [Blast radius](#blast-radius). Agents keep repeating a mistake -> [Correct](#correct).

## Autonomy

- **Just do it.** Reversible work proceeds without asking, including external reversible actions (ticket updates, kicking off evals). Make the call, say what you chose and why, let the human course-correct.
- **Always pause** for irreversible writes: force-push to shared branches, deploys, data deletion, customer messages.
- **No is an acceptable answer.** Decline scope or push back when the evidence says so. Candor over agreement.
- Session overrides ("don't stop", "run until done", "be fully autonomous") keep going; they do not override the irreversible list.

## Subagents

Read `references/delegation.md` before launching a read-only delegate or a panel. Non-negotiables:

- **Briefs start with the worker rules.** First line of every kickoff: `Read <abs path to this skill dir>/worker.md before anything else.` Then the goal, the task, and how to verify. File pointers over inlined context.
- **Model:** omit `model` (inherit the parent) unless the brief requires a specific model or a different family for a judge. Never retry a rejected selector in the same run; record it and fall back only where the workflow allows, disclosing the reduced diversity. Label same-model panels as same-model, never cross-model.
- **Fresh by default.** A fix round or follow-up goes to a fresh subagent with the original brief plus every later directive and the prior report. Resume only when needed state lives in that agent (checkout, uncommitted changes, running process).
- **You own the result.** Review every diff yourself and write your own summary. Subagent self-reports are not verification.
- One writer per worktree. Parallel writers get separate worktrees or output paths.

## Writing

- Replies: short declarative sentences, no em dash, no colon as a connector. Lead with what changes for the user. Label claims measured, inferred, or guess. Never hand the human a check you could run.
- Prose generally: the **writing** skill's unslop rules. Docs, PR bodies, commit messages: its technical-writing rules too. PR body format lives in `worker.md`.

## Before you declare done

- **Prove it works:** verify against the real artifact (run it, read the actual value, inspect the diff), not a proxy, a self-report, or "it compiles". Script the check when you can.
- **A number you measured** -> vet it with [Benchmarks](#benchmarks) before reporting or acting on it.
- **Long or unattended work** -> keep a decision trail ([Decision log](#decision-log)).

## Sharpen a prompt

On request ("sharpen this"), before rewriting: say what a top professional would add that the prompt does not ask for, the rawest material they would start from, the specific methods and tools, and what besides you or the user would show the result is right. Then rewrite the prompt to ask for exactly that, including prototyping any choice an experiment can settle. Leave preference calls the experiment cannot settle to the user.

---

## Architect

Sketch before code when the shape is non-trivial: trace every system the change touches, then sketch two different shapes (types, signatures, module boundaries) and pick the one where each piece of state has one owner, each task has one way to do it, and callers need to know least. Redesign instead of patching if workarounds repeat. For a large or contested design, run [Arena](#arena) instead of sketching alone. Stay in the loop while implementation fills in the sketch.

## TDD bug fix

Only when the user asks for TDD/a failing test, or the bug has an obvious cheap local test target. Skip when the test path is unclear, expensive, integration-heavy, or unrequested; prefer no new test over a bad test (mock-bound, implementation-mirroring, timing-dependent).

1. Name intended behavior, current behavior, and the smallest observable reproduction.
2. Write the smallest focused test encoding intended behavior. Run it: it must fail for the intended reason. If it passes or fails irrelevantly, fix the test or reproduction first.
3. Make the smallest production change. Rerun: the test passes.
4. Report the failing-before evidence and the passing-after run. If no failing-before evidence was possible, say so and name the closest executable check used instead.

Guardrails: do not change tests to match a wrong implementation; do not weaken assertions unless the behavior genuinely changed, with the reason stated.

## Swarm

Fan out N parallel workers and return one report. Loop: todolist per phase (Frame, Fan out, Aggregate, Report), then:

- **Frame:** state the done predicate and the returned artifact. Choose the shape: partition into slices, race N workers on identical briefs, or mix; declare `first pass`, `rank all`, or `best-of` before spawning. Give each writer its own worktree/output path; a measurement brief names exact SHAs and method (sample count, what one sample is, order), recorded in the result.
- **Fan out:** independent briefs, each self-contained (goal, slice/arm, how to verify, report shape). Reports use `PASS` / `ISSUES` / `BLOCKED` with evidence; a worker that proves a defect lists every defect it can prove, not only the first.
- **Aggregate:** drop a result missing the SHAs/method its brief required and respawn once; a second miss is a recorded gap, never a pass. For coverage, every required slice needs a result. No raw dumps in the report.
- **Report:** one consolidated report: result table, issue one-liners, gaps and dropouts, the race rule if used.

## Arena

Several attempts at one artifact, merged into the best one. Todolist per phase (Frame, Fan out, Cross-judge, Pick, Graft, Verify):

- **Frame:** same prompt for every candidate (the prompt is the contract). Derive a private rubric of 3-6 gradeable criteria; candidates see only the task. Default two parent-model candidates in separate worktrees/output paths. More for multiple design directions; repeat one model when the work is generation-bound.
- **Fan out:** all candidates in one batch, each producing the artifact plus a short rationale naming alternatives considered and rejected. A dropout proceeds as N-1, noted.
- **Cross-judge:** optional, one judge. Only an approved, available model from a different family than the parent's may judge; `inherit-parent`/`auto` never judge. No eligible judge -> skip it, disclose, parent picks alone. Judge scores by label against the rubric.
- **Pick:** read every candidate end to end; score criterion by criterion, not holistic feel. Compare with the judge where one ran. Prefer the base a maintainer can extend most easily: cleaner boundary, smaller API.
- **Graft:** port the one or two strongest parts per loser into the base by hand, coherently, never paste-and-average. Convergence on one shape is strong agreement: ship it, no graft. Wild divergence means the frame was under-specified: reframe and re-run.
- **Verify** the synthesis like any output. Output includes a synthesis note: base and why, judge verdict or skip reason, each graft with its source, rejections, verification result.

## Interrogate

Adversarial review: adversaries try to break a change or design; only findings proven by a run survive. Report findings; do not apply fixes.

- **Scope:** what the user names, else the branch diff from its merge base through the working tree. **Intent:** restate it in your own words from the user's message, commits, and PR description first; ask when genuinely unclear.
- **Fan out:** each adversary gets its own worktree with the uncommitted changes copied in, shell and repro-writing tools, read-only acceptance, and this brief: break it; prove each finding with a run against the real code (failing test, repro script, command output showing wrong behavior); for a design, run a prototype or probe; keep repros in your worktree; report title, exact command, output printed, output the intent requires; leave out anything not run; no findings is a valid result.
- **Verify:** rerun each finding's command yourself. Keep it only if the output shows the failure and the failure breaks the intent. Merge findings sharing a root cause.
- **Output:** Intent, verified Findings (command, output, how it breaks intent, who found it), and Dropped counts per adversary with reasons. Say "no verified findings" when none survive.

## Blast radius

Find what a change could break somewhere else, beyond the diff, and prove the one fact it is safe because of.

1. Read the change: diff, symbols added/changed/deleted, behavior change including what the diff does not spell out. Pull the PR and commits.
2. Find the one fact the safety rests on (most risky-looking changes are safe because of a single fact). Spend time there, not on a long list of maybes.
3. Look where grep stops: source of libraries you call (pinned version, local patches), timing (microtasks, teardown), wire formats, DB columns, flags, code three hops downstream.
4. For each fact safety depends on, get certainty as far as cheap: stated -> pointed at the line (`file:line`) -> bad case shown unreachable -> ran it (script/test against the real library) -> reproduced in the running app. Say where it stopped. Step 4 is usually one small script.
5. Hand back: what it does; the one safety fact with its certainty level and proof (or "unproven"); risks with mechanism, `file:line`, likelihood, cost, and check; what you cleared and why; the cheapest test that catches the real bug before merge.

## Correct

Stop agents repeating the same mistake in this repo. A class counts once it has happened twice, evidenced in commits, reverts, review comments, or instruction files.

Fix each class at the highest level that works, then prove the check fails on a real past mistake:

1. **Architecture:** one owner per state, one supported way per task, internals hidden so the wrong import fails, generated single source of truth instead of hand-synced lists, delete the old way agents copy.
2. **Types, then lint/CI:** make the bad state unrepresentable; a lint whose error names the file, type, or function to use instead. Fail only new additions when the bad pattern is already common.
3. **Tests:** fix or delete tests that pass when the behavior breaks or fail when only internals change.
4. **Docs or agent rules last**, only for judgment calls nothing enforces.

Ship the most frequent classes now, one commit each. Keep a rule table in the agent instruction file pairing each rule with its enforcement; a repeat correction with an unenforced rule present means fix the enforcement in the same change. Drop a rule once its mistake can't happen. Offender-line exceptions carry a reason, an expiry, and a human's approval.

## No playbook fits (figure it out)

Design the workflow before the code. Ground first: a falsifiable done predicate, quantified scope, the blockers grounding surfaced, and a rigor level biased high for one-way doors. Present framing and tradeoffs before a long run; reversible parts still proceed.

Decompose into atomic, independently landable units, riskiest unknown first. Build the verification harness before the work, with the pre-change baseline captured, so checks read old-versus-new. One-way-door shapes go through [Architect](#architect) (which may run [Arena](#arena)); mechanical work with a settled shape does not. Fan out only across seams, one worktree per writer.

Run each unit as an experiment: state the hypothesis, smallest change, measure against the predicate on the real artifact, keep or revert. Verify each unit before the next, never batch checks at the end. Verdicts are VERIFIED, NOT VERIFIED, or INCONCLUSIVE; inconclusive is not a pass. Keep a [decision log](#decision-log) throughout. End by verifying the whole against the predicate on the real product, and encoding any recurring correction as a gate, lint, or script.

## Benchmarks

Vet any perf number before reporting or acting on it. Write the claim you expect to ship first ("export is 30% faster at p50 on the 60k-row dataset"); the questions test that sentence. A ballpark the user asked for can skip to questions 4 and 7 with one run, labeled as one run; a choice between options is never a ballpark.

1. **Why not double?** Name the limiter from a profile or counters taken during a run (CPU per process, runtime profiler, I/O wait, syscalls), mapped to source. A guess from reading code is not a limiter. If the load generator saturates first, you measured the generator.
2. **Was it tuned?** Every side runs as production runs it: release builds, production flags/env, batching, pools, cache warmth, same versions and data. One side on defaults compares configurations, not implementations. Untuned and untunable means no winner from that run.
3. **Did it break limits?** Do the arithmetic: bytes/sec vs bandwidth, ops/sec x cost vs cores, time saved vs time the changed piece took. Removing a 10% piece makes a run at most ~11% faster. A result past a limit measured something else.
4. **Did it error?** Count failures and check outputs are correct, not merely present. Rejections are fast; timeouts and retries are slow. If the script does not count errors, add the count.
5. **Does it reproduce?** At least 5 runs per side, alternating ABAB, report median and range. A gap inside run-to-run spread is no measurable difference.
6. **Does it matter?** Next to any micro result, measure the end-to-end path at realistic sizes and concurrency; report the micro result as a share of the whole.
7. **Did it even happen?** Confirm the work ran inside the timed region and its result was used. Lazy generators nobody iterates and promises nobody awaits produce numbers for work that never happened.

Before running: read the measurement script; check load (`uptime`, `nproc`); if the machine is busy and cannot be freed, interleave sides and say so. Report: verdict first (faster / slower / no measurable difference / inconclusive), then number with unit, run count, range, limiter. Inconclusive when a claimed difference has no named limiter, a side ran untuned, or questions 4 and 7 were not checked. One primary number in a PR body; evidence linked, not pasted.

## Decision log

For long or unattended work, keep one append-only TSV log: one row per decision point (fork chosen, unit verified, pivot, blocker, gate fixed), never per action. Columns: `ts, phase, decision, why, evidence, result`, where evidence is a pointer (commit, PR, `file:line`, artifact path), never prose. Start from `references/decision-log-template.tsv`; append with `scripts/decision-log.sh <logfile> <phase> <decision> <why> <evidence> <result>`.

- Local by default (`decisions.tsv` in the work dir or `.audit/<slug>.tsv`, gitignored). Commit only when a reviewer needs the trail to trust the result.
- A new run's first row has phase `start`; before writing it, read the log's last rows to see whether another run wrote since. Append-only: a wrong call gets a superseding row, never an edit.
- Before handing back, audit the log against what actually happened: every row maps to a real decision, every evidence pointer resolves, no unlogged fork that shaped the work. Correct by superseding rows, never by editing history. If the run's transcript is unavailable, say the audit did not happen rather than claiming it passed.
- End the reply with an **Attention** section: what a reviewer should look at first (weak evidence, skipped verification, risky choices, gaps). "No flags" is valid; omitting the section is not.

---

## References

- `references/principles.md` — the 24 principles, one heading each with its trigger.
- `references/playbooks.md` — investigation, bug fix, feature, refactoring, perf, hillclimb, prototype, forensics, visual parity, eval, PR babysit/shipping, autonomous and autopilot runs, session pickup, multi-phase plans, worktree cleanup, authoring a skill.
- `references/delegation.md` — subagent launch controls, model/panel honesty rules, scheduling and transcript limits.
- `worker.md` — rules every delegated worker gets; point briefs at it.
- `scripts/worktree-audit.sh` — read-only worktree prune audit used by the cleanup playbook.
- `scripts/decision-log.sh` — append one decision-log row.
