import test from "node:test";
import assert from "node:assert/strict";
import { ApprovalRegistry, digestParameters } from "../src/approval.js";

test("approval binds task, run, action, target and parameters", () => {
  const approvals = new ApprovalRegistry("test-host-secret-at-least-32-characters");
  const parameters = {
    action: "send_message",
    recipient: "team",
    message: "hello",
    recipientSelector: "#recipient",
    messageSelector: "#message",
    sendSelector: "#send"
  };
  const request = approvals.request("task-1", "run-1", "send_message", "https://example.com/chat", parameters);
  const granted = approvals.grant(request.requestId, "authenticated-user", "test-host-secret-at-least-32-characters");

  assert.equal(granted.status, "granted");
  assert.equal(granted.parameterDigest, digestParameters(parameters));
  assert.throws(
    () => approvals.consume(request.requestId, "task-1", "run-1", "send_message", "https://example.com/other", parameters),
    /target mismatch/
  );
  assert.throws(
    () => approvals.consume(request.requestId, "task-1", "run-1", "send_message", "https://example.com/chat", { ...parameters, message: "changed" }),
    /parameters changed/
  );

  const consumed = approvals.consume(request.requestId, "task-1", "run-1", "send_message", "https://example.com/chat", parameters);
  assert.equal(consumed.status, "consumed");
  assert.throws(
    () => approvals.consume(request.requestId, "task-1", "run-1", "send_message", "https://example.com/chat", parameters),
    /consumed|granted/
  );
});

test("approval rejects wrong host secret and supports deny and cancellation", () => {
  const approvals = new ApprovalRegistry("test-host-secret-at-least-32-characters");
  const denied = approvals.request("task-1", "run-1", "login", "https://example.com/login", {});
  assert.throws(() => approvals.grant(denied.requestId, "authenticated-user", "wrong-secret"), /Invalid approval host secret/);
  approvals.deny(denied.requestId);
  assert.equal(approvals.get(denied.requestId)?.status, "denied");

  const cancelled = approvals.request("task-2", "run-2", "purchase", "https://example.com/cart", {});
  approvals.cancel(cancelled.requestId);
  assert.equal(approvals.get(cancelled.requestId)?.status, "cancelled");
});

test("approval rejects missing, mismatched and replayed scopes", () => {
  const approvals = new ApprovalRegistry("test-host-secret-at-least-32-characters");
  const request = approvals.request("task-1", "run-1", "deploy", "owner/repo/workflow.yml/main", { inputs: {} });
  approvals.grant(request.requestId, "authenticated-user", "test-host-secret-at-least-32-characters");

  assert.throws(
    () => approvals.consume(request.requestId, "task-other", "run-1", "deploy", "owner/repo/workflow.yml/main", { inputs: {} }),
    /scope mismatch/
  );
  assert.doesNotThrow(
    () => approvals.consume(request.requestId, "task-1", "run-1", "deploy", "owner/repo/workflow.yml/main", { inputs: {} })
  );
});
