import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { assertInteractionEnabled } from "./security.js";
import { executeNativeAction, type NativeTargetDescriptor } from "./native-approval.js";

const server = new McpServer({ name: "open-browser-agent-android", version: "0.1.0" });

server.registerTool("browser_native_action", {
  description: "Click or fill one exact target in foreground Chrome on this Android device. The Android Bridge verifies the foreground Chrome origin and device-issued browser session, requests a one-time native confirmation, then executes only the approved Accessibility target. This Android-only server does not import or launch Playwright.",
  inputSchema: {
    action: z.enum(["click", "fill"]),
    target: z.union([
      z.object({ viewId: z.string().min(1).max(200) }).strict(),
      z.object({ text: z.string().min(1).max(500) }).strict(),
      z.object({ contentDescription: z.string().min(1).max(500) }).strict()
    ]),
    value: z.string().max(20_000).optional()
  }
}, async ({ action, target, value }) => {
  assertInteractionEnabled();
  if (action === "fill" && value === undefined) {
    throw new Error("A native fill action requires the exact value to be confirmed.");
  }
  if (action === "click" && value !== undefined) {
    throw new Error("A native click action cannot include a fill value.");
  }
  const token = process.env.OBA_ANDROID_BRIDGE_TOKEN ?? "";
  if (!token) throw new Error("OBA_ANDROID_BRIDGE_TOKEN is required to connect to the local Android Bridge.");
  const result = await executeNativeAction(
    action,
    target as NativeTargetDescriptor,
    value,
    token
  );
  return { content: [{ type: "text", text: JSON.stringify(result) }] };
});

server.registerTool("browser_native_status", {
  description: "Check whether the local Android Bridge and foreground Chrome are available without reading page content.",
  inputSchema: {}
}, async () => {
  const token = process.env.OBA_ANDROID_BRIDGE_TOKEN ?? "";
  if (!token) throw new Error("OBA_ANDROID_BRIDGE_TOKEN is required to connect to the local Android Bridge.");
  const response = await fetch("http://127.0.0.1:8765/browser", {
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(3000)
  });
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await response.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    body = parsed as Record<string, unknown>;
  } catch {
    throw new Error(`Android Bridge returned invalid status JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : `Android Bridge status failed (HTTP ${response.status}).`);
  }
  return {
    content: [{
      type: "text",
      text: JSON.stringify({
        bridgeReachable: true,
        browserDetected: body.browserDetected === true,
        activePackage: typeof body.activePackage === "string" ? body.activePackage : null,
        originVerified: typeof body.origin === "string",
        browserSessionAvailable: typeof body.browserSessionId === "string"
      })
    }]
  };
});

await server.connect(new StdioServerTransport());
