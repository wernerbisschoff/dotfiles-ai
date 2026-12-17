/**
 * acp-continue — resume the task after an ACP compress call.
 *
 * billion-context-pi-lean injects its compress nudge as an ephemeral user
 * message. When the model answers that nudge by calling compress, the tool
 * result comes back and the model often treats compression as the finished
 * request: it replies with a short line about compressing and stops, leaving
 * the original task unfinished until the user types "continue".
 *
 * `turn_end` can append a hidden user message and request one more provider
 * request. When the turn that just ended was a stopping response (no tool
 * calls) and the previous assistant turn was a successful compress call, we
 * add a hidden resume nudge. Idle-compact runs are skipped: their whole point
 * is to stop after compressing.
 */
import type { ExtensionAPI, TurnEndEvent } from "@earendil-works/pi-coding-agent";

const IDLE_COMPACT_TYPE = "acp-idle-check";
const CONTINUE_TYPE = "acp-continue";
const CONTINUE_TEXT =
	"Your compress call finished and the summaries are in place. Compression was context maintenance, not task completion — continue the user's request from where you left off before compressing. Do not stop or wait for the user unless the task is genuinely complete.";

type ContextMessage = TurnEndEvent["context"]["contextMessages"][number];

/** Mirror of ACP's compress result panel: >0 blocks means the fold succeeded. */
function compressedBlocks(text: string): number {
	if (!text.trimStart().startsWith("▣ ACP |")) return -1;
	const legacy = text.match(/, (\d+) blocks?\)/);
	if (legacy) return Number(legacy[1]);
	const index = text.indexOf(", blocks: ");
	if (index === -1) return -1;
	const header = text.slice(index).split("\n", 1)[0] ?? "";
	return header.match(/\bb\d+(?:\(T\d+\))?=/g)?.length ?? 0;
}

function messageText(message: ContextMessage): string {
	const content = (message as { content?: unknown }).content;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((block) => (block?.type === "text" ? String(block.text ?? "") : ""))
		.join("\n");
}

function toolCalls(message: ContextMessage): Array<{ id?: string; name?: string }> {
	const content = (message as { content?: unknown }).content;
	if (!Array.isArray(content)) return [];
	return content.filter((block) => block?.type === "toolCall");
}

/** True when the stopping response follows a successful compress turn. */
function stoppedAfterCompress(messages: ContextMessage[], currentIndex: number): boolean {
	const current = messages[currentIndex];
	if (current?.role !== "assistant" || toolCalls(current).length > 0) return false;

	// Only look inside this user request; a user/custom message in between
	// means the compress turn belongs to an earlier request.
	let previousIndex = -1;
	for (let i = currentIndex - 1; i >= 0; i--) {
		const message = messages[i];
		if (message.role === "assistant") {
			previousIndex = i;
			break;
		}
		if (message.role === "user" || message.role === "custom") return false;
	}
	if (previousIndex < 0) return false;

	const previous = messages[previousIndex];
	const compressIds = new Set<string>();
	for (const call of toolCalls(previous)) {
		if (call.name === "compress" && call.id) compressIds.add(call.id);
	}
	if (compressIds.size === 0) return false;

	for (let i = previousIndex + 1; i < currentIndex; i++) {
		const message = messages[i] as {
			role?: string;
			toolCallId?: string;
			isError?: boolean;
		};
		if (message.role !== "toolResult" || !message.toolCallId || !compressIds.has(message.toolCallId)) continue;
		if (message.isError) continue;
		if (compressedBlocks(messageText(messages[i])) > 0) return true;
	}
	return false;
}

/** Idle compact starts with an extension-authored custom message. */
function isIdleCompactRun(messages: ContextMessage[], currentIndex: number): boolean {
	for (let i = currentIndex - 1; i >= 0; i--) {
		const message = messages[i] as { role?: string; customType?: string };
		if (message.role === "user") return false;
		if (message.role === "custom") return message.customType === IDLE_COMPACT_TYPE;
	}
	return false;
}

export default function (pi: ExtensionAPI): void {
	pi.on("turn_end", (event) => {
		if (event.outcome !== "completed" || event.toolResults.length > 0) return;

		const messages = event.context.contextMessages;
		const lastAssistant = messages.findLastIndex((message) => message.role === "assistant");
		if (lastAssistant < 0) return;
		if (isIdleCompactRun(messages, lastAssistant)) return;
		if (!stoppedAfterCompress(messages, lastAssistant)) return;

		return {
			entries: [
				...event.entries,
				{
					type: "custom_message" as const,
					customType: CONTINUE_TYPE,
					content: CONTINUE_TEXT,
					display: false,
				},
			],
			continue: true,
		};
	});
}
