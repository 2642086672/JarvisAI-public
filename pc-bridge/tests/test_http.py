"""HTTP contract tests against an in-process server with a fake adapter."""

from __future__ import annotations

import json

from tests.support import BridgeTestCase


class AuthTests(BridgeTestCase):
    def test_missing_token_is_401(self) -> None:
        status, body = self.request("GET", "/api/v1/bridge/workspaces")
        self.assertEqual(status, 401)
        self.assertEqual(body["error"]["code"], "unauthorized")

    def test_wrong_token_is_401(self) -> None:
        status, _ = self.request("GET", "/api/v1/bridge/workspaces", token="not-the-token")
        self.assertEqual(status, 401)

    def test_wrong_scheme_is_401(self) -> None:
        status, _ = self.request("GET", "/api/v1/bridge/runs", auth_header=f"Basic {self.token}")
        self.assertEqual(status, 401)

    def test_unauthenticated_post_is_401_and_creates_nothing(self) -> None:
        status, _ = self.request("POST", "/api/v1/bridge/runs", body={"workspace_id": "proj", "prompt": "x"})
        self.assertEqual(status, 401)
        self.assertEqual(self.app.runs.list_recent(), [])

    def test_correct_token_is_accepted(self) -> None:
        status, body = self.auth("GET", "/api/v1/bridge/workspaces")
        self.assertEqual(status, 200)
        self.assertIn("workspaces", body)


class HealthTests(BridgeTestCase):
    def test_health_needs_no_auth_and_returns_only_status_and_version(self) -> None:
        status, body = self.request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(set(body), {"status", "version"})
        self.assertEqual(body["status"], "ok")
        self.assertNotIn(self.token, json.dumps(body))


class WorkspacePathTests(BridgeTestCase):
    def test_dotdot_registration_is_403_on_run_and_diff(self) -> None:
        status, body = self.start_run(workspace="dotdot")
        self.assertEqual(status, 403)
        self.assertEqual(body["error"]["code"], "path_forbidden")
        status, _ = self.auth("GET", "/api/v1/bridge/workspaces/dotdot/diff")
        self.assertEqual(status, 403)

    def test_symlink_escape_is_403(self) -> None:
        status, body = self.start_run(workspace="linked")
        self.assertEqual(status, 403)
        self.assertEqual(body["error"]["code"], "path_forbidden")
        status, _ = self.auth("GET", "/api/v1/bridge/workspaces/linked/diff")
        self.assertEqual(status, 403)

    def test_listing_marks_escaping_workspaces_unavailable(self) -> None:
        status, body = self.auth("GET", "/api/v1/bridge/workspaces")
        self.assertEqual(status, 200)
        by_id = {item["id"]: item for item in body["workspaces"]}
        self.assertEqual(by_id["dotdot"]["status"], "unavailable")
        self.assertEqual(by_id["linked"]["status"], "unavailable")
        self.assertEqual(by_id["gone"]["status"], "unavailable")
        self.assertEqual(by_id["proj"]["status"], "ok")

    def test_missing_directory_is_404(self) -> None:
        status, body = self.start_run(workspace="gone")
        self.assertEqual(status, 404)
        self.assertEqual(body["error"]["code"], "workspace_path_missing")

    def test_unregistered_workspace_is_404(self) -> None:
        status, body = self.start_run(workspace="nope")
        self.assertEqual(status, 404)
        self.assertEqual(body["error"]["code"], "workspace_not_found")
        status, _ = self.auth("GET", "/api/v1/bridge/workspaces/nope/diff")
        self.assertEqual(status, 404)

    def test_traversal_in_workspace_id_is_404(self) -> None:
        status, _ = self.auth("GET", "/api/v1/bridge/workspaces/..%2Fproj/diff")
        self.assertEqual(status, 404)
        status, _ = self.start_run(workspace="../proj")
        self.assertEqual(status, 400)


