---
name: verify
description: "Create and maintain a project-local verification skill that drives the real app the way a user does, and a formal verification skill (model checker, prover, or verifier on code) for properties tests rarely reach. Use for \"make a control skill for this repo\", \"audit the verify skill\", \"model-check this race\", \"prove this invariant\", or \"is the model still true to the code\"."
disable-model-invocation: true
---

# Verify

Four modes. Create writes a project-local skill for the next agent, who reads it cold mid-task. Maintain keeps an existing one honest. Formal modes cover properties (ordering, invariants, memory safety) where tests sample cases instead of checking every case in a stated scope. Write generated skills for an agent who has never seen the app: no placeholders, real commands, real nouns.

## Mode: create verification skill

Generate `.pi/skills/verify-<app>/SKILL.md` tailored to this repo.

Interview the repo, not the user. Answer from the codebase; ask only what you cannot observe:

- **Surface:** what does a user touch (web UI, CLI/TUI, desktop, API, mobile, library)? Pick the primary one, note the rest.
- **Run:** how does the app start locally? Prefer the repo's documented dev command. Note ports, env vars, seed data, auth.
- **Drive:** how can an agent interact programmatically? Existing harnesses first (Playwright/Cypress, expect scripts, PTY helpers, curl-able endpoints, debug port), then a generic recipe (browser/CDP for web and Electron, tmux/PTY for CLI/TUI, plain HTTP for services).
- **Observe:** screenshots, transcripts, response bodies, logs, exit codes, DB state.
- **Isolate:** can two instances run side by side (ports, data dirs, profiles)? If not, the skill must say so: refusing to double-drive a shared instance beats corrupting the user's session.

If the checkout does not build or start as-is, fix that first or report it precisely. A missing asset that startup needs but the app never serves may be created by the skill as clearly marked verification scaffolding, removed in cleanup.

Generated `SKILL.md` needs frontmatter (`name: verify-<app>`, `description` naming app, surface, and when to reach for it; without frontmatter the skill never registers) and these sections, grounded in the interview:

- **Launch:** exact start command, how to tell it is ready (log line, prompt), teardown. Must reach a usable state from an empty data dir, migrations and seed included. Ready means usable, not just answering: a DB health check can pass while init scripts still run. Short-lived CLI/TUI: build once, then each drive in its own isolated PTY/tmux session.
- **Doctor:** one read-only check answering "is this instance worth driving?" (process up, right version/build, port owned by us, auth valid). Run first whenever anything looks off.
- **Drive:** harness recipe with real selectors/commands from this repo. Prefer stable handles (ARIA labels, data attributes, prompt strings, route paths) over coordinates and tab order.
- **Evidence:** what to capture and where. Standards: exercise the real user path, not internal setters or test-only endpoints; capture the action and the resulting state; verify side effects (files, rows, messages) alongside what is visible; mocks only where a production boundary already isolates the external system. When the safe path is a dry-run or test mode, verify what it actually skips by observing (files, network, git refs), not by trusting its name: some dry-runs still touch the network or open a browser.
- **Cleanup:** tear down instances the run created. Never kill by process name; kill what you started. Cleanup removes instances and scratch state, never the evidence: proof artifacts survive in a location the skill names.
- **Helpers:** any shipped script is executable and its invocation is shown in the skill body.

Seed the feature map: `.pi/skills/verify-<app>/features/README.md` plus one file per user-facing feature (top 3-5 to start), following `references/feature-map-example/` in this skill. Each file answers from the user's point of view under four H2s: `Sub-features`, `How to get to it (user POV)`, `Driving it with <harness>`, `Gotchas`. A missing seed precondition is reported as a failure with the reason in `Gotchas`; never weaken the journey to make it pass. A proof driving one convenient entry point is incomplete when the map lists others.

Prove the generated skill before handing it over: run its own instructions end to end once (launch, doctor, drive one mapped feature, capture evidence, clean up), then confirm the evidence still exists after cleanup. Run cleanup after every failed iteration too. A skill never executed is a draft. If you proved it in a stand-in (container for a fresh VM, local stack for a remote one), list every setup step the stand-in did that the target will not; those stay unverified.

