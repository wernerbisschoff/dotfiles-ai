/**
 * pi-timeline — local, metadata-only capture of Pi handoffs.
 *
 * Records when input is submitted, when runs start and settle, when a native
 * dialog blocks Pi, and when a session opens or closes. Every record is
 * metadata: opaque device/project/session ids, an event kind, and a UTC
 * timestamp. Prompt text, replies, tool arguments, file paths, dialog titles,
 * hostnames, and session file paths are never written.
 *
 * Background workers launch with PI_TIMELINE_ROLE=background. pi-subagents
 * launch markers also work. Human activity requires interactive input in the
 * TUI. Branch IDs are captured at run start; readable branch names stay in a
 * separate local label directory.
 *
 * Install:  chezmoi renders this directory to ~/.pi/agent/extensions/pi-timeline/
 * Verify:   `/timeline` in Pi, or `node ~/.pi/agent/extensions/pi-timeline/cli.mjs status`
 * Report:   `cli.mjs report --range day|week|month [--date YYYY-MM-DD] [--project <alias>]`
 * Export:   `cli.mjs export --format csv|json [--out file]` (opaque ids and minutes only)
 * Disable:  `touch ~/.local/share/pi-timeline/disabled`, or export PI_TIMELINE=off
 *   (cli.mjs disable|enable does the same), then restart Pi to stop capture.
 * Remove:   delete ~/.pi/agent/extensions/pi-timeline/, restart Pi,
 *           then `rm -rf ~/.local/share/pi-timeline`.
 *
 * Capture is deliberately fragile-free: every handler is wrapped so a tracker
 * bug can never break a session. A dropped event shows up as `unknown` in the
 * report rather than as a wrong duration.
 */

import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	DATA_DIR,
	HEARTBEAT_MS,
	branchIdFor,
	captureEnabled,
	loadIdentity,
	projectIdFor,
	projectNameFor,
	readProjects,
	rememberProject,
	todayEventCount,
} from "./config.mjs";

type Role = "user" | "delegated";

type SessionRecord = {
	id: string;
	file?: string;
	parent?: string;
	project: string;
	role: Role;
	roleSource: string;
};

/**
 * Decide whether a session is the human's Pi or an agent spawned inside it.
 *
 * `parentSession` alone is not enough: `/fork` and `/clone` set it too
 * (session-format.md), so a replacement is decided first. A subagent, by
 * contrast, is always created while another session is still live in this
 * process, and Pi's TUI never runs two user sessions at once.
 *
 * A separate worker process otherwise looks like a fresh terminal. The
 * explicit launcher marker takes precedence over the session heuristics.
 */
function classifyRole(input: {
	background: boolean;
	replacementPending: boolean;
	liveSessions: number;
}): { role: Role; source: string } {
	if (input.background) return { role: "delegated", source: "worker-marker" };
	if (input.replacementPending) return { role: "user", source: "replacement" };
	if (input.liveSessions > 0) return { role: "delegated", source: "concurrent" };
	return { role: "user", source: "first-in-process" };
}

const processNonce = randomUUID();
const processShort = processNonce.slice(0, 8);
const sessions = new Map<string, SessionRecord>();

let sequence = 0;
let replacementPending = false;
let cachedDayDir = "";

function logFile(stamp: Date): string {
	return path.join(DATA_DIR, stamp.toISOString().slice(0, 10), `${processNonce}.jsonl`);
}

/**
 * One append-only file per process. A reader that tolerates a partial last
 * line makes concurrent processes safe without locking.
 */
function append(event: Record<string, unknown>): void {
	const stamp = new Date();
	const file = logFile(stamp);
	const dir = path.dirname(file);
	if (dir !== cachedDayDir) {
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		cachedDayDir = dir;
	}
	appendFileSync(
		file,
		`${JSON.stringify({
			v: 1,
			id: `${processShort}-${++sequence}`,
			ts: stamp.toISOString(),
			device: loadIdentity().deviceId,
			proc: processShort,
			...event,
		})}\n`,
		{ mode: 0o600 },
	);
}