class RunLifecycleTests(BridgeTestCase):
    def test_complete_run_lifecycle_preserves_unknown_events(self) -> None:
        status, body = self.start_run(prompt="do the thing")
        self.assertEqual(status, 202)
        run_id = body["run_id"]
        self.wait_terminal(run_id)
        status, detail = self.auth("GET", f"/api/v1/bridge/runs/{run_id}")
        self.assertEqual(status, 200)
        self.assertEqual(detail["status"], "completed")
        self.assertEqual(detail["exit_code"], 0)
        events = [entry["event"] for entry in detail["log_tail"]]
        self.assertIn({"type": "future_event", "payload": {"k": "v"}}, events)
        self.assertEqual(events[0]["type"], "step_start")
        started = self.adapter.started[0]
        self.assertEqual(started["prompt"], "do the thing")
        self.assertEqual(started["workspace_path"], str(self.project.resolve()))
        status, listing = self.auth("GET", "/api/v1/bridge/runs")
        self.assertEqual(listing["runs"][0]["run_id"], run_id)

    def test_failed_run_is_failed(self) -> None:
        self.adapter.behaviour = "fail"
        _, body = self.start_run()
        self.wait_terminal(body["run_id"])
        _, detail = self.auth("GET", f"/api/v1/bridge/runs/{body['run_id']}")
        self.assertEqual(detail["status"], "failed")
        self.assertEqual(detail["error_code"], "process_failed")

    def test_same_workspace_concurrent_run_is_409(self) -> None:
        self.adapter.behaviour = "block"
        status, first = self.start_run()
        self.assertEqual(status, 202)
        status, body = self.start_run()
        self.assertEqual(status, 409)
        self.assertEqual(body["error"]["code"], "workspace_busy")
        self.auth("POST", f"/api/v1/bridge/runs/{first['run_id']}/cancel")
        self.wait_terminal(first["run_id"])
        status, _ = self.start_run()
        self.assertEqual(status, 202)

    def test_cancel_moves_run_to_cancelled(self) -> None:
        self.adapter.behaviour = "block"
        _, body = self.start_run()
        run_id = body["run_id"]
        status, cancel_body = self.auth("POST", f"/api/v1/bridge/runs/{run_id}/cancel")
        self.assertEqual(status, 202)
        self.assertTrue(cancel_body["cancel_requested"])
        self.wait_terminal(run_id)
        _, detail = self.auth("GET", f"/api/v1/bridge/runs/{run_id}")
        self.assertEqual(detail["status"], "cancelled")
        self.assertEqual(self.adapter.cancelled, [run_id])
        status, body = self.auth("POST", f"/api/v1/bridge/runs/{run_id}/cancel")
        self.assertEqual(status, 409)
        self.assertEqual(body["error"]["code"], "run_not_active")

    def test_unknown_run_is_404(self) -> None:
        status, body = self.auth("GET", "/api/v1/bridge/runs/doesnotexist")
        self.assertEqual(status, 404)
        self.assertEqual(body["error"]["code"], "run_not_found")

    def test_unknown_agent_is_400_and_unimplemented_agent_is_501(self) -> None:
        status, body = self.auth("POST", "/api/v1/bridge/runs",
                                 {"workspace_id": "proj", "prompt": "x", "agent": "nope"})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"]["code"], "unknown_agent")
        status, body = self.auth("POST", "/api/v1/bridge/runs",
                                 {"workspace_id": "proj", "prompt": "x", "agent": "codex"})
        self.assertEqual(status, 501)
        self.assertEqual(body["error"]["code"], "not_implemented_yet")

    def test_invalid_bodies_are_400(self) -> None:
        cases = [
            b"not json",
            b"[1, 2]",
            json.dumps({"workspace_id": "proj", "prompt": "   "}).encode(),
            json.dumps({"workspace_id": "proj", "prompt": "x", "session_id": "a b"}).encode(),
            json.dumps({"workspace_id": "proj", "prompt": "x", "session_id": "--auto"}).encode(),
        ]
        for raw in cases:
            status, _ = self.request("POST", "/api/v1/bridge/runs", raw=raw, token=self.token)
            self.assertEqual(status, 400, raw)


class ApprovalTests(BridgeTestCase):
    def test_approve_returns_501_approval_channel_unsupported(self) -> None:
        self.adapter.behaviour = "block"
        _, body = self.start_run()
        run_id = body["run_id"]
        status, body = self.auth("POST", f"/api/v1/bridge/runs/{run_id}/approve",
                                 {"approval_id": "ap-1", "decision": "approve"})
        self.assertEqual(status, 501)
        self.assertEqual(body["error"]["code"], "approval_channel_unsupported")
        self.auth("POST", f"/api/v1/bridge/runs/{run_id}/cancel")
        self.wait_terminal(run_id)

    def test_approve_validates_body_and_run_state(self) -> None:
        self.adapter.behaviour = "block"
        _, body = self.start_run()
        run_id = body["run_id"]
        status, _ = self.auth("POST", f"/api/v1/bridge/runs/{run_id}/approve", {"approval_id": "x", "decision": "maybe"})
        self.assertEqual(status, 400)
        self.auth("POST", f"/api/v1/bridge/runs/{run_id}/cancel")
        self.wait_terminal(run_id)
        status, body = self.auth("POST", f"/api/v1/bridge/runs/{run_id}/approve",
                                 {"approval_id": "ap-1", "decision": "reject"})
        self.assertEqual(status, 409)
        self.assertEqual(body["error"]["code"], "run_not_active")


class AuditTests(BridgeTestCase):
    def test_audit_never_contains_token_and_has_only_fixed_fields(self) -> None:
        self.adapter.behaviour = "block"
        _, body = self.start_run()
        run_id = body["run_id"]
        self.auth("POST", f"/api/v1/bridge/runs/{run_id}/approve", {"approval_id": "a", "decision": "approve"})
        self.auth("POST", f"/api/v1/bridge/runs/{run_id}/cancel")
        self.wait_terminal(run_id)
        self.start_run(workspace="dotdot")
        content = self.audit.path.read_text(encoding="utf-8")
        self.assertTrue(content.strip(), "audit log should contain entries")
        self.assertNotIn(self.token, content)
        allowed = {"ts", "action", "workspace_id", "run_id", "status"}
        for line in content.splitlines():
            self.assertEqual(set(json.loads(line)), allowed)
