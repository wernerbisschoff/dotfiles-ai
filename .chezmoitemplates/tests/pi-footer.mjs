// Run with Pi so widths include its actual ANSI and Unicode handling.
import assert from "node:assert/strict";
import { visibleWidth } from "@earendil-works/pi-tui";
import { renderLine } from "../../dot_pi/agent/extensions/footer.ts";

export default function () {
  try {
    const theme = { fg: (_, value) => `\x1b[34m${value}\x1b[0m` };
    const parts = {
      cwd: "chezmoi-ai", branch: "main", gitIndicators: "", runtime: "",
      model: "gpt-6.3-astra", tokens: "12.3k",
    };
    for (const branch of ["main", "feature/界".repeat(8)]) {
      for (let width = 1; width <= 100; width++) {
        const lines = renderLine(theme, width, { ...parts, branch });
        for (const line of lines) {
          assert.ok(visibleWidth(line) <= width, `${visibleWidth(line)} columns in a ${width}-column pane`);
        }
      }
    }
    const wide = renderLine(theme, 80, parts);
    assert.equal(wide.length, 1);
    assert.match(wide[0], /main.*gpt-6\.3-astra.*12\.3k/);
    console.log("Footer fits widths 1–100 and keeps full details at 80 columns");
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
