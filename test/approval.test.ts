import test from "node:test";
import assert from "node:assert/strict";
import { consumeApprovalRequest, createApprovalRequest, clearApprovalRequests } from "../src/approval.js";

test("approval is bound to the exact action, selector, value and browser session", () => {
  const request = createApprovalRequest("fill", "#email", "session-a", "user@example.com", 1_000);
  assert.throws(
    () => consumeApprovalRequest(request.approvalRequestId, "fill", "#email", "session-a", "attacker@example.com", 1_001),
    /does not match/
  );
  assert.throws(
    () => consumeApprovalRequest(request.approvalRequestId, "fill", "#email", "session-a", "user@example.com", 1_002),
    /missing, expired, or already used/
  );
});

test("approval cannot be reused or transferred to another session", () => {
  const request = createApprovalRequest("click", "#submit", "session-a", undefined, 2_000);
  assert.throws(
    () => consumeApprovalRequest(request.approvalRequestId, "click", "#submit", "session-b", undefined, 2_001),
    /does not match/
  );
  assert.throws(
    () => consumeApprovalRequest(request.approvalRequestId, "click", "#submit", "session-a", undefined, 2_002),
    /missing, expired, or already used/
  );
});

test("approval expires after its short lifetime", () => {
  const request = createApprovalRequest("click", "#submit", "session-a", undefined, 3_000);
  assert.throws(
    () => consumeApprovalRequest(request.approvalRequestId, "click", "#submit", "session-a", undefined, 33_001),
    /missing, expired, or already used/
  );
});

test("session cleanup invalidates all pending approvals for that session", () => {
  const first = createApprovalRequest("click", "#one", "session-a", undefined, 4_000);
  const second = createApprovalRequest("click", "#two", "session-a", undefined, 4_000);
  const other = createApprovalRequest("click", "#other", "session-b", undefined, 4_000);
  clearApprovalRequests("session-a");
  assert.throws(() => consumeApprovalRequest(first.approvalRequestId, "click", "#one", "session-a", undefined, 4_001));
  assert.throws(() => consumeApprovalRequest(second.approvalRequestId, "click", "#two", "session-a", undefined, 4_001));
  assert.doesNotThrow(() => consumeApprovalRequest(other.approvalRequestId, "click", "#other", "session-b", undefined, 4_001));
});