function recordFor(ctx: ExtensionContext): SessionRecord | undefined {
	const manager = ctx.sessionManager;
	const id = manager?.getSessionId?.();
	if (!id) return undefined;
	const known = sessions.get(id);
	if (known) return known;

	const header = manager.getHeader?.();
	const cwd = header?.cwd ?? manager.getCwd?.() ?? process.cwd();
	const file = manager.getSessionFile?.();
	const parentFile = header?.parentSession;
	// Resolved through our own live sessions, so the parent is recorded as an
	// opaque session id instead of the header's file path.
	const parent = parentFile
		? [...sessions.values()].find((session) => session.file === parentFile)?.id
		: undefined;
	const { role, source } = classifyRole({
		background: process.env.PI_TIMELINE_ROLE === "background"
			|| process.env.PI_SUBAGENT_CHILD === "1"
			|| process.env.PI_SUBAGENTS_HERDR_BRIDGE === "1",
		replacementPending,
		liveSessions: sessions.size,
	});

	const project = projectIdFor(cwd);
	rememberProject(project, projectNameFor(cwd));
	const record: SessionRecord = {
		id,
		file,
		parent,
		project,
		role,
		roleSource: source,
	};
	sessions.set(id, record);
	return record;
}

function emit(
	ctx: ExtensionContext,
	kind: string,
	extra: Record<string, unknown> = {},
): void {
	if (!captureEnabled()) return;
	const record = recordFor(ctx);
	if (!record) return;
	append({
		kind,
		session: record.id,
		project: record.project,
		role: record.role,
		...(record.parent ? { parent: record.parent } : {}),
		...extra,
	});
}

/** Capture must never break a session, so handler failures are swallowed. */
function safe<A extends unknown[]>(
	handler: (...args: A) => void,
): (...args: A) => void {
	return (...args: A): void => {
		try {
			handler(...args);
		} catch {
			// Missing event beats a crashed session.
		}
	};
}

export default function piTimeline(pi: ExtensionAPI): void {
	pi.on(
		"session_start",
		safe((event, ctx) => {
			const record = recordFor(ctx);
			replacementPending = false;
			emit(ctx, "session_start", {
				reason: event.reason,
				roleSource: record?.roleSource,
			});
		}),
	);

	pi.on(
		"session_shutdown",
		safe((event, ctx) => {
			const record = recordFor(ctx);
			emit(ctx, "session_end", { reason: event.reason });
			if (!record) return;
			sessions.delete(record.id);
			// Only a user session shutting down can preface a replacement runtime.
			if (record.role === "user") replacementPending = true;
		}),
	);

	pi.on(
		"input",
		safe((event, ctx) => {
			emit(ctx, "input", {
				source: event.source,
				mode: ctx.mode,
				// `undefined` means idle, "steer" interrupts a stream, "followUp" queues.
				delivery: event.streamingBehavior ?? "idle",
				idle: ctx.isIdle?.() ?? null,
			});
		}),
	);

	pi.on("agent_start", safe((_event, ctx) => {
		if (!captureEnabled()) return;
		emit(ctx, "agent_start", { branch: branchIdFor(ctx.cwd) });
	}));
	pi.on("agent_end", safe((_event, ctx) => emit(ctx, "agent_end")));
	pi.on(
		"agent_settled",
		safe((event, ctx) => emit(ctx, "agent_settled", { aborted: Boolean(event.aborted) })),
	);
	pi.on(
		"ui_prompt_start",
		// `kind` is the record's own field, so the prompt flavour rides as `dialog`.
		safe((event, ctx) => emit(ctx, "dialog_start", { dialog: event.kind })),
	);
	pi.on("ui_prompt_end", safe((_event, ctx) => emit(ctx, "dialog_end")));

	// Bounds a session that was killed rather than closed: without it a crash is
	// indistinguishable from "Pi was open all afternoon".
	const heartbeat = setInterval(() => {
		if (!captureEnabled()) return;
		for (const record of sessions.values()) {
			append({
				kind: "heartbeat",
				session: record.id,
				project: record.project,
				role: record.role,
			});
		}
	}, HEARTBEAT_MS);
	heartbeat.unref?.();

	pi.registerCommand("timeline", {
		description: "pi-timeline capture status (local, metadata only)",
		handler: async (_args, ctx) => {
			const unaliased = Object.keys(readProjects()).length === 0;
			ctx.ui.notify(
				`capture ${captureEnabled() ? "on" : "off"} · ${todayEventCount()} events today · ` +
					`${unaliased ? "no project names yet" : "projects named"} · ${DATA_DIR}`,
				"info",
			);
		},
	});
}
