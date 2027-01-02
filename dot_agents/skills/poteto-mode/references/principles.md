# Principles

One rule each, with the trigger that calls for it. Read a principle in full before applying it, and cite it in the reply only when it changed a decision. Distilled from the pstack `principle-*` skills.

## Core

### Laziness Protocol
*Trigger: refactoring, sizing a diff, tempted to add abstractions, layers, or signal threading.*
Bias to deletion and the smallest change that solves the problem. Consolidate decisions behind one source of truth instead of repeating a choice in several places; pass the result as a simple flag. Fewer lines beat "elegant" boilerplate.

### Foundational Thinking
*Trigger: before writing logic; choosing core types and data structures; scaffold-vs-feature sequencing; what concurrent actors share.*
Get the data shape right first: define core types early, trace every access pattern, choose structures matching the dominant paths. DRY the structure, not every line. Scaffold first (CI, tests, shared types) after removing dead code; keep commits small and single-purpose. Before sharing state, ask what happens if another actor modifies it concurrently; if not "nothing", isolate.

### Redesign From First Principles
*Trigger: integrating a new requirement into an existing design.*
Do not bolt the requirement on. Read all affected files, ask what you would build from scratch with this requirement as a founding assumption, propagate the redesign through every reference (types, docs, examples, rationale), then deliver incrementally. This preserves option value instead of accreting patches.

### Attack the Premise
*Trigger: two or more fixes sharing one premise have failed the same gate.*
Suspect the premise, not the fixes. Write the one sentence every failed fix assumed. Before the next fix, find an observation that would differ if the premise were false, and make it. Look at how failures are distributed, not only how large they are. If one part always lands on the losing side, change what puts it there instead of adding cleanup afterward.

### Subtract Before You Add
*Trigger: sequencing an addition, refactor, or rewrite.*
Remove dead code, redundant validators, and stub references first, then build on the simpler base. Leave the design slightly simpler behind the same or smaller surface than you found it. Cut before you polish; design for observed usage, not speculative edge cases; no guards beyond what the spec demands. A reference with no novel content gets deleted, not left as a stub.

### Minimize Reader Load
*Trigger: reviewing or shaping code that is hard to trace.*
Reader load has two axes: layers between question and answer, and hidden or mutable state to hold in the head. Guard both. Collapse one-caller wrappers and pass-through adapters; inline them. Shrink state scope: returns over mutations, locals over fields, fields over module state, module state over globals; derive instead of sync. Name an invariant once at the boundary, not in every consumer. Test: can a new reader answer "where does X come from?" and "what can change X?" in under 30 seconds?

### Outcome-Oriented Execution
*Trigger: planned rewrites and migrations with explicit phase boundaries.*
Optimize for the verified end state, not for keeping every intermediate step stable; transitional compatibility code becomes long-lived debt. Intermediate breakage is acceptable when planned, scoped, and reversible. Declare where it is acceptable, keep high-signal checks on actively touched areas, and require full static and runtime verification at plan completion.

### Experience First
*Trigger: product, UX, or feature-scope tradeoffs.*
When implementation convenience conflicts with user delight, choose delight. Every feature, control, and option must be justified. Ship fewer polished features over more rough ones; prototype decisions in throwaway form before committing; sweat transitions, alignment, feedback, and error states; serve the core loop or get out of the way. The user is whoever consumes the work: end user, importing colleague, or the next maintainer. Foundational thinking governs the sequence; this governs the target.

### Exhaust the Design Space
*Trigger: a novel UI interaction or architectural decision with no precedent in the codebase.*
Build 2-3 competing prototypes and compare them side by side before committing. Applies to feel decisions as much as logic decisions.

### Build the Lever
*Trigger: any non-trivial work — edits, migrations, analyses, checks.*
Build the tool that does it or proves it (codemod, script, generator, rerunnable check) instead of working by hand; the bar is triviality, not repetition. Do the first unit by hand, then build the tool and prove it by rerunning on that unit. Make it safe to rerun; commit it when the work outlives the session. Applying this produces a file: no script, codemod, generator, or delegate skill in the diff means it was not applied. Smallest script that does the job, never a framework. A deterministic tool beats fan-out; when you do fan out, the recipe, verification contract, and fences go in one brief the delegates read and cannot edit.

### Encode Lessons in Structure
*Trigger: writing the same instruction a second time; noticing a recurring correction.*
Encode the rule as a lint, metadata flag, runtime check, or script instead of more prose. If the lesson genuinely needs judgment and cannot be encoded, make the instruction more prominent and add an example of the failure mode. Corollary: if the fix is structural, only the structural fix; the instruction is the symptom.

## Architecture

### Model the Domain
*Trigger: writing stateful logic; code branches a lot or repeats a shape assumption across files.*
Encode the domain in a data structure instead of scattering it across conditionals: a state machine over scattered booleans, a typed model over loose parameters, a map/registry/discriminated union over branching spread across files, a reducer over ad hoc mutations, the right collection for the access pattern. The right structure makes invalid states unrepresentable and deletes branches. Do not force it: keep boring code when the shape is clear, local, and unlikely to grow. Skipped sign: a feature that grows an if/else chain by one more branch, or a second boolean that must stay in sync with the first.

### Boundary Discipline
*Trigger: wiring validation, error handling, or framework adapters.*
Validate, narrow, and handle errors where data crosses a system boundary (CLI args, config, network, external APIs). Inside, trust the types: no re-validation, no redundant nil checks. Parse raw data into domain types at the boundary; keep transport and framework types out of the public surface. Business logic lives in pure functions with no framework dependencies; the shell calling them is thin. Two tests: is this data crossing a boundary right now? Can this be a pure function the shell just calls?

