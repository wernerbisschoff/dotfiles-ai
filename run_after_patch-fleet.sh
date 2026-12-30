#!/bin/bash
# Backport tintinweb/pi-subagents#517. The first spawn can stop the FleetView
# timer before the session exists. Refresh at the session-ready checkpoint.
set -eu
package="$HOME/.pi/agent/npm/node_modules/@tintinweb/pi-subagents"
[[ -f "$package/package.json" && -f "$package/src/index.ts" ]] || exit 0

node - "$package" <<'JS'
const fs = require("node:fs");
const dir = process.argv[2];
const target = dir + "/src/index.ts";
const { version } = JSON.parse(fs.readFileSync(dir + "/package.json", "utf8"));
const source = fs.readFileSync(target, "utf8");
const guard = "if (!record.isBackground || !isTopLevelAgent(record)) return;";
const refresh = "if (record.session && record.workflowId === undefined) fleet.update();";
if (source.includes(refresh)) process.exit(0);
if (version !== "0.27.0" || source.split(guard).length !== 2) {
  console.warn("[WARN] FleetView patch skipped: check pi-subagents " + version + " against #517");
  process.exit(0);
}
fs.writeFileSync(target, source.replace(guard, refresh + "\n    " + guard));
console.log("[OK] Patched FleetView session refresh (restart Pi to load it)");
JS
