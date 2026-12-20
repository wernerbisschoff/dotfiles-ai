---
name: deviatdd-specify
description: Resolve shared product decisions and draft a DeviaTDD epic brief before dependent work. Skip for a settled standalone issue.
---

# Specify the decision

Read the project rules, owner request and current agreements. Identify who can
authorize the change. If a known outcome needs no shared decision, hand it
straight to issue planning. Do not invent an epic.

1. Show the problem with one concrete example. Separate what you observed
   from what the owner wants and what you still assume.
2. Trace the affected flow. Check existing behavior, prior fixes and tests
   before proposing new machinery. Cite the relevant evidence and explain
   which old constraints no longer apply.
   Ask what breaks if nothing is built. Could removing a step, changing an
   existing default or using a native capability meet the outcome? If so,
   recommend that instead of inventing a subsystem.
3. Expose the choice with a counterexample. For example, should zero quantity
   cost nothing, remove the item or be invalid? Describe the consequences for
   other consumers, including compatibility, safety and recovery where relevant.
4. Recommend the smallest sufficient change. Name the unresolved decision,
   who owns it and what depends on it. Ask for explicit agreement on
   consequential choices. An agent's recommendation is not authorization.

## Hand off

Use the existing spec format or return a short proposed epic brief (PRD):
problem, owner, decision and approval status, observable outcomes, protected
behavior, exclusions, risks and how each outcome could be disproved.
Distinguish required behavior from implementation suggestions. No code.

On amendment, preserve the prior decision and accepted work. Identify affected
issues, proof and consent. Pause affected work until the owner agrees, then
resume at the earliest affected decision. If impact is unclear, ask; do not
silently reinterpret the original agreement.
