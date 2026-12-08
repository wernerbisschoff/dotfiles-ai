// Derivation for pi-timeline: turns the raw event log into per-session spans.
//
// Pure by design — no clock reads, no filesystem, no formatting. The tests drive
// it with synthetic clocks, and cli.mjs does the rendering. `now` is never used:
// an unsettled run has no end, so it stays incomplete instead of closing at the
// time of the report.
//
// Invariants that the acceptance tests pin down:
// - a run is anchored to the FIRST agent_start and closed by agent_settled, so
//   retries and queued continuations never split one run into several;
// - `agent_end` is ignored entirely: it is not terminal;
// - an unsettled run has no end and no wall time, only `lastSeen`;
// - returns are matched inside one session only, never by project;
// - dialog intervals are merged before measuring, because overlapping prompts
//   coalesce into a single span. The remainder of wall time is reported as
//   "outside observed dialogs", not as model compute time.

const HOUR_MS = 3_600_000;

/** Length of the union of [start, end] intervals, so overlaps are never double counted. */
export function unionMs(intervals) {
	const sorted = intervals.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0]);
	let total = 0;
	let openStart = 0;
	let openEnd = 0;
	let open = false;
	for (const [start, end] of sorted) {
		if (!open) {
			openStart = start;
			openEnd = end;
			open = true;
			continue;
		}
		if (start > openEnd) {
			total += openEnd - openStart;
			openStart = start;
			openEnd = end;
			continue;
		}
		openEnd = Math.max(openEnd, end);
	}
	if (open) total += openEnd - openStart;
	return total;
}

/** Union length restricted to [from, to]. */
export function clipMs(intervals, from, to) {
	return unionMs(
		intervals
			.map(([start, end]) => [Math.max(start, from), Math.min(end, to)])
			.filter(([start, end]) => end > start),
	);
}

function timeOf(ts) {
	const value = Date.parse(ts);
	return Number.isFinite(value) ? value : undefined;
}

/**
 * Groups records into sessions and derives runs, dialogs, inputs and returns.
 * Records without a session id are dropped: they cannot be attributed.
 */
export function buildSessions(records) {
	const groups = new Map();
	for (const record of records) {
		if (!record?.session || !timeOf(record.ts)) continue;
		const key = `${record.device ?? "?"}:${record.session}`;
		let group = groups.get(key);
		if (!group) {
			group = { events: [] };
			groups.set(key, group);
		}
		group.events.push(record);
	}
	return [...groups.values()]
		.map(finishSession)
		.sort((a, b) => a.start - b.start);
}

function finishSession(group) {
	const events = [...group.events].sort((a, b) => timeOf(a.ts) - timeOf(b.ts));
	const first = events[0];
	const session = {
		device: first.device ?? "?",
		session: first.session,
		project: first.project,
		role: first.role === "delegated" ? "delegated" : "user",
		roleSource: undefined,
		parent: undefined,
		start: timeOf(first.ts),
		end: timeOf(events.at(-1).ts),
		lastSeen: session0LastSeen(events),
		ended: false,
		endReason: undefined,
		runs: [],
		dialogs: [],
		inputs: [],
		returns: [],
		heartbeats: 0,
	};
	session.key = `${session.device}:${session.session}`;

	const openDialogs = [];
	let openRun;
	let observedInput = false;
	for (const event of events) {
		const ts = timeOf(event.ts);
		if (event.role === "delegated") session.role = "delegated";
		switch (event.kind) {
			case "session_start":
				session.roleSource = event.roleSource;
				session.parent = event.parent;
				break;
			case "session_end":
				session.ended = true;
				session.endReason = event.reason;
				session.end = ts;
				break;
			case "agent_start":
				if (openRun) openRun.retries += 1;
				else openRun = { start: ts, retries: 0, branch: validBranchId(event.branch) };
				break;
			case "agent_settled":
				session.runs.push({
					start: openRun?.start ?? ts,
					retries: openRun?.retries ?? 0,
					branch: openRun?.branch,
					activity: runActivity(session.role, observedInput),
					settleTs: ts,
					aborted: event.aborted === true,
				});
				openRun = undefined;
				observedInput = false;
				break;
			case "dialog_start":
				openDialogs.push(ts);
				break;
			case "dialog_end": {
				const start = openDialogs.shift();
				session.dialogs.push({ start: start ?? ts, end: ts, paired: start !== undefined });
				break;
			}
			case "input": {
				const input = { ts, delivery: event.delivery ?? "idle", source: event.source, mode: event.mode };
				session.inputs.push(input);
				if (isInteractiveInput(input)) observedInput = true;
				break;
			}
			case "heartbeat":
				session.heartbeats += 1;
				break;
			default:
				break;
		}
	}

	if (openRun) {
		session.runs.push({ ...openRun, activity: runActivity(session.role, observedInput), aborted: false });
	}
	for (const start of openDialogs) session.dialogs.push({ start, end: undefined, paired: false });

	const closedDialogs = session.dialogs.filter((dialog) => dialog.end !== undefined);
	for (const run of session.runs) {
		run.incomplete = run.settleTs === undefined;
		if (run.incomplete) {
			// No wall time: the process may have been killed, slept, or closed. All we
			// can honestly say is when it was last observed.
			run.lastSeen = session.lastSeen;
			run.observedMs = run.lastSeen - run.start;
			continue;
		}
		run.end = run.settleTs;
		run.wallMs = run.end - run.start;
		run.dialogMs = clipMs(
			closedDialogs.map((dialog) => [dialog.start, dialog.end]),
			run.start,
			run.end,
		);
		run.outsideMs = Math.max(0, run.wallMs - run.dialogMs);
	}

	const inputs = interactiveInputs(session);
	session.activity = runActivity(session.role, inputs.length > 0);
	// Inputs and settles are chronological. Consume all prior settles but pair only the latest.
	let runIndex = 0;
	for (const input of inputs) {
		if (!isSubmission(input)) continue;
		const inputTs = input.ts;
		if (session.ended && inputTs > session.end) break;
		let settleTs;
		while (runIndex < session.runs.length) {
			const candidate = session.runs[runIndex].settleTs;
			if (candidate === undefined || candidate >= inputTs) break;
			settleTs = candidate;
			runIndex += 1;
		}
		if (settleTs !== undefined) session.returns.push({ settleTs, inputTs, gapMs: inputTs - settleTs });
	}
	return session;
}

