---
name: blood
description: Design, implement, review, and test Anomaly Blood apps and libraries. Load version-matched upstream guidance for .blood files, package.blood, workspace.blood, and compiler diagnostics.
---

# Blood

Use the matching upstream skill for language and API details. Use the design checks below for application decisions.

1. **Identify the target toolchain.** Read the target package/workspace manifest, repository instructions, and build entry point for a compiler pin. Locate that installed compiler via project tooling, `PATH`, `blood toolchain list` (if supported), or the local toolchain directories. Confirm the candidate with `blood --version` outside the project to avoid automatic installation from a workspace pin. Check the build revision too when the project requires one. For an unpinned project, use the regular `blood` on `PATH`. If the pin is missing locally, ambiguous, or mismatched, report it before editing or running checks; don't substitute the workstation version.
2. **Load the matching upstream skill.** Read the full `SKILL.md` bundled with the confirmed compiler. Resolve executable symlinks to find the installation root; look under `share/skill/` (POSIX) or `share/blood/skill/` (Windows). Resolve relative references from that skill's directory. If the bundle is missing, or the pinned compiler is unavailable, use `https://github.com/anomalyco/blood/blob/v<version>/skills/blood/SKILL.md` for that exact version if network lookup is allowed. Read referenced files from the same tag when needed. If no matching guidance is accessible, report that; don't use `main`, `dev`, or a different release. Reading a tag does not verify that the compiler is installed.
3. **Use the resolved compiler for verification.** Ensure project wrappers and nested `blood` commands resolve to the same compiler. Follow the project's verification requirements; native unit checks don't stand in for the built binary or WASM host checks. Don't install, update, change pins or lockfiles, or run migration rewrites as part of loading the skill.

For a routing-only check, report the project pin (or unpinned), actual executable/version, and exact upstream skill path or URL read. Stop without editing, building, or running tests.

## Design and implementation

- **Test the hardest host constraint first.** Name the deployment target and the behavior it must support. Before committing to the design, run a small check on that host that can disprove the riskiest assumption. For example, check whether a native CLI can drain both child streams concurrently with bounded memory.
- **Keep decisions separate from effects.** Express state transitions as functions with explicit inputs and outcomes. Keep filesystem, clock, network, and host calls in narrow adapters. Use `needs` and `provide` where they make those dependencies explicit.
- **Check the pinned release before adding a dependency or foreign binding.** Look for the existing API or package in the matching upstream guide, signatures, and examples. Verify that it meets the contract on the target host. If it falls short, record the specific limitation and keep the workaround behind the adapter.
- **Test decisions and the shipped artifact separately.** Use deterministic tests for state transitions and failure paths. Preserve the failing seed or replay token when the pinned release supports it. Use the built CLI or real WASM host to verify behavior that depends on the host, such as process exit status or persistence across restart.
