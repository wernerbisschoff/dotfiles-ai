// Pins down the derivation against the handover's acceptance scenarios: the
// normal handoff, retries collapsing into one run, aborts, an unsettled run
// after a kill, parallel terminals that must not borrow each other's data, and
// the strings that must never reach an export.
//
// Times are built from local-time constructors and rendered to UTC ISO, so the
// assertions hold in any timezone while still exercising the local bucketing.
import assert from "node:assert/strict";
import {
	buildSessions,
	rangeBounds,
	sessionRows,
	summarize,
	unionMs,
} from "../../dot_pi/agent/extensions/pi-timeline/derive.mjs";

const DEVICE = "dev-A";
const P1 = "aaaaaaaaaaaaaaaa";
const P2 = "bbbbbbbbbbbbbbbb";

function at(day, hour, minute, second = 0) {
	return new Date(2026, 11, day, hour, minute, second).toISOString();
}

let sequence = 0;
function event(kind, ts, session, extra = {}) {
	sequence += 1;
	return {
		v: 1,
		id: `proc-${sequence}`,
		ts,
		device: DEVICE,
		proc: "proc",
		kind,
		session,
		project: extra.project ?? P1,
		role: extra.role ?? "user",
		...(extra.source === "interactive" ? { mode: "tui" } : {}),
		...extra,
	};
}


const minutes = (ms) => ms / 60_000;

// --- A: the normal handoff -------------------------------------------------
// Submitted 10:00, run 10:01, dialog 10:03-10:08, settles 10:12, next input
// 10:20 -> 11m elapsed, 5m dialog, 8m to next input.
const handoff = [
	event("input", at(4, 10, 0), "u1", { source: "interactive", delivery: "idle", idle: true }),
	event("agent_start", at(4, 10, 1), "u1"),
	event("dialog_start", at(4, 10, 3), "u1", { dialog: "confirm" }),
	event("dialog_end", at(4, 10, 8), "u1"),
	event("agent_end", at(4, 10, 12), "u1"),
	event("agent_settled", at(4, 10, 12), "u1", { aborted: false }),
	event("input", at(4, 10, 20), "u1", { source: "interactive", delivery: "idle", idle: true }),
];

// --- B: retries collapse into one run; an abort stays visible -------------
const retries = [
	event("input", at(4, 11, 0), "u2", { source: "interactive", delivery: "idle", idle: true }),
	event("agent_start", at(4, 11, 0), "u2"),
	event("agent_end", at(4, 11, 2), "u2"),
	event("agent_start", at(4, 11, 3), "u2"), // queued continuation: not a new run
	event("agent_end", at(4, 11, 5), "u2"),
	event("agent_settled", at(4, 11, 6), "u2", { aborted: false }),
	event("agent_start", at(4, 11, 10), "u2"),
	event("agent_end", at(4, 11, 11), "u2"),
	event("agent_settled", at(4, 11, 11), "u2", { aborted: true }),
	event("session_end", at(4, 11, 12), "u2", { reason: "quit" }),
];

// --- C: kill mid-run stays incomplete, and a later session is not a return --
const killed = [
	event("input", at(4, 12, 0), "u3", { source: "interactive", delivery: "idle", idle: true }),
	event("agent_start", at(4, 12, 0), "u3"),
	event("heartbeat", at(4, 12, 25), "u3"),
	// no settle, no session_end: SIGKILL
	event("session_start", at(4, 12, 40), "u4", { reason: "startup", roleSource: "first-in-process" }),
	event("input", at(4, 12, 41), "u4", { source: "interactive", delivery: "idle", idle: true }),
];

// --- D: two terminals; the settled one must not borrow the other's input ---
const parallel = [
	event("agent_start", at(4, 13, 0), "p1"),
	event("agent_settled", at(4, 13, 5), "p1", { aborted: false }),
	event("input", at(4, 13, 10), "p2", { source: "interactive", delivery: "idle", idle: true }),
];

// --- E: steering and queued input are not returns -------------------------
const steering = [
	event("input", at(4, 14, 0), "s1", { source: "interactive", delivery: "idle", idle: true }),
	event("agent_start", at(4, 14, 0), "s1"),
	event("input", at(4, 14, 1), "s1", { source: "interactive", delivery: "steer", idle: false }),
	event("input", at(4, 14, 2), "s1", { source: "interactive", delivery: "followUp", idle: true }),
	event("agent_settled", at(4, 14, 20), "s1", { aborted: false }),
];

// --- F: a delegated session's inputs are the runner, not the human --------
const delegated = [
	event("session_start", at(4, 15, 0), "d1", { role: "delegated", roleSource: "concurrent", parent: "u1" }),
	event("input", at(4, 15, 0, 1), "d1", { source: "interactive", delivery: "idle", idle: true, role: "delegated" }),
	event("agent_start", at(4, 15, 0, 2), "d1", { role: "delegated" }),
	event("agent_settled", at(4, 15, 2), "d1", { role: "delegated", aborted: false }),
];

