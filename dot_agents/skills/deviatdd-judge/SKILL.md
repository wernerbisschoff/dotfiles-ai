---
name: deviatdd-judge
description: Independently review a DeviaTDD candidate after GREEN or refactoring, reproduce the evidence and recommend the next action without editing.
---

# Judge — try to disprove the claim

Work as a fresh reviewer, not the implementer. If you authored the change,
request an independent reviewer. Read the project rules and agreed intent
before the implementer's conclusions. Do not edit, repair, approve or deliver.

1. Identify the exact candidate, including uncommitted changes. Compare the
   actual scope with permission. Inspect tests, fixtures, configuration and
   selection as carefully as production changes. Reject stale intent.
2. For changed behavior, establish that RED failed for the right reason and
   the expectation survived GREEN. Missing baseline blocks judgment. For a
   pure refactor, compare against the original behavior instead.
3. Reproduce each claim in the target project. Use an isolated copy of the
   exact candidate when checks write files. Confirm the intended cases ran.
   A tool's own suite, a skipped case or an exit code alone is insufficient.
4. Try a plausible wrong solution. For example, does fixing zero break the
   missing-quantity default? Where safe, replay the check on the pre-fix
   version in a separate copy. Challenge assumptions about mocks and runtime
   settings. Inspect high-risk or poorly specified changes directly.
5. For a grouped review, verify that grouping was authorized and no required
   earlier review was skipped. Check each task's RED and GREEN evidence
   separately. A final passing suite cannot replace a missing comparison.
6. At issue review, replay the relevant cases together on the final candidate.
   Check interactions, earlier assumptions and any uncovered criteria.
   Report task-specific findings separately from the issue recommendation.
   A successful early review does not cover later changes.
7. Challenge the cost of the solution. Look for unrequested behavior,
   duplicated decisions, speculative abstractions or configuration, and
   complexity displaced into fixtures, prompts or scripts. Compare with
   existing and native capabilities. Flag redundant or implementation-bound
   tests only with evidence of what faults the alternatives catch. Explain
   the concrete maintenance risk and simpler option, not a style preference.

## Recommend one next action

For each applicable criterion report demonstrated, violated or unverified,
with candidate, replay, expected versus observed and gaps. Give a reproducible
counterexample for each defect. Distinguish preferences from requirements.

- Wrong expectation: explain the contradiction and return to RED.
- Wrong implementation: preserve valid RED and return to GREEN.
- Missing evidence or disputed intent: stop and name the evidence or owner.
- Correct but needlessly complex: identify a specific safe simplification.
- Supported: state exactly what is ready for the next decision.

Changed candidates need independent review again. Your recommendation is
not the owner's acceptance.
