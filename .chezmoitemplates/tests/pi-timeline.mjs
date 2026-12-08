// Verifies pi-timeline capture: which events land in the log, how sessions are
// classified as user vs delegated, and that no content or path ever reaches
// disk. Drives the extension's handlers directly, so it runs in milliseconds
// and needs no model call; the live hook proof is a separate smoke test.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// config.mjs reads these at import time, so they must be set before any dynamic
// import below. The 40ms heartbeat makes the interval observable.
const dataDir = mkdtempSync(path.join(tmpdir(), "pi-timeline-test-"));
process.env.PI_TIMELINE_DIR = dataDir;
process.env.PI_TIMELINE_HEARTBEAT_MS = "40";
delete process.env.PI_TIMELINE;
for (const marker of ["PI_TIMELINE_ROLE", "PI_SUBAGENT_CHILD", "PI_SUBAGENTS_HERDR_BRIDGE"]) {
	delete process.env[marker];
}

const here = path.dirname(new URL(import.meta.url).pathname);
const extensionDir = path.resolve(here, "../../dot_pi/agent/extensions/pi-timeline");
const { default: install } = await import(pathToFileURL(path.join(extensionDir, "index.ts")).href);
const { projectIdFor, readAll } = await import(pathToFileURL(path.join(extensionDir, "config.mjs")).href);

const handlers = new Map();
const commands = new Map();
install({
	on(name, handler) {
		handlers.set(name, [...(handlers.get(name) ?? []), handler]);
	},
	registerCommand(name, options) {
		commands.set(name, options);
	},
});

async function fire(name, event, ctx) {
	for (const handler of handlers.get(name) ?? []) await handler(event, ctx);
}

function context({ id, cwd, file, parent, idle = true }) {
	// `idle` is read through a box so a test can flip it between events.
	const state = { idle };
	return {
		cwd,
		mode: "tui",
		state,
		sessionManager: {
			getSessionId: () => id,
			getCwd: () => cwd,
			getSessionFile: () => file,
			getHeader: () => (file ? { cwd, ...(parent ? { parentSession: parent } : {}) } : undefined),
		},
		isIdle: () => state.idle,
		ui: { notify: () => {} },
	};
}

const cwd = "/tmp/pi-timeline-toy";
const userFile = "/tmp/pi-timeline-toy/.pi/sessions/user.jsonl";
const childFile = "/tmp/pi-timeline-toy/.pi/sessions/child.jsonl";
const nestedFile = "/tmp/pi-timeline-toy/.pi/sessions/nested.jsonl";

const user = context({ id: "sess-user", cwd, file: userFile });
const events = () => readAll();