// --- G: hour bucketing splits a run at the boundary ----------------------
const crossing = [
	event("agent_start", at(4, 9, 45), "h1"),
	event("agent_settled", at(4, 10, 15), "h1", { aborted: false }),
];

const all = [...handoff, ...retries, ...killed, ...parallel, ...steering, ...delegated, ...crossing];
const sessions = buildSessions(all);
const bounds = rangeBounds("day", "2026-12-04");
const label = (hash) => ({ [P1]: "toy", [P2]: "other" })[hash] ?? hash;
const model = summarize(sessions, bounds, { label });

const find = (id) => sessions.find((entry) => entry.session === id);

// A: the handoff numbers the brief asks for.
const u1 = find("u1");
assert.equal(u1.runs.length, 1);
const [runA] = u1.runs;
assert.equal(minutes(runA.wallMs), 11, "10:01 to 10:12 is 11 minutes");
assert.equal(minutes(runA.dialogMs), 5, "10:03 to 10:08 is 5 minutes of observed dialog");
assert.equal(minutes(runA.outsideMs), 6, "the remainder is labelled, not guessed");
assert.equal(u1.returns.length, 1);
assert.equal(minutes(u1.returns[0].gapMs), 8, "10:12 to 10:20 is 8 minutes to the next input");
assert.equal(u1.returns[0].inputTs, Date.parse(at(4, 10, 20)));

// B: retries stay inside one run anchored to the first start; the abort is separate.
const u2 = find("u2");
assert.equal(u2.runs.length, 2, "two settles are two runs, not three");
assert.equal(u2.runs[0].start, Date.parse(at(4, 11, 0)), "anchored to the first low-level start");
assert.equal(minutes(u2.runs[0].wallMs), 6);
assert.equal(u2.runs[0].retries, 1, "the queued continuation is a retry inside the run");
assert.equal(u2.runs[0].aborted, false);
assert.equal(u2.runs[1].aborted, true, "an aborted run stays visible");
assert.equal(u2.returns.length, 0, "a settled run followed by quit has no measured gap");

// C: no settlement means no wall time, and a reboot does not close the run.
const u3 = find("u3");
assert.equal(u3.runs.length, 1);
assert.equal(u3.runs[0].incomplete, true);
assert.equal(u3.runs[0].wallMs, undefined, "an unsettled run has no elapsed time");
assert.equal(minutes(u3.runs[0].observedMs), 25, "only last-seen is knowable");
assert.equal(u3.returns.length, 0);
const u4 = find("u4");
assert.equal(u4.start, Date.parse(at(4, 12, 40)), "the reboot is its own session");
assert.equal(u4.role, "user");

// D: a settle in one session is never paired with a different session's input.
const p1 = find("p1");
assert.equal(p1.returns.length, 0, "another terminal's input is not a return");

// E: steer and queued input are counted, but never as a return.
const s1 = find("s1");
assert.equal(s1.returns.length, 0);
assert.equal(s1.inputs.filter((input) => input.delivery === "steer").length, 1);
assert.equal(s1.inputs.filter((input) => input.delivery === "followUp").length, 1);

// F: a delegated session is recognised and excluded from human handoff numbers.
const d1 = find("d1");
assert.equal(d1.role, "delegated");
assert.equal(d1.parent, "u1", "parentage is the opaque session id");
assert.equal(d1.returns.length, 0, "the runner feeding a child is not a human return");

// Totals separate what the human did from what the agents did.
assert.equal(model.totals.submits, 7, "u1 x2, u2, u3, u4, p2, s1: delegated and steer/queued excluded");
assert.equal(model.totals.steers, 1);
assert.equal(model.totals.queued, 1);
assert.equal(model.totals.delegatedSessions, 1);
assert.equal(model.totals.humanSessions, 6, "sessions without an observed interactive input are not counted as human");
assert.equal(model.totals.abortedRuns, 1);
assert.equal(model.totals.incompleteRuns, 1);
assert.equal(model.totals.dialogsUnpaired, 0);

// G: hour buckets split at local boundaries, so a run crossing 10:00 counts in both.
assert.equal(minutes(model.hours[9].runMs), 15, "only the 09:45-10:00 slice");
assert.equal(minutes(model.hours[10].runMs), 26, "15m crossing run + the 11m handoff run");
assert.equal(model.hours[10].submits, 2, "u1 submitted at 10:00 and returned at 10:20");
assert.equal(model.hours[9].submits, 0);

// Overlapping dialogs coalesce instead of double counting: prompts can nest.
assert.equal(unionMs([[0, 10], [5, 15]]), 15);
assert.equal(unionMs([[0, 10], [10, 20]]), 20);

