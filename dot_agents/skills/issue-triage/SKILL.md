---
name: issue-triage
description: Draft one short, evidence-backed bug report from rough notes, logs, screenshots, or AI findings. Use before filing an issue in a repository, especially when contributing upstream.
disable-model-invocation: true
---

# Issue triage

Accept a messy brain dump. Draft in chat only. Never post, comment, or upload on the reporter's behalf. Aim for one issue, one concrete example, and one clear ask.

1. Check the repo's issue template, contribution rules, AI policy, and likely duplicates when accessible. If the policy forbids this assistance or an existing rule is unclear, keep private notes only. Say what you couldn't check. Don't assume permission or conceal AI involvement. Keep policy notes outside the draft unless the repo asks for disclosure in it.
2. If the issue is already tracked, link to it instead of drafting another. Note any material new evidence privately. Don't use private details in search queries.
3. Separate what the reporter observed, what you verified, and what is still a hypothesis. Use first person only for the reporter's own observations. Keep AI-only findings private until the reporter can vouch for concrete evidence. A log or screenshot can support an intermittent failure; don't claim it reproduces reliably.
4. If the evidence is enough, skip code research and draft. Otherwise, resolve what you can from the supplied evidence and ask one question at a time, only if the answer changes the report. Ask for the cheapest useful check, such as whether the symptom persists with one setting changed.
5. Research only to answer a specific question: Is the behavior intended? Is it already tracked? Which input triggers it? Start with docs, tests, and defaults. If needed, trace the relevant path at the reported version. A code read is not a reproduction. A bug report does not need a root cause. Keep extra findings and source references in private notes. Omit unverified claims unless essential; label those as unconfirmed.

Follow the repo's issue template. Otherwise use:

- **Title:** The observable symptom and when it happens.
- **Repro:** The shortest known steps. Include only version, environment, and settings that matter. Say if the failure is intermittent or the steps are unknown.
- **Actual / expected:** One sentence each. If the expected behavior isn't documented, ask whether the observed behavior is intended.
- **Evidence:** One redacted excerpt, screenshot, or fixture if it helps. Leave out secrets and personal data. Don't attach raw exports or logs by default.

Cut anything that doesn't help a maintainer reproduce, prioritize, or decide. Finish with exactly one status outside the draft:

- **Ready for your review:** The reporter can check every claim and decide whether to file.
- **Needs one check:** Name the next useful check. Don't fill the gap with a guess.
- **Private notes only:** Give the reason and any useful link. Don't provide a filing draft.