try {
	// --- A: the human's session comes first in the process -------------------
	await fire("session_start", { reason: "startup" }, user);
	await fire("input", { text: "SYNTHETIC_PROMPT_does_not_belong_in_the_log", source: "interactive" }, user);
	await fire("agent_start", {}, user);
	user.state.idle = false;
	await fire("input", { text: "SYNTHETIC_STEER", source: "interactive", streamingBehavior: "steer" }, user);
	await fire("ui_prompt_start", { reason: "ui_prompt", kind: "confirm", title: "SYNTHETIC_DIALOG_TITLE" }, user);
	await fire("ui_prompt_end", {}, user);
	await fire("agent_end", {}, user);
	await fire("agent_settled", { aborted: true }, user);

	const first = events().filter((event) => event.session === "sess-user");
	assert.equal(first[0].kind, "session_start");
	assert.equal(first[0].role, "user", "the first session in a process is the human's");
	assert.equal(first[0].roleSource, "first-in-process");
	assert.equal(first[0].reason, "startup");

	const steer = first.find((event) => event.kind === "input" && event.delivery === "steer");
	assert.equal(steer?.source, "interactive");
	assert.equal(steer?.mode, "tui");
	assert.equal(steer?.idle, false);

	const settled = first.find((event) => event.kind === "agent_settled");
	assert.equal(settled?.aborted, true, "an aborted run stays visible");

	const dialog = first.find((event) => event.kind === "dialog_start");
	assert.equal(dialog?.dialog, "confirm");
	assert.equal(first.some((event) => event.kind === "dialog_end"), true);

	// --- B: subagents and nesting, running concurrently ---------------------
	const childA = context({ id: "sess-child-a", cwd, file: childFile, parent: userFile, idle: false });
	await fire("session_start", { reason: "startup" }, childA);
	const childB = context({ id: "sess-child-b", cwd, file: undefined, parent: undefined, idle: false });
	await fire("session_start", { reason: "startup" }, childB);
	const nested = context({ id: "sess-nested", cwd, file: nestedFile, parent: childFile, idle: false });
	await fire("session_start", { reason: "startup" }, nested);

	const roleOf = (session) =>
		events().find((event) => event.session === session && event.kind === "session_start");
	assert.equal(roleOf("sess-child-a")?.role, "delegated", "a spawn during a live session is delegated");
	assert.equal(roleOf("sess-child-a")?.roleSource, "concurrent");
	assert.equal(roleOf("sess-child-a")?.parent, "sess-user", "parentage is an opaque session id");
	assert.equal(roleOf("sess-child-b")?.role, "delegated", "an in-memory child has no file to match");
	assert.equal(roleOf("sess-nested")?.role, "delegated", "nested spawns stay delegated");
	assert.equal(roleOf("sess-nested")?.parent, "sess-child-a");

	// A child shutting down must not arm the replacement flag.
	await fire("session_shutdown", { reason: "quit" }, childB);
	const lateChild = context({ id: "sess-child-c", cwd, file: undefined, idle: false });
	await fire("session_start", { reason: "startup" }, lateChild);
	assert.equal(roleOf("sess-child-c")?.role, "delegated");
	assert.equal(roleOf("sess-child-c")?.roleSource, "concurrent");

	// --- C: heartbeat keeps a crashed session bounded -----------------------
	await new Promise((resolve) => setTimeout(resolve, 130));
	assert.ok(
		events().some((event) => event.kind === "heartbeat" && event.role === "delegated"),
		"heartbeats fire for live sessions",
	);

	// --- D: the kill switch stops writing without a restart -----------------
	writeFileSync(path.join(dataDir, "disabled"), "");
	const before = events().length;
	await fire("input", { source: "interactive" }, user);
	assert.equal(events().length, before, "a disabled tracker writes nothing");
	rmSync(path.join(dataDir, "disabled"));
	await fire("input", { source: "interactive" }, user);
	assert.equal(events().length, before + 1, "capture resumes when the sentinel is removed");

	// --- E: /fork is a replacement, not a spawn ----------------------------
	await fire("session_shutdown", { reason: "fork" }, user);
	const forked = context({ id: "sess-forked", cwd, file: "/tmp/pi-timeline-toy/.pi/sessions/forked.jsonl", parent: userFile });
	await fire("session_start", { reason: "fork" }, forked);
	assert.equal(roleOf("sess-forked")?.role, "user", "a fork inherits the human's role");
	assert.equal(roleOf("sess-forked")?.roleSource, "replacement");
	assert.equal(roleOf("sess-forked")?.parent, undefined, "the old session is gone, so no parent id");

	await fire("session_shutdown", { reason: "quit" }, forked);
	const ended = events().filter((event) => event.session === "sess-forked").at(-1);
	assert.equal(ended?.kind, "session_end");
	assert.equal(ended?.reason, "quit");

	for (const [marker, value] of Object.entries({
		PI_TIMELINE_ROLE: "background", PI_SUBAGENT_CHILD: "1", PI_SUBAGENTS_HERDR_BRIDGE: "1",
	})) {
		const worker = context({ id: marker, cwd });
		process.env[marker] = value;
		await fire("session_start", { reason: "startup" }, worker);
		delete process.env[marker];
		assert.equal(roleOf(marker)?.role, "delegated", `${marker} identifies even the first session in a process`);
		assert.equal(roleOf(marker)?.roleSource, "worker-marker");
		await fire("session_shutdown", { reason: "quit" }, worker);
	}

	// --- G: projects name themselves from the directory ---------------------
	const repo = path.join(dataDir, "fakerepo");
	mkdirSync(path.join(repo, ".git"), { recursive: true });
	const deep = path.join(repo, "pkg", "deep");
	mkdirSync(deep, { recursive: true });
	await fire("session_start", { reason: "startup" }, context({ id: "sess-named", cwd: deep }));
	const named = JSON.parse(readFileSync(path.join(dataDir, "projects.json"), "utf8"));
	assert.equal(named[projectIdFor(deep)], "fakerepo", "the enclosing repo names the project");

	// The same directory can host different branches during one Pi session.
	const branchRepo = path.join(dataDir, "branch-repo");
	mkdirSync(branchRepo);
	const git = (...args) => execFileSync("git", args, { cwd: branchRepo, stdio: "ignore" });
	git("init", "--quiet");
	const branched = context({ id: "branch-test", cwd: branchRepo });
	await fire("session_start", { reason: "startup" }, branched);
	const branches = ["timeline-test/one", "timeline-test/two"];
	for (const branch of branches) {
		git("symbolic-ref", "HEAD", `refs/heads/${branch}`);
		await fire("input", { source: "interactive" }, branched);
		await fire("agent_start", {}, branched);
		await fire("agent_settled", { aborted: false }, branched);
	}
	const starts = events().filter((e) => e.session === "branch-test" && e.kind === "agent_start");
	assert.equal(starts[0].project, starts[1].project);
	assert.match(starts[0].branch ?? "", /^[a-f0-9]{16}$/, "record a branch ID, not its name");
	assert.notEqual(starts[0].branch, starts[1].branch, "sample the branch at every run start");
	const cli = (...args) => execFileSync(process.execPath, [path.join(extensionDir, "cli.mjs"), ...args], { encoding: "utf8" });
	assert.match(cli("report", "--range", "day"), /branch-repo \[timeline-test\/two\]/);
	assert.match(cli("report", "--range", "month"), /branch-repo \[timeline-test\/one\]/);
	assert.doesNotMatch(cli("export", "--format", "json", "--anonymous"), /timeline-test\//);

	// --- F: nothing sensitive survived --------------------------------------
	const raw = readdirSync(dataDir)
		.filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name))
		.flatMap((day) =>
			readdirSync(path.join(dataDir, day))
				.filter((name) => name.endsWith(".jsonl"))
				.map((name) => readFileSync(path.join(dataDir, day, name), "utf8")),
		)
		.join("");
	for (const secret of ["SYNTHETIC_PROMPT", "SYNTHETIC_STEER", "SYNTHETIC_DIALOG_TITLE", cwd, "fakerepo", ...branches, ".jsonl"]) {
		assert.equal(raw.includes(secret), false, `log must not contain ${secret}`);
	}

	for (const event of events()) {
		assert.equal(event.v, 1);
		assert.match(event.id, /^[0-9a-f]{8}-\d+$/);
		assert.ok(event.ts.endsWith("Z"), "timestamps are UTC");
		assert.ok(event.kind && event.device && event.proc && event.session);
		assert.match(event.project, /^[0-9a-f]{16}$/, "projects are opaque hashes");
		assert.ok(["user", "delegated"].includes(event.role));
		for (const forbidden of ["cwd", "file", "title", "text", "path", "hostname"]) {
			assert.equal(forbidden in event, false, `event must not carry ${forbidden}`);
		}
	}

	assert.ok(commands.has("timeline"), "the /timeline status command is registered");
	console.log(`pi-timeline capture: ${events().length} events verified`);
	rmSync(dataDir, { recursive: true, force: true });
} catch (error) {
	console.error(`capture log kept for inspection: ${dataDir}`);
	throw error;
}
