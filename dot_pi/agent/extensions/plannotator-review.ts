import { execFile, spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const params = Type.Object({
  kind: Type.Union([Type.Literal("annotate"), Type.Literal("patch")]),
  path: Type.String({ minLength: 1, description: "Local review document or static unified diff" }),
});
const decisionSchema = Type.Object({
  decision: Type.Union([Type.Literal("approved"), Type.Literal("annotated"), Type.Literal("dismissed")]),
  feedback: Type.Optional(Type.String()),
  message: Type.Optional(Type.String()),
});
type Decision = Static<typeof decisionSchema> | { decision: "cancelled" | "failed"; message: string };

function result(details: Decision) {
  return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
}

function decisionFrom(stdout: string): Decision {
  try {
    const value: unknown = JSON.parse(stdout);
    if (Value.Check(decisionSchema, value)) {
      const { decision, feedback, message } = value;
      return { decision, feedback, message };
    }
  } catch {
    // An incomplete or malformed decision cannot authorize work.
  }
  return { decision: "failed", message: "Plannotator did not return a valid decision." };
}

function readyUrl(line: string): URL | undefined {
  const match = /^\s*Plannotator session ready:\s+(http:\/\/\S+)\s*$/.exec(line);
  const url = match && URL.parse(match[1]);
  if (url && url.port && !url.username && !url.password && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    return url;
  }
}

export default function (pi: ExtensionAPI) {
  let active: AbortController | undefined;
  pi.on("session_shutdown", () => active?.abort());

  pi.registerTool({
    name: "plannotator_review",
    label: "Plannotator Review",
    description: "Open a Plannotator gate you own for a local document or static patch. First tell the human what stops and what to review. Wait for the decision in this turn; only approved authorizes the stated scope.",
    parameters: params,
    executionMode: "sequential",
    async execute(_id, { kind, path }, signal, _update, ctx) {
      if (ctx.mode !== "tui") {
        return result({ decision: "failed", message: "Interactive Pi is required. Use the foreground Plannotator CLI instead." });
      }
      if (active) return result({ decision: "failed", message: "A Plannotator review is already pending." });
      const controller = new AbortController();
      active = controller;
      const cancelled = { decision: "cancelled", message: "Review cancelled; no approval received." } as const;
      const reviewTimeout = AbortSignal.timeout(60 * 60_000);
      const stop = AbortSignal.any(signal ? [controller.signal, signal, reviewTimeout] : [controller.signal, reviewTimeout]);
      try {
        if (stop.aborted) return result(cancelled);
        const file = resolve(ctx.cwd, path);
        if (!(await stat(file).catch(() => undefined))?.isFile()) {
          return result({ decision: "failed", message: "Provide a path to an existing local file." });
        }
        if (stop.aborted) return result(cancelled);
        const args = kind === "annotate" ? ["annotate", file] : ["review", "--patch-file", file, "--no-git-remote-check"];
        const child = spawn("plannotator", ["--browser", "none", ...args, "--gate", "--json"], {
          cwd: ctx.cwd,
          stdio: ["ignore", "pipe", "pipe"],
          signal: stop,
          // Rex forwards this loopback port; SSH auto-detection must not bind it publicly.
          env: { ...process.env, PLANNOTATOR_REMOTE: "0", PLANNOTATOR_URL_HOST: "" },
        });
        let failure: string | undefined;
        let stdout = "";
        let url: URL | undefined;
        const { promise: ready, resolve: show } = Promise.withResolvers<URL>();
        const fail = (message: string) => {
          failure = message;
          controller.abort();
        };
        const startup = setTimeout(() => fail("Plannotator did not announce a loopback review URL."), 30_000);
        const lines = createInterface({ input: child.stderr });
        lines.on("line", (line: string) => {
          if (url) return;
          url = readyUrl(line);
          if (url) {
            clearTimeout(startup);
            show(url);
          }
        });
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
          if (stdout.length + chunk.length > 1024 * 1024) fail("Plannotator's decision exceeded the output limit.");
          else stdout += chunk;
        });
        child.on("error", () => {
          if (!stop.aborted) failure = "Could not start Plannotator. Check that it is installed and on PATH.";
        });
        const finished = new Promise<Decision>((done) => {
          child.once("close", (code) => {
            clearTimeout(startup);
            lines.close();
            if (failure) done({ decision: "failed", message: failure });
            else if (reviewTimeout.aborted) done({ decision: "failed", message: "Plannotator review timed out." });
            else if (stop.aborted) done(cancelled);
            else if (code !== 0 || !url) done({ decision: "failed", message: "Plannotator exited without completing the review." });
            else done(decisionFrom(stdout));
          });
        });
        // Allow graceful cancellation, but don't leave a review running if the CLI ignores SIGTERM.
        let killTimer: ReturnType<typeof setTimeout> | undefined;
        const forceStop = () => { killTimer = setTimeout(() => child.kill("SIGKILL"), 1000).unref(); };
        stop.addEventListener("abort", forceStop, { once: true });
        try {
          const link = await Promise.race([ready, finished.then(() => undefined)]);
          if (link && !stop.aborted) {
            const rex = Boolean(process.env.REX_BLOCK);
            await ctx.ui.custom<void>((_tui, theme, keybindings, done) => {
              void finished.then(() => done());
              let opening = false;
              return {
                render: (width) => [
                  theme.fg("accent", "Review in Plannotator"),
                  link.href,
                  rex ? "Enter: open in Rex · Esc: cancel" : "Open the URL in your browser · Esc: cancel",
                ].flatMap((line) => wrapTextWithAnsi(line, width)),
                invalidate() {},
                handleInput(data) {
                  if (keybindings.matches(data, "tui.select.cancel")) controller.abort();
                  else if (rex && !opening && !stop.aborted && keybindings.matches(data, "tui.select.confirm")) {
                    opening = true;
                    execFile("rex", ["open", link.href], { timeout: 10_000, signal: stop }, (error) => {
                      opening = false;
                      if (error && !stop.aborted) ctx.ui.notify("Rex could not open Plannotator. Check Remote Control or open the link manually.", "warning");
                    });
                  }
                },
              };
            }, { blocked: { kind: "permission", message: "Review in Plannotator" } });
          }
          const decision = await finished;
          return result(stop.aborted && decision.decision !== "failed" ? cancelled : decision);
        } finally {
          // Also reap the CLI if the TUI was replaced or failed to open.
          controller.abort();
          await finished;
          stop.removeEventListener("abort", forceStop);
          clearTimeout(killTimer);
        }
      } finally {
        active = undefined;
      }
    },
  });
}
