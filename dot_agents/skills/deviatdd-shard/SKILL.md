---
name: deviatdd-shard
description: Turn an approved epic or a known standalone change into independently acceptable issues and bounded, verifiable tasks.
---

# Shard by outcome

Read the project rules and the current authorized intent. Identify the owner,
revision and protected boundaries. If the outcome depends on an unresolved
shared decision, return that question to the owner before planning around it.

1. Describe what the owner can observe and accept independently. Prefer one
   end-to-end issue over separate storage, API and UI issues that prove
   nothing in isolation. Keep a small standalone issue intact.
   For each split, name what the owner could accept or roll back separately.
   Merge artificial subdivisions that add handoffs without reducing risk.
   Keep distinct task checks even when the issue stays together.
2. For each issue, state the outcome, acceptance examples, exclusions, risks,
   dependencies and replay procedure in the target project. Include an input
   that should expose the bug and nearby behavior that must stay unchanged.
3. Detail only the next ready issue. Start with one falsifiable task. Split
   when checks, authority or rollback differ. Give each task its criterion,
   allowed changes, protected inputs and check. Reuse prior regression cases
   where they still distinguish a real fault. Do not invent commands.
4. Check coverage both ways. Which issue proves each agreed outcome? Which
   outcome justifies each task? Name the check for interactions that isolated
   tasks cannot prove. Resolve gaps, circular dependencies and duplicate work.

## Hand off

Use the project's existing issue format or return a concise ordered list.
Delegate one coherent issue to one implementer when possible. Keep a distinct
RED/GREEN cycle for each behavioral task. Name the uncertainty each task
resolves, the result that changes the next action and an independent check.
Run safe deterministic checks first. Identify blockers and their owners.

Mark where independent judgment is required. Group related tasks for one
review only when project rules allow it and each result can be replayed
separately. Require earlier review for foundational, high-risk or ambiguous
changes and before relying on a new trust boundary. If unsure, pause after
GREEN. Do not combine unrelated outcomes just to reduce handoffs.

Example: one cart issue can cover zero cost and preservation of the missing
quantity default. A separate issue per input would duplicate the same change.
Do not implement, approve or create a parallel tracking system.
