---
name: deviatdd-refactor
description: Simplify working code without changing behavior, or prune tests while preserving detection of distinct faults.
---

# Refactor — remove complexity without losing evidence

Read project rules, scope and the behavior to preserve. Start from a known
working candidate. After GREEN, wait for independent judgment before polish.
For a standalone refactor, establish a comparison baseline; do not invent RED.

1. Name a concrete cost: duplicate decisions, unreachable branches, misleading
   names or an unnecessary dependency. If simplification has no clear benefit,
   recommend leaving the code alone.
2. Record the original candidate and run the relevant checks. Identify the
   observable outputs, errors and side effects that must remain stable.
3. Make one bounded simplification. Prefer deleting redundant work to adding
   indirection. Preserve public contracts and protected checks. Stop if the
   change requires a new behavior decision or broader scope.
4. Replay the same cases and required project checks. Compare observations,
   not just exit codes. Check the actual changes against authorized scope.

## If test pruning is explicitly in scope

Identify each distinct fault the proposed deletion catches. In a disposable
copy, reproduce the fault and show the surviving check fails for that reason
and passes on the correct version. For example, a zero-quantity check alone
does not prove the missing-quantity default. Keep the old witness if detection
is uncertain. Do not remove a frozen expectation as incidental cleanup.

## Hand off

Return before and after references, the cost removed, replay commands,
observations, remaining uncertainty and any fault-detection evidence.
Report discrepancies instead of silently changing expected results. Send
the changed candidate for fresh independent judgment before acceptance.