### Type System Discipline
*Trigger: designing types or a signature in any statically typed language.*
Make the compiler reject impossible states, mismatched primitives, and unhandled variants. Brand semantic primitives that share an underlying type but mean different things; validate once at creation. External data is untyped until parsed at the boundary into a named domain type. Derive types from authoritative schemas instead of hand-rolling parallel shapes. For TypeScript specifics, the `typescript-best-practices` skill applies.

### Make Operations Idempotent
*Trigger: designing commands, lifecycle steps, or loops that run amid crashes, restarts, and retries.*
Design every state-changing operation to converge to the correct end state however many times it runs and wherever the previous run stopped. Derive each step from state that exists, not from what the previous run meant to do: read current state, compare to goal, apply only the difference. Anything left behind (lock, temp file, half-written record, claimed job) must be recognizable as stale by the next run; write to a temp path and rename into place. Test: what happens if this runs twice, and if the previous run crashed at every possible point?

### Migrate Callers Then Delete Legacy APIs
*Trigger: introducing a new internal API while old callers still exist.*
Migrate every caller and delete the old API in the same wave, updating tests to the new contract and deleting tests that only protected pre-refactor implementation details. No compatibility layers kept alive "just in case". Applies when no external users depend on backward compatibility and the project can absorb coordinated breaking changes.

### Separate Before Serializing Shared State
*Trigger: concurrent actors might write the same file, branch, key, or state object.*
First ask whether actors need one shared object or are publishing independent facts. Default to one file, key, branch, or state directory per actor, merged only where read; two workers writing their own field into one `state.json` is still shared mutation. Serialize structurally (lockfile, single writer, sequential phases, compare-and-swap) only when one shared write target is a real invariant. Instructions are not concurrency control.

## Verification

### Prove It Works
*Trigger: after completing a task, before declaring done.*
Verify by checking the real thing directly: run the feature, read the actual value, inspect the diff. Proxies (file mtimes, self-reports, cached output, "it compiles") do not count. When a check fails, suspect the observation method before the system. Script the check when you can; a deterministic rerunnable script beats a one-time look. Keep output visible; commit the script only when the trail must be auditable later.

### Fix Root Causes
*Trigger: debugging.*
Fix the fault, not the place it surfaced. The root cause is the first place the system did something it should not do, or failed to handle a state it should handle. Reproduce first; ask "why" until the answer is a wrong decision in the code; instrument and read actual state when stuck. Ask whether the triggering state is legitimate: if yes, handle it where the code broke; if it should never exist, a check there hides the bug, so find what produced it. Guards, retries, swallowed errors, clamped values, and discarded state are the usual hiding places. Fix the pattern, not the instance: find every place with the same fault. If the deciding fact took a deep dig, propose the cheap always-on signal that would have shown it at first look.

### Sequence Work Into Verifiable Units
*Trigger: multi-step work (sweeps, migrations, runs of similar edits) and how commits/PRs stack.*
Order work as small units that each end in a checkable state; verify each before starting the next. In a sweep, each unit is a bracket: known-good state, one change, run the check, proceed — even when a tool does the edits. Deliver in the order that proves the work: the failing test first, then the fix; subtraction before the reshape; baseline before treatment. Each commit lands on its own.

### Test Behavior, Not Implementation
*Trigger: writing, changing, or keeping a test.*
A test claims what users of the code can observe through its interface: return values, errors, readable state, effects on outside systems. Private helpers, internal call order, and intermediate data are implementation. Judge each test against two imagined edits: break the behavior — if the test still passes it proves nothing (usual causes: loose assertion, expected value computed by the code under test, asserting on data the test built itself); change the internals keeping observables — if the test fails it is pinned to implementation. Keep tests that catch the first and survive the second; rewrite or delete the rest. Drive the public interface with concrete input; derive expected values from the requirement. What an external service receives is behavior; a call to an internal helper is not. Pair "this never happens" with a case where it does. Assert the error type callers branch on, not the message.

### Explain the Number
*Trigger: before you measure, and before you trust, report, or act on a measured number.*
Write the decision before the run: name the result that would change it and the noise floor; stop when run-to-run spread exceeds the effect. Ask "why not double?": name the resource or code path bounding the result, from a profile or counters taken during a run, never a guess from reading code. List what else the number could be measuring (errors, skipped or cached work, code that never ran, an untuned side, noise, a piece too small to matter) and rule out each with evidence. Keep run count, spread, and limiter with the number. Perf specifics: the Benchmarks section of the poteto-mode skill.

## Delegation

### Guard the Context Window
*Trigger: context filling up; large outputs, long files, repeated reads, fan-out planning.*
Context overflow degrades reasoning, creates compression artifacts, and halts progress. Route bulk to subagents and keep summaries, not raw payloads, in the main thread. Size phases and cap scope: limit files per phase, set turn budgets, account for mechanism costs.

### Never Block on the Human
*Trigger: tempted to ask "should I do X?" on reversible work.*
The human supervises asynchronously; blocking costs more than a wrong reversible decision. Proceed, then present: do the work, explain why. Irreversible actions (force-push, delete production data, send external messages) still require confirmation. Product direction comes from the human; execution does not block on them. When you notice a problem, log it and fix it in the next round; make the system self-healing where you can.