function validBranchId(value) {
	return typeof value === "string" && /^[0-9a-f]{16}$/.test(value) ? value : undefined;
}

function runActivity(role, observedInput) {
	if (role === "delegated") return "background";
	return observedInput ? "interactive" : "unattributed";
}

function session0LastSeen(events) {
	const last = events.at(-1);
	return timeOf(last.ts);
}

export function stats(values) {
	if (values.length === 0) return { n: 0, median: undefined, p90: undefined };
	const sorted = [...values].sort((a, b) => a - b);
	const pick = (fraction) => sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
	const middle = Math.floor(sorted.length / 2);
	const median = sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
	return { n: sorted.length, median, p90: pick(0.9) };
}

export function localDay(ts) {
	const date = new Date(ts);
	const pad = (value) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dayBounds(day) {
	const [year, month, date] = day.split("-").map(Number);
	const from = new Date(year, month - 1, date).getTime();
	const to = new Date(year, month - 1, date + 1).getTime();
	return { from, to, label: day };
}

export function todayLocal(now = Date.now()) {
	return localDay(now);
}

/**
 * Bounds for a range. `week` is Monday..Sunday containing the anchor date;
 * `month` is the calendar month. Days are local so an evening session lands on
 * the day the human experienced.
 */
export function rangeBounds(range, anchor = todayLocal()) {
	if (range === "day") return { ...dayBounds(anchor), days: [anchor], range };
	if (range === "week") {
		const [year, month, date] = anchor.split("-").map(Number);
		const midpoint = new Date(year, month - 1, date);
		const offset = (midpoint.getDay() + 6) % 7;
		const monday = new Date(year, month - 1, date - offset);
		const days = [];
		for (let step = 0; step < 7; step += 1) {
			const cursor = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + step);
			days.push(localDay(cursor.getTime()));
		}
		return { from: dayBounds(days[0]).from, to: dayBounds(days[6]).to, days, range, label: `${days[0]}…${days[6]}` };
	}
	if (range === "month") {
		const [year, month] = anchor.split("-").map(Number);
		const days = [];
		const last = new Date(year, month, 0).getDate();
		for (let date = 1; date <= last; date += 1) days.push(localDay(new Date(year, month - 1, date).getTime()));
		return { from: dayBounds(days[0]).from, to: dayBounds(days.at(-1)).to, days, range, label: days[0].slice(0, 7) };
	}
	throw new Error(`unknown range: ${range}`);
}

function nextHour(ts) {
	const cursor = new Date(ts);
	cursor.setMinutes(0, 0, 0);
	cursor.setHours(cursor.getHours() + 1);
	const value = cursor.getTime();
	return value > ts ? value : ts + HOUR_MS;
}

