// Run with: pi --offline -ne -e .chezmoitemplates/tests/pi-plannotator-review.mjs --help
// Uses the installed Plannotator CLI on private fixtures, without a model or browser.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import install from "../../dot_pi/agent/extensions/plannotator-review.ts";

export default async function () {
  const home = await mkdtemp(join(tmpdir(), "pi-plannotator-review-"));
  const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, PLANNOTATOR_PORT: "0", PLANNOTATOR_UPDATE_CHECK: "0" };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const { promise: timeout, reject } = Promise.withResolvers();
  const timer = setTimeout(() => reject(new Error("Plannotator integration test timed out")), 20_000);
  const controller = new AbortController();
  let review;
  install({ on() {}, registerTool: (definition) => { review = definition; } });

  async function check(name, kind, path, expect, interact) {
    const { promise: shown, resolve: show } = Promise.withResolvers();
    const ctx = {
      cwd: home,
      mode: "tui",
      ui: {
        custom(factory, options) {
          return new Promise((done) => {
            const component = factory({}, { fg: (_color, text) => text }, { matches: (input, key) => input === key }, done);
            show({ component, options });
          });
        },
      },
    };
    const running = review.execute("fixture", { kind, path }, controller.signal, undefined, ctx);
    try {
      if (interact) {
        const { component, options } = await Promise.race([
          shown, timeout, running.then(({ details }) => assert.fail(`Review ended before blocking: ${JSON.stringify(details)}`)),
        ]);
        assert.equal(options.blocked.kind, "permission");
        const url = component.render(120).find((line) => line.startsWith("http://localhost:"));
        assert.ok(url, "the blocking prompt exposes the loopback review URL");
        assert.equal((await review.execute("duplicate", { kind, path }, controller.signal, undefined, ctx)).details.decision, "failed");
        await interact(url, component);
      }
      const { details } = await Promise.race([running, timeout]);
      assert.equal(details.decision, expect);
      console.log(`ok - ${name}`);
      return details;
    } catch (error) {
      controller.abort();
      await running;
      throw error;
    }
  }

  async function submit(url, endpoint, body) {
    const response = await fetch(new URL(endpoint, url), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, 200, await response.text());
  }

  try {
    await writeFile(join(home, "fixture.md"), "# Integration fixture\n\nNo work is authorized by this test.\n");
    await writeFile(join(home, "fixture.patch"), "diff --git a/sample.txt b/sample.txt\n--- a/sample.txt\n+++ b/sample.txt\n@@ -1 +1 @@\n-one\n+two\n");
    await check("document approval returns to the waiting tool", "annotate", "fixture.md", "approved", (url) => submit(url, "/api/approve", {}));
    const feedback = await check("patch feedback does not approve", "patch", "fixture.patch", "annotated", (url) =>
      submit(url, "/api/feedback", { feedback: "Revise this fixture", annotations: [] }));
    assert.match(feedback.feedback ?? feedback.message, /Revise this fixture/);
    await check("cancelling closes the review without approval", "annotate", "fixture.md", "cancelled", (_url, component) => component.handleInput("tui.select.cancel"));
    await check("a missing file never starts a review", "annotate", "missing.md", "failed");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    clearTimeout(timer);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(home, { recursive: true, force: true });
  }
  // Do not run the rest of the Pi CLI or load a model.
  process.exit(process.exitCode ?? 0);
}
