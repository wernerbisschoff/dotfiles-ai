#!/usr/bin/env node
/**
 * pi-timeline CLI: inspect, alias, disable, and delete captured metadata.
 *
 *   node cli.mjs status
 *   node cli.mjs alias <name> [directory]     # override the auto-derived name
 *   node cli.mjs disable | enable
 *   node cli.mjs purge --project <alias> | --all     # --all keeps reviews/
 *
 * No network, no dependencies. Reading the log is a plain file walk, so this
 * works offline and without Pi running.
 */

import { existsSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import {
	DATA_DIR,
	DAY_PATTERN,
	DISABLED_FILE,
	PROJECTS_FILE,
	REVIEWS_DIR,
	branchLabel,
	captureEnabled,
	dayDir,
	loadIdentity,
	projectIdFor,
	projectLabel,
	readAll,
	readJsonl,
	readProjects,
	writeAtomic,
} from "./config.mjs";
import {
	buildSessions,
	clock,
	formatDuration,
	rangeBounds,
	sessionRows,
	stats,
	summarize,
	todayLocal,
} from "./derive.mjs";

const USAGE = `usage: cli.mjs <command>

  status                              capture state, event counts, project aliases
  alias <name> [directory]            override the auto-derived project name
  disable | enable                    create/remove the capture kill switch
  purge --project <alias>             delete events for one project
  purge --all                         delete every captured event, keep reviews/

  report [--range day|week|month] [--date YYYY-MM-DD] [--project <alias>] [--json]
  export [--format csv|json] [--range ...] [--date ...] [--project ...] [--out <file>] [--anonymous]

Ranges and hours use local time; the log itself is UTC. \`week\` is Mon-Sun.`;

function shortHome(target) {
	const home = os.homedir();
	return target.startsWith(home) ? `~${target.slice(home.length)}` : target;
}

function eventFiles() {
	const files = [];
	let days;
	try {
		days = readdirSync(DATA_DIR).filter((name) => DAY_PATTERN.test(name)).sort();
	} catch {
		return files;
	}
	for (const day of days) {
		let names;
		try {
			names = readdirSync(dayDir(day)).filter((name) => name.endsWith(".jsonl")).sort();
		} catch {
			continue;
		}
		for (const name of names) files.push(path.join(dayDir(day), name));
	}
	return files;
}

function labelIndex() {
	const index = new Map();
	for (const record of readAll()) {
		const label = projectLabel(record.project);
		index.set(label, record.project);
	}
	return index;
}

function status() {
	const records = readAll();
	const today = new Date().toISOString().slice(0, 10);
	const perProject = new Map();
	for (const record of records) {
		const label = projectLabel(record.project);
		perProject.set(label, (perProject.get(label) ?? 0) + 1);
	}
	const identities = new Set(records.map((record) => record.device).filter(Boolean));
	const lines = [
		`pi-timeline · capture ${captureEnabled() ? "on" : "off"}${existsSync(DISABLED_FILE) ? " (disabled file present)" : ""}`,
		`data      ${shortHome(DATA_DIR)}`,
		`device    ${loadIdentity().deviceId}${identities.size > 1 ? ` (log also holds ${identities.size - 1} other device id(s))` : ""}`,
		`events    ${records.length} total · ${records.filter((record) => record.ts?.startsWith(today)).length} today`,
		`files     ${eventFiles().length}`,
	];
	if (perProject.size === 0) {
		lines.push("projects  (nothing captured yet)");
	} else {
		lines.push("projects");
		for (const [label, count] of [...perProject].sort((a, b) => b[1] - a[1])) {
			const aliased = label.startsWith("proj:") ? "  ← unnamed; run `alias <name>` in that directory" : "";
			lines.push(`  ${label.padEnd(28)} ${String(count).padStart(5)}${aliased}`);
		}
	}
	console.log(lines.join("\n"));
}

function alias(name, directory) {
	if (!name) throw new Error("alias needs a name, for example: cli.mjs alias acme-site");
	const hash = projectIdFor(path.resolve(directory ?? process.cwd()));
	const projects = readProjects();
	if (projects[hash] && projects[hash] !== name) {
		console.error(`note: ${hash} was already named "${projects[hash]}", renaming to "${name}"`);
	}
	projects[hash] = name;
	writeAtomic(PROJECTS_FILE, `${JSON.stringify(projects, null, 2)}\n`);
	console.log(`${name} → ${hash}`);
}

function disable(enabled) {
	if (enabled) {
		if (existsSync(DISABLED_FILE)) unlinkSync(DISABLED_FILE);
		console.log("capture on");
		return;
	}
	writeAtomic(DISABLED_FILE, "");
	console.log("capture off (also restart Pi to stop a running session from writing)");
}

function purge(args) {
	if (args.includes("--all")) {
		// Review notes are the human's writing, not captured events: keep them.
		let names = [];
		try {
			names = readdirSync(DATA_DIR);
		} catch {
			names = [];
		}
		for (const name of names) {
			if (name === REVIEWS_DIR) continue;
			rmSync(path.join(DATA_DIR, name), { recursive: true, force: true });
		}
		console.log(`deleted captured events in ${shortHome(DATA_DIR)}`);
		return;
	}
	const at = args.indexOf("--project");
	const label = at >= 0 ? args[at + 1] : undefined;
	if (!label) throw new Error(USAGE);

	const hash = labelIndex().get(label) ?? label;
	if (!/^[0-9a-f]{16}$/.test(hash)) throw new Error(`unknown project: ${label}`);

	let removed = 0;
	for (const file of eventFiles()) {
		const records = readJsonl(file);
		const kept = records.filter((record) => record.project !== hash);
		const dropped = records.length - kept.length;
		if (dropped === 0) continue;
		removed += dropped;
		if (kept.length === 0) {
			unlinkSync(file);
			continue;
		}
		// Unparseable trailing lines are kept: they cannot be attributed, and
		// deleting unattributable records would be a guess.
		writeAtomic(file, `${kept.map((record) => JSON.stringify(record)).join("\n")}\n`);
	}
	console.log(`deleted ${removed} event(s) for ${label}`);
}
function flags(args) {
	const parsed = { range: "day", format: "csv" };
	for (let index = 0; index < args.length; index += 1) {
		const flag = args[index];
		const value = () => {
			const next = args[index + 1];
			if (next === undefined || next.startsWith("--")) throw new Error(`${flag} needs a value`);
			index += 1;
			return next;
		};
		if (flag === "--range") parsed.range = value();
		else if (flag === "--date") parsed.date = value();
		else if (flag === "--project") parsed.project = value();
		else if (flag === "--format") parsed.format = value();
		else if (flag === "--out") parsed.out = value();
		else if (flag === "--json") parsed.json = true;
		else if (flag === "--anonymous") parsed.anonymous = true;
		else throw new Error(`unknown option: ${flag}`);
	}
	if (!["day", "week", "month"].includes(parsed.range)) throw new Error(`unknown range: ${parsed.range}`);
	return parsed;
}

// `--project` scopes by opaque hash, so a renamed alias keeps working.
function buildScope(args) {
	const parsed = flags(args);
	const hash = parsed.project ? (labelIndex().get(parsed.project) ?? parsed.project) : undefined;
	if (hash && !/^[0-9a-f]{16}$/.test(hash)) throw new Error(`unknown project: ${parsed.project}`);
	const sessions = buildSessions(readAll()).filter((session) => !hash || session.project === hash);
	const bounds = rangeBounds(parsed.range, parsed.date ?? todayLocal());
	return { ...parsed, bounds, sessions, model: summarize(sessions, bounds, { label: projectLabel }) };
}

function weekday(day) {
	return new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" });
}

function sessionLine(session) {
	const complete = session.runs.filter((run) => !run.incomplete);
	const wall = complete.reduce((sum, run) => sum + run.wallMs, 0);
	const dialog = complete.reduce((sum, run) => sum + run.dialogMs, 0);
	const back = session.returns.at(-1);
	const role = session.activity === "unattributed" ? "unclassified" : session.activity;
	const head = [
		`${clock(session.start)}–${clock(session.end)}`,
		projectLabel(session.project).padEnd(18),
		role.padEnd(12),
	];
	const parts = [];
	if (session.role === "delegated") {
		parts.push(`child${session.parent ? ` of ${session.parent.slice(0, 8)}` : ""}`);
	} else if (complete.length === 0 && session.runs.length > 0) {
		parts.push("unsettled run");
	} else if (session.runs.length === 0) {
		parts.push("no run");
	} else {
		parts.push(`${formatDuration(wall)} run`);
		if (dialog > 0) parts.push(`${formatDuration(dialog)} dialog`);
		parts.push(back ? `returned ${formatDuration(back.gapMs)} later` : "no follow-up observed");
	}
	return `  ${head.join(" ")} ${parts.join(", ")}`;
}

function handoffLine(model) {
	const { returnStats } = model.totals;
	if (returnStats.n === 0) return "  no follow-up observed";
	return `  n=${returnStats.n}  median ${formatDuration(returnStats.median)}  p90 ${formatDuration(returnStats.p90)}`;
}

const ACTIVITY_LABEL = {
	interactive: "interactive input observed",
	background: "background worker",
	unattributed: "no interactive input observed",
};

function activityLine(runActivity) {
	return Object.entries(runActivity).map(([key, entry]) =>
		`${ACTIVITY_LABEL[key]}: ${entry.runs} run(s), ${entry.completeRuns ? formatDuration(entry.wallMs) : "—"}`,
	).join(" · ");
}

function appendActivity(lines, model) {
	const { totals, byBranch } = model;
	lines.push("", "inputs · interactive TUI only");
	lines.push(`  ${totals.submits} submitted · ${totals.steers} steer · ${totals.queued} queued (steer/queued are not returns)`);
	if (totals.unverifiedInputs > 0) {
		lines.push(`  ${totals.unverifiedInputs} older input(s) without a runtime mode; excluded from input and handoff counts`);
	}
	lines.push("", "agent activity · elapsed time across runs, not time at keyboard");
	lines.push(`  ${totals.completeRuns ? formatDuration(totals.wallMs) : "—"} wall · ${totals.completeRuns ? formatDuration(totals.dialogMs) : "—"} observed dialogs`);
	lines.push(`  ${activityLine(totals.runActivity)}`);
	if (byBranch.length === 0) return;
	lines.push("", "branches · runs with a Git branch recorded at start");
	for (const entry of byBranch) {
		lines.push(`  ${projectLabel(entry.project)} [${branchLabel(entry.branch)}] · ${activityLine(entry.runActivity)}`);
	}
}

function renderDay(model) {
	const { bounds, totals } = model;
	const lines = [
		`pi-timeline · ${bounds.label} (${weekday(bounds.label)}) · capture ${captureEnabled() ? "on" : "off"}`,
		`${totals.sessions} session(s) · ${model.byProject.length} project(s) · ${totals.runs} run(s) · ${totals.incompleteRuns} incomplete · ${totals.abortedRuns} aborted · ${totals.dialogsUnpaired} unpaired dialog(s)`,
	];
	if (totals.sessions === 0) return [...lines, "", "  nothing captured in this range"].join("\n");

	lines.push("", "sessions");
	for (const session of model.inRange) lines.push(sessionLine(session));

	lines.push("", "runs · wall time includes observed dialog wait");
	// Chronological across sessions: two terminals in one project otherwise produce
	// an order that matches neither the log nor the day.
	for (const run of [...model.runs].sort((a, b) => a.start - b.start)) {
		const branch = run.branch ? ` [${branchLabel(run.branch)}]` : "";
		const name = `${projectLabel(run.session.project)}${branch}`;
		const activity = ACTIVITY_LABEL[run.activity];
		const slot = (run.incomplete ? `${clock(run.start)}–…` : `${clock(run.start)}–${clock(run.end)}`).padEnd(13);
		if (run.incomplete) {
			lines.push(`  ${slot}${name} · ${activity} · incomplete (last seen ${clock(run.lastSeen)})`);
			continue;
		}
		const parts = [`${formatDuration(run.wallMs)} wall`];
		if (run.dialogMs > 0) parts.push(`${formatDuration(run.dialogMs)} dialog`);
		parts.push(`${formatDuration(run.outsideMs)} outside observed dialogs`);
		if (run.aborted) parts.push("aborted");
		if (run.retries > 0) parts.push(`${run.retries} retr${run.retries === 1 ? "y" : "ies"}`);
		lines.push(`  ${slot}${name} · ${activity} · ${parts.join(" · ")}`);
	}
	appendActivity(lines, model);
	lines.push("", "handoff · latest settle → next verified submission, same session");
	lines.push(handoffLine(model));

	const active = model.hours.filter((hour) => hour.submits || hour.runMs || hour.dialogMs);
	if (active.length > 0) {
		lines.push("", "by hour · local");
		for (const hour of active) {
			const parts = [`${String(hour.submits).padStart(2)} submitted`];
			if (hour.runMs > 0) parts.push(`${formatDuration(hour.runMs)} run`);
			if (hour.dialogMs > 0) parts.push(`${formatDuration(hour.dialogMs)} dialog`);
			if (hour.returns > 0) parts.push(`${hour.returns} return(s)`);
			lines.push(`  ${String(hour.hour).padStart(2, "0")}:00  ${parts.join(" · ")}`);
		}
		}
	return lines.join("\n");
}

function renderRange(model) {
	const { bounds, totals } = model;
	const lines = [
		`pi-timeline · ${bounds.label} · ${bounds.range} · capture ${captureEnabled() ? "on" : "off"}`,
		`${totals.sessions} session(s) · ${model.byProject.length} project(s) · ${totals.runs} run(s) · ${totals.abortedRuns} aborted · ${totals.incompleteRuns} incomplete · ${totals.dialogsUnpaired} unpaired dialog(s)`,
	];
	if (totals.sessions === 0) return [...lines, "", "  nothing captured in this range"].join("\n");
	lines.push("", "day     sess  runs     wall   dialog  submits  handoff");
	for (const day of model.byDay) {
		if (day.sessions === 0 && day.runs === 0) continue;
		const returnStats = stats(day.returns);
		const handoff = returnStats.n === 0 ? "—" : `med ${formatDuration(returnStats.median)}`;
		lines.push(
			`${day.day.slice(5).padEnd(7)} ${String(day.sessions).padStart(4)}  ${String(day.runs).padStart(4)}  ${(day.wallMs > 0 ? formatDuration(day.wallMs) : "—").padStart(7)}  ${(day.dialogMs > 0 ? formatDuration(day.dialogMs) : "—").padStart(6)}  ${String(day.submits).padStart(7)}  ${handoff}`,
		);
	}
	appendActivity(lines, model);
	lines.push("", "handoff · latest settle → next verified submission, same session");
	lines.push(handoffLine(model));

	lines.push("", "projects · wall time includes observed dialog wait");
	for (const entry of model.byProject) {
		// A project with only unsettled runs has no wall time at all: dash, not zero.
		const wall = (entry.wallMs > 0 ? formatDuration(entry.wallMs) : "—").padStart(7);
		const dialog = (entry.dialogMs > 0 ? formatDuration(entry.dialogMs) : "—").padStart(6);
		const handoff =
			entry.returnStats.n === 0 ? "no follow-up" : `median ${formatDuration(entry.returnStats.median)}`;
		lines.push(
			`  ${entry.name.padEnd(20)} ${String(entry.runs).padStart(3)} run(s)  ${wall} wall  ${dialog} dialog  ${String(entry.submits).padStart(3)} submit(s)  ${handoff}`,
		);
	}
	return lines.join("\n");
}

function report(args) {
	const scope = buildScope(args);
	if (scope.json) {
		const { bounds, totals, byProject, byBranch, byDay, hours, runs } = scope.model;
		console.log(JSON.stringify({ bounds, totals, byProject, byBranch, byDay, hours, runs }, null, 2));
		return;
	}
	console.log(scope.range === "day" ? renderDay(scope.model) : renderRange(scope.model));
}

function toCsv(rows) {
	if (rows.length === 0) return "";
	const columns = Object.keys(rows[0]);
	const cell = (value) => {
		const text = value === undefined || value === null ? "" : String(value);
		return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
	};
	return [columns.join(","), ...rows.map((row) => columns.map((column) => cell(row[column])).join(","))].join("\n");
}

function exportRows(args) {
	const scope = buildScope(args);
	const label = scope.anonymous ? (hash) => hash : projectLabel;
	const rows = sessionRows(scope.sessions, scope.bounds, { label });
	if (scope.format === "json") return JSON.stringify({ bounds: scope.bounds, rows }, null, 2);
	if (scope.format !== "csv") throw new Error(`unknown format: ${scope.format}`);
	return toCsv(rows);
}


const [command, ...args] = process.argv.slice(2);
try {
	switch (command) {
		case "status":
			status();
			break;
		case "alias":
			alias(args[0], args[1]);
			break;
		case "disable":
			disable(false);
			break;
		case "enable":
			disable(true);
			break;
		case "purge":
			purge(args);
			break;
		case "report":
			report(args);
			break;
		case "export": {
			const parsed = flags(args);
			const body = exportRows(args);
			if (parsed.out) {
				writeFileSync(parsed.out, `${body}\n`);
				console.log(`wrote ${parsed.out}`);
			} else {
				console.log(body);
			}
			break;
		}
			break;
		default:
			throw new Error(USAGE);
	}
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