Close by pointing the user at the maintain mode of this skill to keep the map honest.

## Mode: maintain verification skill

Keep a generated verification skill and its feature map honest. The unit of rigor is the feature: cover every feature file from source and exercise every feature live, without terminalising every bullet.

Outcomes, pick one and say which: **clean** (full coverage, nothing to ship, no PR), **changed** (one PR of proven corrections), **blocked** (coverage could not finish or a proven fix could not ship safely; say exactly what blocked it).

Edit scope: only the verification skill's own directory. Never edit product code in a run. Behavior the map describes that the app no longer does is doc drift (fix the map) or a product regression (report it, do not paper over it).

1. **Locate:** the project-local skill with launch/drive sections and a feature map (usually `.pi/skills/verify-*/`). Several candidates: ask. None: stop, point at create mode.
2. **Index hygiene:** read the map README, glob sibling files, fix missing, extra, duplicate, or dead entries.
3. **Source wave:** one read-only subagent per feature file, concurrently, never driving or editing. Each returns: feature summary / source entry points / likely drift with citations or none / one live-verification recipe.
4. **Reconcile:** every feature file has a summary. Merge recipes into as few app states as practical. Spot-check cited drift. Sweep recent churn for user-facing surfaces missing from the map; require a concrete source path before calling one missing.
5. **Live pass:** required even when source looks clean. The coordinator owns all driving, following the skill's own launch model (one long-lived instance serially, or a fresh isolated session per drive). Hold three invariants whatever fails: (1) never drive an instance you have not health-checked since it last did something surprising: doctor before first drive, per fresh session where sessions are the unit, again after any failed drive; where doctor cannot see the failure (wedged UI on a healthy process), reset or relaunch. (2) Evidence captured so far survives every cleanup, checked at its named location. (3) Nothing a drive started outlives its usefulness: clean failed-iteration residue whether the session is stuck, exited, or shared (shared instance: clean the residue, not the instance). A doctor failure caused by skill drift is drift: fix it in scope, retry once, then call it `blocked`. An unreachable feature is `verified-unreachable` only with the concrete prerequisite and the route attempted. Any harness fix is re-driven live before it ships. Final teardown after the last drive, including re-proofs.
6. **Triage:** wrong user-POV description is drift, fix it. Behavior the harness cannot drive is a harness gap, fix it (helpers executable, invocation documented). Actually broken app behavior is a product gap: record it, keep it out of the PR.
7. **Ship or stop:** changed means one PR of proven corrections, re-read every changed file first. Clean or blocked: no PR, honest coverage report. Keep run notes in a scratch location; do not commit them.

## Mode: create formal verification skill

Find where a bug costs the most and tests reach the least, verify one property, leave a project-local skill so the next agent can recheck a change against it.

**Choose the target from the code.** Ask only what you cannot observe. If the user named an area or bug, start there. A good target is a promise the code makes where a break harms users and tests rarely reach the breaking case. Choose the strongest such target, not the easiest to verify.

**Let the question choose the tool.** Pick the cheapest tool that answers it: model checker, proof assistant, SMT-backed verifier, or another. Bad event ordering usually suits a model checker over a small model of the design; TLA+ is the default for that in any language. Behavior for every input (memory safety, overflow, data-structure invariant) usually suits a verifier that runs on the code. No verifier on this language: say so, and test the real code with generated inputs, not a hand model. A property that must hold at every size may need a proof. Prefer a tool repo developers can install and run; tell the user why you chose it.

**What makes it good:**

- **True to the code.** Every model part points to code a reviewer can open. One indivisible step in the verification is one indivisible step in the code. Names come from this repo.
- **Able to fail.** Show each property failing on a broken variant (removed check, reordered step). A check never seen to fail proves nothing.
- **Findings stay findings.** Current code breaking the property is reported with the counterexample in the code's terms. Do not weaken the property or model until it passes. Do not change product code unless asked.
- **Honest about scope.** State what is verified, under which bounds and assumptions, and what is left out. A pass covers the model or bound, not the whole system.
- **Readable without the tool.** Property and harm in one plain sentence each. Counterexample as a short step sequence in the code's words.
- **Cheap to rerun.** One command, reproducible tool version, short enough that the next agent runs it on every relevant change.
- **Kept in step.** Record covered files/functions and the commit last confirmed in sync. Tell the next agent to move the sync commit forward only after confirming the verification describes the code at the new commit.

