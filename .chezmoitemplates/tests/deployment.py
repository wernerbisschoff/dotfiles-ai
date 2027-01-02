"""Check deployment scope without changing the user's home directory."""

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class DeploymentTests(unittest.TestCase):
    def test_fleet_refreshes_at_session_creation_only_on_supported_source(self):
        guard = "if (!record.isBackground || !isTopLevelAgent(record)) return;"
        refresh = "if (record.session && record.workflowId === undefined) fleet.update();"
        with tempfile.TemporaryDirectory() as home:
            package = Path(home) / ".pi/agent/npm/node_modules/@tintinweb/pi-subagents"
            target = package / "src/index.ts"
            target.parent.mkdir(parents=True)
            for version, source, expected in [
                ("0.27.0", guard, refresh + "\n    " + guard),
                ("0.27.1", guard, guard),
                ("0.27.0", "changed", "changed"),
            ]:
                (package / "package.json").write_text(json.dumps({"version": version}))
                target.write_text(source)
                for _ in range(2):
                    subprocess.run(["bash", str(ROOT / "run_after_patch-fleet.sh")],
                                   env={**os.environ, "HOME": home}, check=True, capture_output=True)
                    self.assertEqual(target.read_text(), expected)

    def test_pi_seeds_only_the_interactive_agent_list(self):
        config = json.loads((ROOT / "dot_pi/agent/create_subagents.json").read_text())
        self.assertEqual(config, {"widgetMode": "off", "fleetView": True})

    def test_pi_launches_zvec_grep_in_stdio_server_mode(self):
        config = json.loads((ROOT / "dot_pi/agent/mcp.json").read_text())
        server = config["mcpServers"]["zvec_grep"]
        self.assertEqual([server["command"], *server["args"]], ["zg", "--server", "--stdio"])

    def test_apply_forwards_arguments_and_uses_its_own_checkout(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "checkout with spaces"
            script = source / ".chezmoitemplates/scripts/apply.sh"
            script.parent.mkdir(parents=True)
            shutil.copyfile(ROOT / ".chezmoitemplates/scripts/apply.sh", script)
            binary = root / "bin/chezmoi"
            binary.parent.mkdir()
            binary.write_text(
                "#!/usr/bin/env python3\n"
                "import json, sys\n"
                "print(json.dumps(sys.argv[1:]))\n"
            )
            binary.chmod(0o755)
            env = {**os.environ, "PATH": f"{binary.parent}:{os.environ['PATH']}"}
            result = subprocess.run(
                ["bash", str(script), ""], cwd=root, env=env,
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stdout, "")
            targets = [str(root / "home/.pi/agent/AGENTS.md"), str(root / "a b.md")]
            for arguments in ([], targets, ["--exclude=scripts", *targets]):
                with self.subTest(arguments=arguments):
                    result = subprocess.run(
                        ["bash", str(script), *arguments], cwd=root, env=env,
                        capture_output=True, text=True, check=True,
                    )
                    self.assertEqual(json.loads(result.stdout), [
                        "-S", str(source.resolve()), "apply", *arguments,
                    ])

    def test_apply_updates_extensions_before_patching_even_when_offline(self):
        script = ROOT / "run_after_maintain-ai-mise-tools.sh"
        self.assertLess(script.name, "run_after_patch-acp-summary-budget.sh")
        with tempfile.TemporaryDirectory() as directory:
            for name in ("mise", "pi"):
                binary = Path(directory) / name
                binary.write_text(
                    '#!/bin/sh\n[ "$1" = activate ] && exit 0\n'
                    'echo "${0##*/} $*" >> calls\nexit 1\n'
                )
                binary.chmod(0o755)
            result = subprocess.run(
                ["bash", str(script)], cwd=directory, check=True,
                env={"PATH": f"{directory}:/usr/bin:/bin"}, capture_output=True, text=True,
            )
            self.assertEqual((Path(directory) / "calls").read_text().splitlines(), [
                "mise upgrade --bump npm:@earendil-works/pi-coding-agent herdr",
                "pi update --extensions --no-approve",
            ])
            self.assertIn("extension update failed", result.stdout)

    def test_runtime_artifacts_are_not_managed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "source"
            source.mkdir()
            shutil.copyfile(ROOT / ".chezmoiignore", source / ".chezmoiignore")
            paths = [
                "root.pyc", "root.pyo", "__pycache__/module.pyc",
                "dot_config/herdr/plugins/review/__pycache__/module.pyc",
                "dot_config/herdr/plugins/review/module.pyo",
                "dot_agents/skills/example/__pycache__/module.pyc",
                "dot_pi/agent/extensions/__pycache__/module.pyc",
                ".zvec-grep/state", ".codebase-index/state",
                "dot_agents/skills/example/SKILL.md",
            ]
            for name in paths:
                path = source / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("fixture\n")
            result = subprocess.run(
                ["chezmoi", "-S", str(source), "-D", str(root / "home"),
                 "managed", "--include=files"],
                capture_output=True, text=True, check=True,
            )
            self.assertEqual(result.stdout.splitlines(), [".agents/skills/example/SKILL.md"])

    def test_pi_model_defaults_are_host_specific(self):
        for hostname, provider, model, thinking in (
            ("Werners-Work", "openai-codex", "gpt-6.3-astra", "high"),
            ("personal-laptop", "opencode-go", "muse-ember-1.1", "low"),
        ):
            with self.subTest(hostname=hostname):
                result = subprocess.run(
                    ["chezmoi", "-S", str(ROOT), "--override-data",
                     json.dumps({"chezmoi": {"hostname": hostname}}),
                     "execute-template", "--file",
                     str(ROOT / "dot_pi/agent/create_settings.json.tmpl")],
                    capture_output=True, text=True, check=True,
                )
                settings = json.loads(result.stdout)
                self.assertEqual(settings["defaultProvider"], provider)
                self.assertEqual(settings["defaultModel"], model)
                self.assertEqual(settings["defaultThinkingLevel"], thinking)
                self.assertEqual(settings["tuiMode"], "fullscreen")
                self.assertNotIn("npm:pi-lens", settings["packages"])
                # Per-model pins: ember high everywhere. Personal pins sol
                # medium; work pins astra medium + sol high for its cycle
                # pair, plus its terra subagent low.
                if hostname == "Werners-Work":
                    expected_levels = {
                        "openai-codex/gpt-6.3-astra": "medium",
                        "openai-codex/gpt-6.2-sol": "high",
                        "opencode-go/muse-ember-1.1": "high",
                        "openai-codex/gpt-6.1-terra": "low",
                    }
                else:
                    expected_levels = {
                        "openai-codex/gpt-6.2-sol": "medium",
                        "opencode-go/muse-ember-1.1": "high",
                    }
                self.assertEqual(settings.get("modelThinkingLevels"), expected_levels)
                # No enabledModels scope: every available model stays enabled.
                self.assertNotIn("enabledModels", settings)


    def test_pi_model_cycling_avoids_ctrl_p(self):
        # Rex uses ctrl+p for pane mode. Pi's built-in cycling is disabled here;
        # the model-cycle extension owns alt+[ / alt+] instead (see below).
        result = subprocess.run(
            ["chezmoi", "-S", str(ROOT), "execute-template", "--file",
             str(ROOT / "dot_pi/agent/keybindings.json")],
            capture_output=True, text=True, check=True,
        )
        self.assertNotIn("ctrl+p", result.stdout)
        keys = json.loads(result.stdout)
        self.assertEqual(keys["app.model.cycleForward"], [])
        self.assertEqual(keys["app.model.cycleBackward"], [])

    def test_pi_model_cycle_extension_pair_is_host_specific(self):
        pairs = {
            "Werners-Work": ["openai-codex/gpt-6.3-astra", "openai-codex/gpt-6.2-sol"],
            "personal-laptop": ["opencode-go/muse-ember-1.1", "openai-codex/gpt-6.2-sol", "routerplus/deepseek/deepseek-v4.1-flash-1214"],
        }
        for hostname, pair in pairs.items():
            with self.subTest(hostname=hostname):
                result = subprocess.run(
                    ["chezmoi", "-S", str(ROOT), "--override-data",
                     json.dumps({"chezmoi": {"hostname": hostname}}),
                     "execute-template", "--file",
                     str(ROOT / "dot_pi/agent/extensions/model-cycle.ts.tmpl")],
                    capture_output=True, text=True, check=True,
                )
                positions = [result.stdout.index(f'"{model}"') for model in pair]
                self.assertEqual(positions, sorted(positions))
                self.assertIn('registerShortcut("alt+]",', result.stdout)
                self.assertIn('registerShortcut("alt+[",', result.stdout)


    def test_pi_subagent_model_defaults_are_host_specific(self):
        reviewer = "openai-codex/gpt-6.2-sol"
        ember = "opencode-go/muse-ember-1.1"
        for agent, model, thinking in (
            ("general-purpose", ember, "medium"),
            ("Explore", ember, "low"),
            ("Plan", reviewer, "low"),
            ("Judge", reviewer, "low"),
        ):
            for hostname in ("personal-laptop", "Werners-Work"):
                with self.subTest(agent=agent, hostname=hostname):
                    result = subprocess.run(
                        ["chezmoi", "-S", str(ROOT), "--override-data",
                         json.dumps({"chezmoi": {"hostname": hostname}}),
                         "execute-template", "--file",
                         str(ROOT / f"dot_pi/agent/agents/{agent}.md.tmpl")],
                        capture_output=True, text=True, check=True,
                    )
                    lines = result.stdout.splitlines()
                    if hostname == "personal-laptop":
                        self.assertIn(f"model: {model}", lines)
                        self.assertIn(f"thinking: {thinking}", lines)
                    elif agent == "general-purpose":
                        self.assertIn("model: openai-codex/gpt-6.1-terra", lines)
                        self.assertIn("thinking: low", lines)
                    else:
                        self.assertEqual(result.stdout, "")


    def test_piolium_patch_preserves_other_content_and_is_safe_to_reapply(self):
        original = (
            "const resolvedModel = resolveAgentModel("
            "options.agent.model, options.model, options.modelRegistry);"
        )
        patched = "const resolvedModel = options.model;"
        for content, expected, warning in (
            (None, None, False),
            (f"// before\n\t{original}\n// after\n",
             f"// before\n\t{patched}\n// after\n", False),
            (f"\t{patched}\n", f"\t{patched}\n", False),
            ("// upstream changed\n", "// upstream changed\n", True),
        ):
            with self.subTest(content=content), tempfile.TemporaryDirectory() as directory:
                target = Path(directory) / (
                    ".pi/agent/npm/node_modules/@vigolium/piolium/"
                    "extensions/piolium/agent-runner.ts"
                )
                if content is not None:
                    target.parent.mkdir(parents=True)
                    target.write_text(content)
                for _ in range(2):
                    result = subprocess.run(
                        ["bash", str(ROOT / "run_after_patch-piolium-model.sh")],
                        env={**os.environ, "HOME": directory},
                        capture_output=True, text=True, check=True,
                    )
                    self.assertEqual("[WARN]" in result.stderr, warning)
                    if expected is None:
                        self.assertFalse(target.exists())
                    else:
                        self.assertEqual(target.read_text(), expected)

    def test_skill_templates_render_without_runtime_placeholders(self):
        for path in sorted((ROOT / "dot_agents/skills").glob("*/SKILL.md.tmpl")):
            with self.subTest(skill=path.parent.name):
                result = subprocess.run(
                    ["chezmoi", "-S", str(ROOT), "execute-template", "--file", str(path)],
                    capture_output=True, text=True, check=True,
                )
                body = result.stdout
                self.assertTrue(body.startswith("---\n"))
                self.assertIn("\nname: ", body)
                self.assertIn("\ndescription: ", body)
                self.assertNotIn("$ARGUMENTS", body)


if __name__ == "__main__":
    unittest.main()