/**
 * Aggregates sessions inside the bounds. `label` maps an opaque project hash to
 * a display name; it is injected so this module never reads identity files.
 */
export function summarize(sessions, bounds, options = {}) {
	const label = options.label ?? ((hash) => hash);
	const inRange = sessions.filter((session) => session.start >= bounds.from && session.start < bounds.to);
	const runs = inRange.flatMap((session) => session.runs.map((run) => ({ ...run, session })));
	return {
		bounds,
		inRange,
		runs,
		totals: countTotals(inRange, runs),
		byProject: rollupByProject(inRange, label),
		byBranch: rollupByBranch(runs),
		byDay: rollupByDay(inRange, bounds),
		hours: hourlyBuckets(inRange, runs, bounds),
	};
}

function countTotals(inRange, runs) {
	const totals = {
		sessions: inRange.length,
		humanSessions: inRange.filter((session) => session.activity === "interactive").length,
		delegatedSessions: inRange.filter((session) => session.role === "delegated").length,
		runs: runs.length,
		completeRuns: runs.filter((run) => !run.incomplete).length,
		incompleteRuns: runs.filter((run) => run.incomplete).length,
		abortedRuns: runs.filter((run) => run.aborted).length,
		runActivity: countRunActivity(runs),
		wallMs: runs.reduce((sum, run) => sum + (run.wallMs ?? 0), 0),
		dialogMs: runs.reduce((sum, run) => sum + (run.dialogMs ?? 0), 0),
		outsideMs: runs.reduce((sum, run) => sum + (run.outsideMs ?? 0), 0),
		dialogsUnpaired: inRange.reduce(
			(sum, session) => sum + session.dialogs.filter((dialog) => !dialog.paired).length,
			0,
		),
		submits: 0,
		steers: 0,
		queued: 0,
		unverifiedInputs: 0,
		returns: [],
	};
	for (const session of inRange) {
		for (const input of interactiveInputs(session)) {
			if (input.delivery === "steer") totals.steers += 1;
			else if (input.delivery === "followUp") totals.queued += 1;
			else totals.submits += 1;
		}
		if (session.role !== "delegated") {
			// Old logs have the input source but cannot distinguish TUI from print mode.
			totals.unverifiedInputs += session.inputs.filter((input) => input.source === "interactive" && input.mode === undefined).length;
		}
		totals.returns.push(...session.returns);
	}
	totals.returnStats = stats(totals.returns.map((entry) => entry.gapMs));
	return totals;
}

function isSubmission(input) {
	return input.delivery === "idle";
}

function isInteractiveInput(input) {
	return input.source === "interactive" && input.mode === "tui";
}

function interactiveInputs(session) {
	return session.role === "delegated" ? [] : session.inputs.filter(isInteractiveInput);
}

function countRunActivity(runs) {
	const totals = {
		interactive: { runs: 0, completeRuns: 0, wallMs: 0 },
		background: { runs: 0, completeRuns: 0, wallMs: 0 },
		unattributed: { runs: 0, completeRuns: 0, wallMs: 0 },
	};
	for (const run of runs) {
		const entry = totals[run.activity];
		entry.runs += 1;
		if (run.incomplete) continue;
		entry.completeRuns += 1;
		entry.wallMs += run.wallMs;
	}
	return totals;
}

function rollupByBranch(runs) {
	const groups = new Map();
	for (const run of runs) {
		if (!run.branch) continue;
		const project = run.session.project;
		const key = `${project}:${run.branch}`;
		if (!groups.has(key)) groups.set(key, { project, branch: run.branch, runs: [] });
		groups.get(key).runs.push(run);
	}
	return [...groups.values()].map(({ project, branch, runs }) => ({
		project, branch, runActivity: countRunActivity(runs),
	}));
}

function rollupByProject(inRange, label) {
	const byProject = new Map();
	for (const session of inRange) {
		const name = label(session.project);
		const entry = byProject.get(name) ?? {
			name,
			sessions: 0,
			runs: 0,
			wallMs: 0,
			dialogMs: 0,
			submits: 0,
			returns: [],
		};
		entry.sessions += 1;
		for (const run of session.runs) {
			entry.runs += 1;
			entry.wallMs += run.wallMs ?? 0;
			entry.dialogMs += run.dialogMs ?? 0;
		}
		entry.submits += interactiveInputs(session).filter(isSubmission).length;
		entry.returns.push(...session.returns.map((entry) => entry.gapMs));
		byProject.set(name, entry);
	}
	for (const entry of byProject.values()) entry.returnStats = stats(entry.returns);
	return [...byProject.values()].sort((a, b) => b.wallMs - a.wallMs);
}

