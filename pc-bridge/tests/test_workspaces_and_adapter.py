"""Workspace git helpers and the OpenCode adapter (Popen is mocked; the real CLI is never executed)."""

from __future__ import annotations

import io
import shutil
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from adapters.base import BRIDGE_EXIT_EVENT, ApprovalUnsupported
from adapters.opencode import OpenCodeAdapter, _tree_kill_argv
from adapters.registry import AgentNotImplemented, UnknownAgent, get_adapter
from workspaces import DIFF_LIMIT, clip_diff, workspace_diff, workspace_info


class WorkspaceGitTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="pcbridge-git-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def _git(self, *args: str) -> None:
        subprocess.run(
            ["git", "-c", "user.name=bridge-test", "-c", "user.email=bridge-test@example.invalid", *args],
            cwd=self.tmp,
            shell=False,
            capture_output=True,
            check=True,
        )

    def test_non_git_directory_reports_nulls(self) -> None:
        info = workspace_info(str(self.tmp))
        self.assertIsNone(info["branch"])
        self.assertIsNone(info["dirty_count"])
        self.assertEqual(workspace_diff(str(self.tmp)), {"diff_stat": None, "truncated": False})

    def test_branch_dirty_count_and_diff_stat(self) -> None:
        self._git("init", "-q")
        (self.tmp / "tracked.txt").write_text("one\n", encoding="utf-8")
        self._git("add", "tracked.txt")
        self._git("commit", "-q", "-m", "init")
        info = workspace_info(str(self.tmp))
        self.assertIsNotNone(info["branch"])
        self.assertEqual(info["dirty_count"], 0)
        (self.tmp / "tracked.txt").write_text("one\ntwo\n", encoding="utf-8")
        (self.tmp / "new.txt").write_text("x\n", encoding="utf-8")
        info = workspace_info(str(self.tmp))
        self.assertEqual(info["dirty_count"], 2)
        diff = workspace_diff(str(self.tmp))
        self.assertIn("tracked.txt", diff["diff_stat"])
        self.assertFalse(diff["truncated"])

    def test_diff_is_clipped_to_8000_characters(self) -> None:
        text, truncated = clip_diff("a" * (DIFF_LIMIT + 10))
        self.assertEqual(len(text), DIFF_LIMIT)
        self.assertTrue(truncated)
        self.assertEqual(clip_diff("short"), ("short", False))


class FakeProc:
    def __init__(self, stdout: bytes, return_code: int = 0) -> None:
        self.stdout = io.BytesIO(stdout)
        self.pid = 4321
        self._rc = return_code

    def wait(self) -> int:
        return self._rc

    def poll(self):
        return self._rc


class OpenCodeAdapterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="pcbridge-oc-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.cli = str(self.tmp / "opencode-cli.exe")
        self.adapter = OpenCodeAdapter(cli_path=self.cli, timeout=60)

    def test_cli_path_comes_from_env_then_default(self) -> None:
        with mock.patch.dict("os.environ", {"OPENCODE_CLI": str(self.tmp / "env-cli")}):
            self.assertEqual(OpenCodeAdapter().cli_path, str(self.tmp / "env-cli"))
        self.assertIn("opencode-cli.exe", OpenCodeAdapter().cli_path)

    def test_is_available_reflects_file_presence(self) -> None:
        self.assertFalse(self.adapter.is_available())
        Path(self.cli).write_bytes(b"")
        self.assertTrue(self.adapter.is_available())

    def test_argv_has_no_auto_flag_and_prompt_is_one_argument(self) -> None:
        proc = FakeProc(b"", 0)
        done = threading.Event()
        events: list[dict] = []

        def on_event(event: dict) -> None:
            events.append(event)
            if event.get("type") == BRIDGE_EXIT_EVENT:
                done.set()

        with mock.patch("adapters.opencode.subprocess.Popen", return_value=proc) as popen:
            self.adapter.start_or_continue_run("abcdef1234567890", str(self.tmp), "hello; rm -rf", "ses_1", on_event)
        self.assertTrue(done.wait(5))
        argv = popen.call_args.args[0]
        self.assertEqual(
            argv,
            [self.cli, "run", "--format", "json", "--title", "jarvis-bridge-abcdef123456",
             "--session", "ses_1", "--", "hello; rm -rf"],
        )
        self.assertNotIn("--auto", argv)
        kwargs = popen.call_args.kwargs
        self.assertFalse(kwargs["shell"])
        self.assertEqual(kwargs["cwd"], str(self.tmp))

    def test_unknown_lines_are_preserved_and_bad_lines_become_raw(self) -> None:
        stdout = b'{"type":"step_start","sessionID":"s1"}\nnot json at all\n[1,2]\n\n{"type":"novel","x":1}\n'
        done = threading.Event()
        events: list[dict] = []

        def on_event(event: dict) -> None:
            events.append(event)
            if event.get("type") == BRIDGE_EXIT_EVENT:
                done.set()

        with mock.patch("adapters.opencode.subprocess.Popen", return_value=FakeProc(stdout, 3)):
            self.adapter.start_or_continue_run("runid00000001", str(self.tmp), "p", None, on_event)
        self.assertTrue(done.wait(5))
        self.assertEqual(events[0], {"type": "step_start", "sessionID": "s1"})
        self.assertEqual(events[1], {"type": "raw", "text": "not json at all"})
        self.assertEqual(events[2], {"type": "raw", "text": "[1,2]"})
        self.assertEqual(events[3], {"type": "novel", "x": 1})
        self.assertEqual(events[-1]["type"], BRIDGE_EXIT_EVENT)
        self.assertEqual(events[-1]["exit_code"], 3)

    def test_session_id_with_option_syntax_is_rejected_before_spawn(self) -> None:
        with mock.patch("adapters.opencode.subprocess.Popen") as popen:
            with self.assertRaises(ValueError):
                self.adapter.start_or_continue_run("r", str(self.tmp), "p", "--auto", lambda e: None)
            popen.assert_not_called()

    def test_approval_is_unsupported(self) -> None:
        with self.assertRaises(ApprovalUnsupported):
            self.adapter.submit_approval(None, "a", "approve")

    def test_tree_kill_uses_taskkill_argument_list(self) -> None:
        self.assertEqual(_tree_kill_argv(4321), ["taskkill", "/T", "/F", "/PID", "4321"])

    def test_cancel_of_exited_process_does_not_kill(self) -> None:
        handle = mock.Mock()
        handle.proc = FakeProc(b"", 0)
        with mock.patch("adapters.opencode._kill_tree") as kill:
            self.adapter.cancel_run(handle)
            kill.assert_not_called()


class RegistryTests(unittest.TestCase):
    def test_registry_resolves_opencode_and_flags_unimplemented(self) -> None:
        self.assertIsInstance(get_adapter("opencode"), OpenCodeAdapter)
        with self.assertRaises(AgentNotImplemented):
            get_adapter("codex")
        with self.assertRaises(AgentNotImplemented):
            get_adapter("workbuddy")
        with self.assertRaises(UnknownAgent):
            get_adapter("mystery")
