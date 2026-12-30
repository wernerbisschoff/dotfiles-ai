/**
 * user-queue — let the agent queue messages for the user.
 *
 * Mid-turn findings, pending decisions, and status notes normally land
 * in the transcript, where finding them later means scrolling a loaded
 * conversation. Instead the agent calls `queue_message`; the messages
 * collect in a queue surfaced without scrolling:
 *
 *   • A widget above the editor shows the unread count and a one-line
 *     preview of the newest message.
 *   • `/queue` opens every queued message in full as one scrollable
 *     document (↑/↓, PgUp/PgDn, Home/End, mouse wheel); closing it
 *     marks all of them read.
 *   • `/queue clear` discards unread messages without reading.
 *
 * State persists as custom session entries (`user-queue`) so the queue
 * survives /reload, resume, and restarts. Custom entries do not enter
 * LLM context. Queued text is a heads-up for the user, not a substitute
 * for the agent's final answer.
 */

import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import {
	Key,
	type Component,
	type TuiMouseEvent,
	type TuiMouseEventResult,
	matchesKey,
	truncateToWidth,
	wrapTextWithAnsi,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { Type, type Static } from "typebox";

const ENTRY = "user-queue";
const WIDGET = "user-queue";

const KINDS = ["note", "question", "done", "blocked"] as const;
type Kind = (typeof KINDS)[number];

type QueuedMessage = {
	id: string;
	text: string;
	kind: Kind;
	ts: number;
};

type QueueEvent =
	| { type: "queued"; item: QueuedMessage }
	| { type: "read"; ids: string[] }
	| { type: "cleared" };

const parameters = Type.Object({
	text: Type.String({
		description: "Message text shown to the user",
	}),
	kind: Type.Optional(
		StringEnum(KINDS, {
			description:
				"note: general heads-up; question: needs the user's input; done: finished outcome; blocked: work is stuck",
		}),
	),
});
type QueueParams = Static<typeof parameters>;

function firstLine(text: string): string {
	return text.split("\n")[0] ?? "";
}

/** Scrollable overlay shown by /queue: every queued message, in full, as one document. */
class QueueOverlay implements Component {
	private offset = 0;
	private width = 80;
	private cachedWidth = 0;
	private cachedLines: string[] = [];

	constructor(
		private readonly items: QueuedMessage[],
		private readonly tui: {
			requestRender(): void;
			terminal?: { rows?: number };
		},
		private readonly theme: Theme,
		private readonly done: (viewedIds: string[]) => void,
	) {}

	invalidate(): void {
		this.cachedWidth = 0;
	}

	private visibleRows(): number {
		const rows = this.tui.terminal?.rows;
		if (typeof rows !== "number" || rows <= 0) return 14;
		// Content rows only: frame border, header, and footer add 7 lines.
		return Math.min(32, Math.max(6, rows - 11));
	}

	private lines(): string[] {
		const inner = Math.max(10, Math.max(12, this.width) - 4);
		if (inner === this.cachedWidth) return this.cachedLines;
		const out: string[] = [];
		this.items.forEach((m, i) => {
			if (i > 0)
				out.push("", this.theme.fg("dim", "─".repeat(Math.min(24, inner))), "");
			out.push(
				this.theme.fg(
					"accent",
					`${m.kind} — ${new Date(m.ts).toLocaleString()}`,
				),
				"",
			);
			out.push(...wrapTextWithAnsi(m.text, inner));
		});
		this.cachedWidth = inner;
		this.cachedLines = out;
		return out;
	}

	private maxOffset(): number {
		return Math.max(0, this.lines().length - this.visibleRows());
	}

	private scroll(delta: number): void {
		this.offset = Math.min(
			this.maxOffset(),
			Math.max(0, this.offset + delta),
		);
		this.tui.requestRender();
	}

	render(width: number): string[] {
		this.width = width;
		const panel = Math.max(12, width);
		const inner = panel - 4;
		const lines = this.lines();
		const visible = this.visibleRows();
		const start = Math.min(this.offset, this.maxOffset());
		const end = Math.min(lines.length, start + visible);
		const border = (s: string) => this.theme.fg("dim", s);
		const frame = (line: string) =>
			`${border("│")} ${line}${" ".repeat(Math.max(0, inner - visibleWidth(line)))} ${border("│")}`;
		const top = `${border("╭")}${border("─".repeat(panel - 2))}${border("╮")}`;
		const bottom = `${border("╰")}${border("─".repeat(panel - 2))}${border("╯")}`;
		const head = this.theme.fg("accent", "Queued messages");
		const sub = this.theme.fg(
			"muted",
			truncateToWidth(
				`${this.items.length} message(s), shown in full · ↑/↓ PgUp/PgDn or wheel · Esc/q to close`,
				inner,
				"…",
			),
		);
		const foot = this.theme.fg(
			"dim",
			truncateToWidth(
				`Lines ${lines.length > 0 ? start + 1 : 0}–${end} of ${lines.length} · closing marks all read`,
				inner,
				"…",
			),
		);
		return [
			top,
			frame(head),
			frame(sub),
			frame(""),
			...lines.slice(start, end).map(frame),
			frame(""),
			frame(foot),
			bottom,
		];
	}

	handleInput(data: string): void {
		if (matchesKey(data, Key.escape) || data === "q") {
			this.done(this.items.map((m) => m.id));
			return;
		}
		const page = this.visibleRows();
		if (matchesKey(data, Key.up)) this.scroll(-1);
		else if (matchesKey(data, Key.down)) this.scroll(1);
		else if (matchesKey(data, Key.pageUp)) this.scroll(-page);
		else if (matchesKey(data, Key.pageDown)) this.scroll(page);
		else if (matchesKey(data, Key.home)) this.scroll(-this.offset);
		else if (matchesKey(data, Key.end)) this.scroll(this.maxOffset());
	}

	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (event.type === "wheel" && event.wheelDelta) {
			const before = this.offset;
			this.scroll((event.wheelDelta < 0 ? -1 : 1) * 3);
			return { handled: true, render: this.offset !== before };
		}
		return undefined;
	}
}

