---
name: deviatdd-green
description: Implement a bounded change against a recoverable failing check, including resuming GREEN after interruption.
---

# GREEN — satisfy the original expectation

Read the project rules, approved task and RED evidence. Confirm the intent is
current and inspect existing changes before editing. Preserve unrelated work.

## Before implementation and after every attempt or resume

Compare the actual check, inputs, fixtures, configuration and selection with
the trusted failing snapshot. Inspect all changes against scope, including
new files, deletions and staged changes.

- Unchanged and in scope: continue.
- Changed expectation: reject this as proof. Preserve the discrepancy for
  review. If the expectation was wrong, obtain a corrected RED before coding.
- Missing baseline or uncertain comparison: stop. Name the missing evidence
  and who can recover it. Do not retry, replan, request judgment or mark the
  task complete. A passing rerun cannot reconstruct RED.

## Implement and verify

Trace the cause. Prefer existing behavior or a native facility over new
infrastructure. Make the smallest maintainable fix for the general rule,
not a special case for the sample. For example, distinguish a missing
quantity from zero rather than hard-coding a particular price.

Replay the original check and required project checks in the target checkout.
Confirm that the intended cases ran and inspect actual results. Neither exit
zero nor a skipped case establishes the claim. Retry only when new evidence
or a different approach justifies it. Never change the oracle to get green.

## Hand off at the agreed review point

For each task preserve the intent, failing snapshot, exact GREEN candidate,
scope comparison, selected cases, replay commands, observations and gaps.
Pause for a fresh Judge after GREEN unless the project and assignment allow
grouped review. Never defer review of foundational, high-risk or ambiguous
work or build on an unreviewed trust boundary.

Within an authorized group, start the next task at RED only while each
earlier result remains independently reproducible. Preserve earlier checks.
At issue end run the required project checks together on the final candidate.
Return one handoff with the task evidence, final candidate, interaction
results and gaps. Stop for independent judgment. Do not polish, approve or
deliver.
