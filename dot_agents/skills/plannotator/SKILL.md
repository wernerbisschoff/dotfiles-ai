---
name: plannotator
description: Open a human decision or feedback review in Plannotator and handle its outcome. Use when the user requests Plannotator or a consequential decision needs human sign-off.
---

Follow the active approval policy. If a workflow runner owns the gate, use its workflow; do not open a second review.

- Before opening the review, tell the human what stops until a decision, what to approve or comment on in Plannotator, and to report in chat if the review does not appear. Keep the reviewed file and revision fixed while waiting.
- In interactive Pi, use `plannotator_review` with `kind: "annotate"` for a local document or `kind: "patch"` for a static diff, and pass its `path`. The pane shows a URL and stays blocked until the review ends. In Rex, press Enter to open the URL on the client, or open it manually if Rex cannot. Opening the browser does not return a decision.
- If the interactive tool is unavailable, use one of these commands in a foreground, blocking tool call owned by the reviewing agent. Use no timeout if supported, otherwise at least 1800 seconds. Do not detach, end the turn while it waits, or cancel mid-review.

  ```sh
  plannotator annotate <file> --gate --json
  plannotator review --patch-file <patch> --gate --json
  ```

  Add `--no-git-remote-check` to `review` if remote authentication is interactive. For requested feedback only, use annotation without `--gate`; it cannot authorize dependent work. Gated `annotate` supports `--result-file <path>` for recovery; use a distinct path per review.

- Read the JSON in the same turn. Branch on `decision`, not message wording: `approved` authorizes only the stated decision; on `annotated`, read and address or clarify the feedback; `dismissed`, abort, failure, or a missing decision leaves the gate unresolved. If interrupted, recover any saved result for the same review and revision before reopening or continuing.
- If the UI does not appear, do not assume the gate failed or open a duplicate. Tell the human whether the original call is still pending or has ended, or say that its state is unknown. Verify that it ended before reopening the same unchanged review; if the revision or approval scope changed, present a fresh review. If the runner owns the gate, recover through the runner.