Generate the project-local skill with frontmatter naming the area and when to use it. From the skill alone the next agent must tell whether a change touches verified code, run the check, tell a real bug from a modeling error, and update the verification for intended changes. No placeholders. For a TLA+ check, have the next agent read every result directly from the checker's output: the shortest violating trace in plain words on failure; "no violation in scope" wording on pass. Do not copy tool commands beyond the repo's own rerun command, and never claim the pass covers code outside the stated bounds.

Prove it: follow the generated skill once on a scratch change that breaks the property in the real code. It must catch the break. Drop the scratch change; confirm back at the starting state (passing, or failing only on reported findings). A skill never run is a draft. Fix the skill or verification, not the scratch change.

Hand off: what was verified, tool and why, bounds, findings in plain words, how to run it, what it does not cover. Suggest a second target only if you found a close one. Point at the maintain mode below for changes that skipped rechecking.

## Mode: maintain formal verification skill

Bring a formal check back in line after code changed without rechecking it (merges, edits made without the skill, accumulated drift). A stale check can keep passing while describing code that no longer exists; that pass is the dangerous case.

Outcomes per check, say which: **in sync** (nothing since last sync alters what the check describes; passes), **updated** (verification now describes current code; passes), **bug** (verification describes current code and the code breaks the property; a finding about the code, not drift), **blocked** (could not be brought in line or run; say why). A check can be both updated and bug.

Edit scope: only the verification (models, harnesses, property files, verify skill). Never product code unless asked. Never weaken a property to make it pass.

1. **Find the checks** by what they do: a project skill running a model checker, prover, or verifier against named code. Collect per check: property, covered code, bounds and assumptions, run command, last sync commit. None exists: stop, point at create mode. No sync commit recorded: use the last commit that changed the verification files, and say so.
2. **Run as-is** once before changing anything. A pass means the old description still holds, not that the code is correct. Do not classify a failure until step 5.
3. **Read every change to covered code** from sync commit to HEAD, commit messages included. Covered code that moved files or was renamed, split, or merged is still covered. New code touching guarded state counts too. Classify each change: **no effect** (formatting, comments, uncovered paths; check against the model, not the message), **verification no longer describes the code** (step split or merged, branch added or removed, check moved, new path to guarded state, value range changed), **promise changed on purpose** (evidence in the change: doc comment, tests, changelog, commit message; property must change, cite the evidence), **promise may be broken** (no such evidence; treat a following failure as a bug candidate).
4. **Update from the code, not the result.** Rewrite each changed part to point at openable code, one indivisible code step as one verification step. Write the update before rerunning; do not shape it by what makes the check pass. Change a property only for a purpose-changed promise; record old wording, new wording, evidence. Keep bounds unless the change makes them wrong; say so if you reduce one.
5. **Rerun and judge.** Pass: prove the updated check can still fail by breaking the new code the way the property guards against, confirm it catches it, drop the break. Fail: replay the counterexample against real code step by step. A step that cannot happen means the verification is wrong; fix it and say what was wrong. Every step possible means a bug: name the introducing commit, tell the counterexample in the code's words, state the harm in one sentence, attach a cheap test or reproduction against real code as evidence when one exists. Do not commit it to product code.
6. **Update the verify skill:** covered code, commands, bounds, assumptions, sync commit (set to the commit checked; never move it for a blocked check, and say so). Then follow the skill once as the next agent would.

Report per check: outcome, commits read, what changed in the verification and why (code changed shape, or promise changed on purpose with evidence), rerun result and the break used, each bug in plain words (counterexample steps, harm, introducing commit), and what remains uncovered, including new code that should be covered and is not. Say outright which failures were drift and which were bugs. Ship verification updates as their own change, separate from any product fix.
