"""Config, token, path-security and CLI bind-default tests. All files live under a temp directory."""

from __future__ import annotations

import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path

from cli import host_for, parse_args
from config import (
    HOME_ENV,
    ConfigError,
    bridge_home,
    load_or_create_token,
    load_workspaces,
)
from security import PathForbidden, PathMissing, resolve_workspace_dir, token_matches
from tests.support import make_dir_link


class TempDirTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="pcbridge-cfg-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)


class ConfigTests(TempDirTestCase):
    def test_missing_config_gives_empty_workspaces(self) -> None:
        self.assertEqual(load_workspaces(self.tmp), [])

    def test_valid_config_is_loaded_with_defaults(self) -> None:
        project = self.tmp / "p"
        project.mkdir()
        (self.tmp / "config.json").write_text(
            json.dumps({"workspaces": [{"id": "p1", "path": str(project)}]}), encoding="utf-8"
        )
        items = load_workspaces(self.tmp)
        self.assertEqual(items[0]["id"], "p1")
        self.assertEqual(items[0]["name"], "p1")
        self.assertEqual(items[0]["default_agent"], "opencode")

    def test_invalid_entries_are_rejected(self) -> None:
        bad_documents = [
            {"workspaces": [{"id": "../x", "path": str(self.tmp)}]},
            {"workspaces": [{"id": "ok", "path": "relative/dir"}]},
            {"workspaces": [{"id": "a", "path": str(self.tmp)}, {"id": "a", "path": str(self.tmp)}]},
            {"nope": []},
        ]
        for document in bad_documents:
            (self.tmp / "config.json").write_text(json.dumps(document), encoding="utf-8")
            with self.assertRaises(ConfigError):
                load_workspaces(self.tmp)

    def test_bridge_home_honours_env_and_argument(self) -> None:
        saved = os.environ.get(HOME_ENV)
        os.environ[HOME_ENV] = str(self.tmp / "env-home")
        try:
            self.assertEqual(bridge_home(), self.tmp / "env-home")
        finally:
            if saved is None:
                os.environ.pop(HOME_ENV, None)
            else:
                os.environ[HOME_ENV] = saved
        self.assertEqual(bridge_home(str(self.tmp / "arg")), self.tmp / "arg")


class TokenTests(TempDirTestCase):
    def test_token_is_generated_once_and_reused(self) -> None:
        first = load_or_create_token(self.tmp)
        second = load_or_create_token(self.tmp)
        self.assertEqual(first, second)
        self.assertEqual(len(first), 43)  # 32 random bytes, urlsafe base64 without padding
        self.assertEqual((self.tmp / "token").read_text(encoding="utf-8").strip(), first)

    def test_token_comparison(self) -> None:
        self.assertTrue(token_matches("Bearer abc123", "abc123"))
        self.assertFalse(token_matches("Bearer abc124", "abc123"))
        self.assertFalse(token_matches("abc123", "abc123"))
        self.assertFalse(token_matches(None, "abc123"))
        self.assertFalse(token_matches("Bearer ", "abc123"))


class PathSecurityTests(TempDirTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.root = self.tmp / "root"
        self.root.mkdir()
        self.project = self.root / "project"
        self.project.mkdir()
        self.outside = self.tmp / "outside"
        self.outside.mkdir()

    def test_plain_directory_resolves(self) -> None:
        self.assertEqual(resolve_workspace_dir(str(self.project)), os.path.realpath(self.project))

    def test_dotdot_is_forbidden(self) -> None:
        with self.assertRaises(PathForbidden):
            resolve_workspace_dir(str(self.project) + os.sep + ".." + os.sep + "outside")

    def test_symlink_escape_is_forbidden(self) -> None:
        link = self.root / "link"
        make_dir_link(link, self.outside)
        with self.assertRaises(PathForbidden):
            resolve_workspace_dir(str(link))

    def test_symlink_inside_path_is_forbidden(self) -> None:
        link = self.root / "alias"
        make_dir_link(link, self.project)
        with self.assertRaises(PathForbidden):
            resolve_workspace_dir(str(link / "sub"))

    def test_relative_path_is_forbidden(self) -> None:
        with self.assertRaises(PathForbidden):
            resolve_workspace_dir("project")

    def test_missing_directory_is_missing_not_forbidden(self) -> None:
        with self.assertRaises(PathMissing):
            resolve_workspace_dir(str(self.root / "absent"))


class CliTests(unittest.TestCase):
    def test_default_bind_is_loopback(self) -> None:
        args = parse_args([])
        self.assertEqual(host_for(args), "127.0.0.1")
        self.assertEqual(args.port, 8788)

    def test_lan_bind_requires_explicit_flag(self) -> None:
        self.assertEqual(host_for(parse_args(["--allow-lan"])), "0.0.0.0")
