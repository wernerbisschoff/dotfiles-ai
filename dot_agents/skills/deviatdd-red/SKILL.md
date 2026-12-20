---
name: deviatdd-red
description: Demonstrate a requested behavior change with a check that fails for the intended reason before implementation.
---

# RED — demonstrate the fault

Read the project rules and current task. Confirm the authorized outcome,
allowed test changes, target checkout and baseline. For behavior-preserving
work compare before and after instead of manufacturing failure.

1. Run the relevant baseline check. Inspect existing cases and historical
   failures. Reuse a check that already exposes the defect.
2. State the input, expected observation and a plausible wrong implementation.
   Derive the answer from the agreement, not from the implementation.
3. If needed, add the smallest check that distinguishes them. Exercise the
   real behavior with representative settings. Isolate external effects,
   not the code under test. For persistence, verify through a fresh read.
4. Run the selected check against unchanged production code. Confirm its
   identity and inspect why it failed. For a zero-quantity cart, expected 0
   but observed 7 is relevant; an import error is not.

## Freeze the expectation

Preserve a recoverable failing snapshot using the project's authorized
mechanism. Include the pre-fix implementation identity, check, fixtures,
configuration, inputs and selection. Include new files; a revision that
omits the test is insufficient. Do not commit without permission.

Return the intent reference, snapshot reference, exact replay command,
selected case, expected versus actual observation and any fidelity gaps.
Proceed to GREEN only when another person can recover the same expectation.

If the case passes unexpectedly, did not run or failed for another reason,
report what happened and investigate the discrepancy within scope. Do not
weaken the expectation, implement the fix or claim RED without evidence.
