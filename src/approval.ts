import { randomUUID } from "node:crypto";

export type InteractiveAction = "click" | "fill";

type PendingApproval = {
  action: InteractiveAction;
  selector: string;
  value?: string;
  sessionId: string;
  expiresAt: number;
};

const pending = new Map<string, PendingApproval>();
const APPROVAL_TTL_MS = 30_000;
const MAX_PENDING_APPROVALS = 100;

function pruneExpired(now = Date.now()): void {
  for (const [id, approval] of pending) {
    if (approval.expiresAt <= now) pending.delete(id);
  }
}

export function createApprovalRequest(
  action: InteractiveAction,
  selector: string,
  sessionId: string,
  value?: string,
  now = Date.now()
): { approvalRequestId: string; expiresInMs: number } {
  if (!sessionId) throw new Error("An active browser session is required.");
  if (!selector.trim() || selector.length > 1000) throw new Error("A valid selector is required.");
  if (action === "fill" && (typeof value !== "string" || value.length > 20_000)) {
    throw new Error("A fill approval requires a value of at most 20,000 characters.");
  }
  if (action === "click" && value !== undefined) throw new Error("Click approvals cannot include a value.");

  pruneExpired(now);
  if (pending.size >= MAX_PENDING_APPROVALS) {
    throw new Error("Too many pending browser approvals. Retry after existing approvals expire.");
  }

  const approvalRequestId = randomUUID();
  pending.set(approvalRequestId, {
    action,
    selector,
    ...(action === "fill" ? { value } : {}),
    sessionId,
    expiresAt: now + APPROVAL_TTL_MS
  });
  return { approvalRequestId, expiresInMs: APPROVAL_TTL_MS };
}

export function consumeApprovalRequest(
  approvalRequestId: string,
  action: InteractiveAction,
  selector: string,
  sessionId: string,
  value?: string,
  now = Date.now()
): void {
  pruneExpired(now);
  const approval = pending.get(approvalRequestId);
  if (!approval) throw new Error("Approval request is missing, expired, or already used.");
  // Consume before checking the payload: mismatched attempts cannot probe or reuse a permit.
  pending.delete(approvalRequestId);
  if (approval.expiresAt <= now) throw new Error("Approval request has expired.");
  if (
    approval.action !== action ||
    approval.selector !== selector ||
    approval.sessionId !== sessionId ||
    (action === "fill" && approval.value !== value) ||
    (action === "click" && value !== undefined)
  ) {
    throw new Error("Approval request does not match this action, selector, value, or browser session.");
  }
}

export function clearApprovalRequests(sessionId: string): void {
  for (const [id, approval] of pending) {
    if (approval.sessionId === sessionId) pending.delete(id);
  }
}