// The export is sanitized by construction: opaque ids and minutes only.
const rows = sessionRows(sessions, bounds, { label });
assert.equal(rows.length, 9, "one row per session, including the delegated child and the crossing run");
const first = rows.find((row) => row.session_id === "u1");
assert.equal(first.project, "toy");
assert.equal(first.wall_minutes, 11);
assert.equal(first.dialog_minutes, 5);
assert.equal(first.outside_dialog_minutes, 6);
assert.equal(first.next_input_minutes, 8);
assert.equal(first.role, "user");
for (const row of rows) {
	assert.match(row.session_id, /^[a-z0-9]+$/);
	assert.match(row.device, /^dev-/);
	for (const forbidden of ["cwd", "cwd_label", "prompt", "title", "path"]) {
		assert.equal(forbidden in row, false, `export must not carry ${forbidden}`);
	}
}
const serialized = JSON.stringify(rows);
for (const secret of ["/Users/", "/tmp/", "toy/", ".jsonl"]) {
	assert.equal(serialized.includes(secret), false, `export must not contain ${secret}`);
}

// Week bounds are Mon-Sun and contain the anchor date.
const week = rangeBounds("week", "2026-12-04");
assert.equal(week.days.length, 7);
assert.equal(new Date(`${week.days[0]}T12:00:00`).getDay(), 1, "week starts on Monday");
assert.ok(week.days.includes("2026-12-04"));


const evidence = [
	event("input", at(4, 16, 0), "mixed", { source: "interactive", delivery: "idle" }),
	event("agent_start", at(4, 16, 1), "mixed", { branch: "1111111111111111" }),
	event("agent_start", at(4, 16, 2), "mixed", { branch: "2222222222222222" }), // continuation
	event("agent_settled", at(4, 16, 3), "mixed"),
	event("input", at(4, 16, 4), "mixed", { source: "rpc", delivery: "idle" }),
	event("input", at(4, 16, 4, 1), "mixed", { source: "interactive", mode: "print", delivery: "idle" }),
	event("input", at(4, 16, 4, 2), "mixed", { source: "interactive", mode: undefined, delivery: "idle" }),
	event("agent_start", at(4, 16, 4), "mixed", { branch: "2222222222222222" }),
	event("input", at(4, 16, 5), "mixed", { source: "extension", delivery: "steer" }),
	event("agent_settled", at(4, 16, 6), "mixed"),
	event("input", at(4, 16, 7), "mixed", { source: "interactive", delivery: "followUp" }),
	event("input", at(4, 16, 8), "mixed", { delivery: "idle" }),
	event("input", at(4, 16, 9), "mixed", { source: "interactive", delivery: "idle" }),
];
const activitySessions = buildSessions([...evidence, ...delegated]);
const activity = summarize(activitySessions, bounds);
assert.equal(activity.totals.submits, 2, "API, extension, unknown and delegated inputs do not count as human submissions");
assert.equal(activity.totals.steers, 0);
assert.equal(activity.totals.queued, 1);
assert.equal(activity.totals.unverifiedInputs, 1, "legacy inputs without a runtime mode are reported separately");
assert.equal(activity.hours[16].submits, 2);
assert.equal(activity.byProject[0].submits, 2);
assert.equal(activity.byDay[0].submits, 2);
assert.deepEqual(activity.totals.returns, [{
	settleTs: Date.parse(at(4, 16, 6)),
	inputTs: Date.parse(at(4, 16, 9)),
	gapMs: 3 * 60_000,
}], "a verified idle submission counts once, from the latest settle in its own session");
assert.equal(activity.hours[16].returns, 1, "the hour counts one return, not one per preceding settle");
assert.deepEqual(activity.runs.map((r) => [r.activity, r.branch]), [
	["background", undefined], ["interactive", "1111111111111111"], ["unattributed", "2222222222222222"],
], "attribute work at the first start without mistaking automated input for interaction");
assert.equal(activity.totals.runActivity.interactive.wallMs, 120_000);
assert.equal(activity.totals.runActivity.background.runs, 1);
assert.equal(activity.totals.runActivity.unattributed.runs, 1);
assert.equal(activity.byBranch.length, 2);
const activityRows = sessionRows(activitySessions, bounds);
assert.equal(activityRows.find((row) => row.session_id === "mixed").submits, 2);
assert.equal(activityRows.find((row) => row.session_id === "d1").submits, 0);

const [repeated] = buildSessions([
	...evidence,
	event("input", at(4, 16, 10), "mixed", { source: "interactive", delivery: "idle" }),
	event("agent_start", at(4, 16, 11), "mixed"),
	event("agent_settled", at(4, 16, 12), "mixed"),
	event("input", at(4, 16, 13), "mixed", { source: "interactive", delivery: "idle" }),
]);
assert.deepEqual(repeated.returns.map(({ inputTs }) => inputTs), [
	Date.parse(at(4, 16, 9)), Date.parse(at(4, 16, 13)),
], "a later submission needs a new settle to count as another return");

console.log(`pi-timeline report: ${sessions.length} sessions, ${model.runs.length} runs verified`);