function rollupByDay(inRange, bounds) {
	return bounds.days.map((day) => {
		const slice = dayBounds(day);
		const daySessions = inRange.filter((session) => session.start >= slice.from && session.start < slice.to);
		const dayRuns = daySessions.flatMap((session) => session.runs);
		const sum = (value) => dayRuns.reduce((total, run) => total + (value(run) ?? 0), 0);
		return {
			day,
			sessions: daySessions.length,
			runs: dayRuns.length,
			wallMs: sum((run) => run.wallMs),
			dialogMs: sum((run) => run.dialogMs),
			submits: daySessions.flatMap(interactiveInputs).filter(isSubmission).length,
			returns: daySessions.flatMap((session) => session.returns).map((entry) => entry.gapMs),
		};
	});
}

function hourlyBuckets(inRange, runs, bounds) {
	const hours = Array.from({ length: 24 }, (_, hour) => ({
		hour,
		submits: 0,
		runMs: 0,
		dialogMs: 0,
		returns: 0,
	}));
	// Clip and split at local hour boundaries so a run spanning 23:40-00:10 lands
	// on both days' buckets, and DST shifts follow the labels the human saw.
	const walk = (start, end, visit) => {
		let cursor = Math.max(start, bounds.from);
		const stop = Math.min(end, bounds.to);
		while (cursor < stop) {
			const slice = Math.min(stop, nextHour(cursor));
			visit(new Date(cursor).getHours(), cursor, slice);
			cursor = slice;
		}
	};
	for (const run of runs) {
		if (run.incomplete) continue;
		const dialogs = run.session.dialogs
			.filter((dialog) => dialog.end !== undefined)
			.map((dialog) => [dialog.start, dialog.end]);
		walk(run.start, run.end, (hour, from, to) => {
			hours[hour].runMs += to - from;
			hours[hour].dialogMs += clipMs(dialogs, from, to);
		});
	}
	for (const session of inRange) {
		for (const input of interactiveInputs(session)) {
			if (!isSubmission(input) || input.ts < bounds.from || input.ts >= bounds.to) continue;
			hours[new Date(input.ts).getHours()].submits += 1;
		}
		for (const ret of session.returns) hours[new Date(ret.inputTs).getHours()].returns += 1;
	}
	return hours;
}

/**
 * One sanitized row per session. Only opaque ids and aggregate minutes leave the
 * machine: no cwd, no prompt text, no dialog titles.
 */
export function sessionRows(sessions, bounds, options = {}) {
	const label = options.label ?? ((hash) => hash);
	return sessions
		.filter((session) => session.start >= bounds.from && session.start < bounds.to)
		.map((session) => {
			const runs = session.runs;
			const complete = runs.filter((run) => !run.incomplete);
			const wallMs = complete.reduce((sum, run) => sum + run.wallMs, 0);
			const dialogMs = complete.reduce((sum, run) => sum + run.dialogMs, 0);
			const inputs = interactiveInputs(session);
			const lastReturn = session.returns.at(-1);
			return {
				day: localDay(session.start),
				start: new Date(session.start).toISOString(),
				end: new Date(session.end).toISOString(),
				project: label(session.project),
				role: session.role,
				end_reason: session.endReason ?? "",
				runs: runs.length,
				incomplete_runs: runs.filter((run) => run.incomplete).length,
				aborted_runs: runs.filter((run) => run.aborted).length,
				wall_minutes: round(wallMs),
				dialog_minutes: round(dialogMs),
				outside_dialog_minutes: round(wallMs - dialogMs),
				submits: inputs.filter(isSubmission).length,
				steers: inputs.filter((input) => input.delivery === "steer").length,
				queued: inputs.filter((input) => input.delivery === "followUp").length,
				next_input_minutes: lastReturn ? round(lastReturn.gapMs) : "",
				session_id: session.session,
				device: session.device,
			};
		});
}

function round(ms) {
	return Math.round((ms / 60_000) * 10) / 10;
}

export function formatDuration(ms) {
	if (ms === undefined || ms === null) return "—";
	if (ms < 1000) return "0s";
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return rest === 0 ? `${hours}h` : `${hours}h ${String(rest).padStart(2, "0")}m`;
}

export function clock(ts) {
	const date = new Date(ts);
	const pad = (value) => String(value).padStart(2, "0");
	return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
