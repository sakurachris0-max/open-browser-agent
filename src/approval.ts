import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { validateTargetUrl } from "./security.js";

export type ApprovalAction = "login" | "purchase" | "send_message" | "deploy";

export interface ApprovalRequest {
  requestId: string;
  taskId: string;
  runId: string;
  action: ApprovalAction;
  target: string;
  parameterDigest: string;
  status: "pending" | "granted" | "denied" | "consumed" | "cancelled" | "expired";
  createdAt: string;
  expiresAt: string;
  approvedBy?: string;
  nonce?: string;
  signature?: string;
}

function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalize(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function digestParameters(parameters: unknown): string {
  return createHash("sha256").update(canonicalize(parameters)).digest("hex");
}

function canonicalTarget(action: ApprovalAction, target: string): string {
  if (action === "deploy") {
    if (!/^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.-]+\/[-A-Za-z0-9_.-]+\/[-A-Za-z0-9_.\/-]+$/.test(target)) {
      throw new Error("Deployment targets must use owner/repo/workflow/ref format.");
    }
    return target;
  }
  const url = validateTargetUrl(target);
  url.hash = "";
  return url.origin + url.pathname.replace(/\/+$/, "");
}

export class ApprovalRegistry {
  private readonly requests = new Map<string, ApprovalRequest>();
  private readonly consumed = new Set<string>();

  constructor(private readonly signingKey = process.env.OBA_APPROVAL_HOST_SECRET ?? "") {
    if (this.signingKey && this.signingKey.length < 32) {
      throw new Error("OBA_APPROVAL_HOST_SECRET must contain at least 32 characters.");
    }
  }

  request(taskId: string, runId: string, action: ApprovalAction, target: string, parameters: unknown): ApprovalRequest {
    if (!this.signingKey) throw new Error("OBA_APPROVAL_HOST_SECRET must be configured for consequential approvals.");
    if (!taskId || !runId) throw new Error("Both taskId and runId are required.");
    const now = Date.now();
    const expiresAt = new Date(now + 5 * 60 * 1000).toISOString();
    const request: ApprovalRequest = {
      requestId: randomUUID(),
      taskId,
      runId,
      action,
      target: canonicalTarget(action, target),
      parameterDigest: digestParameters(parameters),
      status: "pending",
      createdAt: new Date(now).toISOString(),
      expiresAt
    };
    this.requests.set(request.requestId, request);
    return { ...request };
  }

  grant(requestId: string, approvedBy: string, hostSecret: string): ApprovalRequest {
    const expected = Buffer.from(this.signingKey);
    const actual = Buffer.from(hostSecret);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new Error("Invalid approval host secret.");
    }
    const request = this.requests.get(requestId);
    if (!request) throw new Error("Approval request not found.");
    if (request.status !== "pending") throw new Error(`Approval request is ${request.status}.`);
    if (Date.now() >= Date.parse(request.expiresAt)) {
      request.status = "expired";
      throw new Error("Approval request expired.");
    }
    const nonce = randomUUID();
    const payload = `${request.taskId}.${request.runId}.${request.action}.${request.target}.${request.parameterDigest}.${request.expiresAt}.${nonce}.${approvedBy}`;
    request.nonce = nonce;
    request.signature = createHmac("sha256", this.signingKey).update(payload).digest("hex");
    request.approvedBy = approvedBy;
    request.status = "granted";
    return { ...request };
  }

  deny(requestId: string): void {
    const request = this.requests.get(requestId);
    if (!request) throw new Error("Approval request not found.");
    if (request.status === "pending") request.status = "denied";
  }

  cancel(requestId: string): void {
    const request = this.requests.get(requestId);
    if (!request) throw new Error("Approval request not found.");
    if (["pending", "granted"].includes(request.status)) request.status = "cancelled";
  }

  consume(requestId: string, taskId: string, runId: string, action: ApprovalAction, target: string, parameters: unknown): ApprovalRequest {
    const request = this.requests.get(requestId);
    if (!request) throw new Error("Approval request not found.");
    if (request.status !== "granted") throw new Error(`Approval request is ${request.status}.`);
    if (Date.now() >= Date.parse(request.expiresAt)) {
      request.status = "expired";
      throw new Error("Approval expired.");
    }
    if (request.taskId !== taskId || request.runId !== runId || request.action !== action) {
      throw new Error("Approval scope mismatch.");
    }
    if (request.target !== canonicalTarget(action, target)) throw new Error("Approval target mismatch.");
    if (request.parameterDigest !== digestParameters(parameters)) throw new Error("Approval parameters changed.");
    if (!request.nonce || !request.signature || !request.approvedBy) throw new Error("Approval is not fully signed.");
    const payload = `${request.taskId}.${request.runId}.${request.action}.${request.target}.${request.parameterDigest}.${request.expiresAt}.${request.nonce}.${request.approvedBy}`;
    const expected = createHmac("sha256", this.signingKey).update(payload).digest("hex");
    const actual = Buffer.from(request.signature);
    const signature = Buffer.from(expected);
    if (actual.length !== signature.length || !timingSafeEqual(actual, signature)) throw new Error("Approval signature mismatch.");
    if (this.consumed.has(request.nonce)) throw new Error("Approval has already been consumed.");
    this.consumed.add(request.nonce);
    request.status = "consumed";
    return { ...request };
  }

  get(requestId: string): ApprovalRequest | undefined {
    const request = this.requests.get(requestId);
    if (!request) return undefined;
    if ((request.status === "pending" || request.status === "granted") && Date.now() >= Date.parse(request.expiresAt)) {
      request.status = "expired";
    }
    return { ...request };
  }
}