export default function (pi: ExtensionAPI) {
	let queue: QueuedMessage[] = [];

	function applyEvent(event: QueueEvent): void {
		switch (event.type) {
			case "queued":
				queue.push(event.item);
				break;
			case "read": {
				const read = new Set(event.ids);
				queue = queue.filter((m) => !read.has(m.id));
				break;
			}
			case "cleared":
				queue = [];
				break;
		}
	}

	function renderWidget(ctx: {
		hasUI: boolean;
		ui: { setWidget: (key: string, lines: string[] | undefined) => void };
	}): void {
		if (!ctx.hasUI) return;
		if (queue.length === 0) {
			ctx.ui.setWidget(WIDGET, undefined);
			return;
		}
		const last = queue[queue.length - 1]!;
		ctx.ui.setWidget(WIDGET, [
			`✉ ${queue.length} queued for you — /queue to read`,
			`  ${truncateToWidth(`${last.kind}: ${firstLine(last.text)}`, 90, "…")}`,
		]);
	}

	pi.on("session_start", (_event, ctx) => {
		queue = [];
		for (const entry of ctx.sessionManager.getEntries()) {
			if (entry.type === "custom" && entry.customType === ENTRY) {
				applyEvent(entry.data as QueueEvent);
			}
		}
		renderWidget(ctx);
	});

	pi.registerTool({
		name: "queue_message",
		label: "Queue message for user",
		description:
			"Queue a message for the user to read later without scrolling the transcript. " +
			"Use for findings, pending decisions, and status the user should see on return " +
			"or after the turn. The user drains the queue with /queue; a widget above the " +
			"editor shows the unread count. This does not appear in the transcript and does " +
			"not replace summarizing in your final answer.",
		promptSnippet:
			"Queue a note for the user to read later (no transcript scrolling needed)",
		promptGuidelines: [
			"Use queue_message when the user should see a finding, decision, or status note after the turn or on return, instead of burying it mid-transcript; still summarize in the final answer.",
		],
		parameters,
		async execute(
			_toolCallId: string,
			params: QueueParams,
			_signal: AbortSignal | undefined,
			_onUpdate: unknown,
			ctx: {
				hasUI: boolean;
				ui: {
					setWidget: (key: string, lines: string[] | undefined) => void;
					notify: (msg: string, level: "info" | "warning" | "error") => void;
				};
			},
		) {
			const item: QueuedMessage = {
				id: crypto.randomUUID(),
				text: params.text,
				kind: params.kind ?? "note",
				ts: Date.now(),
			};
			queue.push(item);
			pi.appendEntry(ENTRY, { type: "queued", item } satisfies QueueEvent);
			renderWidget(ctx);
			if (ctx.hasUI) {
				ctx.ui.notify(
					`Queued for you (${item.kind}): ${truncateToWidth(firstLine(item.text), 80, "…")}`,
					item.kind === "blocked" ? "warning" : "info",
				);
			}
			return {
				content: [
					{ type: "text" as const, text: `Queued. ${queue.length} unread.` },
				],
				details: { count: queue.length },
			};
		},
	});

	pi.registerCommand("queue", {
		description:
			"Read messages the agent queued for you (marks them read). '/queue clear' discards unread messages",
		handler: async (args, ctx) => {
			if (queue.length === 0) {
				ctx.ui.notify("No queued messages.", "info");
				renderWidget(ctx);
				return;
			}
			if (args.trim() === "clear") {
				queue = [];
				pi.appendEntry(ENTRY, { type: "cleared" } satisfies QueueEvent);
				renderWidget(ctx);
				ctx.ui.notify("Queued messages cleared.", "info");
				return;
			}
			const items = [...queue];
			if (ctx.hasUI && ctx.mode === "tui") {
				const viewed = await ctx.ui.custom<string[]>(
					(tui, theme, _keybindings, done) =>
						new QueueOverlay(items, tui, theme, done),
					{ overlay: true, overlayOptions: { width: "80%" } },
				);
				const readIds = (viewed ?? []).filter((id) =>
					items.some((m) => m.id === id),
				);
				if (readIds.length > 0) {
					pi.appendEntry(ENTRY, {
						type: "read",
						ids: readIds,
					} satisfies QueueEvent);
					const read = new Set(readIds);
					queue = queue.filter((m) => !read.has(m.id));
				}
				renderWidget(ctx);
				ctx.ui.notify(
					queue.length > 0
						? `Read ${readIds.length} queued message(s); ${queue.length} still queued.`
						: `Read ${readIds.length} queued message(s).`,
					"info",
				);
				return;
			}
			const body = items
				.map(
					(m, i) =>
						`${i + 1}. [${m.kind}] ${new Date(m.ts).toLocaleString()}\n${m.text}`,
				)
				.join("\n\n");
			if (ctx.hasUI) {
				await ctx.ui.editor("Queued messages", body);
			}
			pi.appendEntry(ENTRY, {
				type: "read",
				ids: items.map((m) => m.id),
			} satisfies QueueEvent);
			queue = [];
			renderWidget(ctx);
			ctx.ui.notify(`Read ${items.length} queued message(s).`, "info");
		},
	});
}
