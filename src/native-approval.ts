export type NativeApprovalAction = "click" | "fill";
export type NativeTargetDescriptor =
  | { viewId: string }
  | { text: string }
  | { contentDescription: string };

type BridgeResponse = {
  ok?: boolean;
  requestId?: string;
  status?: string;
  browserSessionId?: string | null;
  error?: string;
  browserDetected?: boolean;
  browserSessionId?: string | null;
  activePackage?: string;
  origin?: string | null;
  executed?: boolean;
  action?: string;
  targetKind?: string;
};

async function readJson(response: Response, label: string): Promise<BridgeResponse> {
  let body: unknown;
  try { body = await response.json(); } catch { throw new Error(`${label} returned invalid JSON (HTTP ${response.status}).`); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error(`${label} returned an invalid response.`);
  const data = body as BridgeResponse;
  if (!response.ok) throw new Error(`${label} failed: ${typeof data.error === "string" ? data.error : `HTTP ${response.status}`}`);
  return data;
}

export async function requestNativeApproval(
  action: NativeApprovalAction,
  target: NativeTargetDescriptor,
  value: string | undefined,
  pageUrl: string,
  browserSessionId: string,
  bridgeToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  if (!bridgeToken || bridgeToken.length > 256) throw new Error("A valid OBA_ANDROID_BRIDGE_TOKEN is required for native human approval.");
  const page = new URL(pageUrl);
  if (!["http:", "https:"].includes(page.protocol) || page.username || page.password) {
    throw new Error("The current browser page URL is not eligible for approval.");
  }

  const requestBody = JSON.stringify({
    action, ...target, ...(action === "fill" ? { value } : {}),
    pageUrl: page.origin, browserSessionId
  });
  if (new TextEncoder().encode(requestBody).byteLength > 65_536) {
    throw new Error("Native approval request exceeds the Android Bridge 65,536-byte limit.");
  }

  let created: BridgeResponse;
  try {
    const response = await fetchImpl("http://127.0.0.1:8765/approval-request", {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Authorization": `Bearer ${bridgeToken}`
      },
      body: requestBody,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000)
    });
    created = await readJson(response, "Android Bridge approval request");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Android Bridge approval request")) throw error;
    throw new Error("Android Bridge is unavailable. Start the Bridge app and enable its notification permission before requesting a browser action.");
  }
  if (created.ok !== true || typeof created.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(created.requestId)) {
    throw new Error("Android Bridge did not create a valid native approval request.");
  }

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    let result: BridgeResponse;
    try {
      const response = await fetchImpl(`http://127.0.0.1:8765/approval-request/${created.requestId}`, {
        method: "GET",
        headers: { "Accept": "application/json", "Authorization": `Bearer ${bridgeToken}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(3000)
      });
      result = await readJson(response, "Android Bridge approval status");
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Android Bridge approval status")) throw error;
      throw new Error("Lost contact with Android Bridge while waiting for human approval.");
    }
    if (result.status === "expired") throw new Error("The native browser approval request expired or was already consumed.");
    if (result.browserSessionId !== browserSessionId) throw new Error("Android Bridge approval result belongs to a different browser session.");
    if (result.status === "approved") return;
    if (result.status === "denied") throw new Error("The user denied this browser action in Android Bridge.");
    if (result.status !== "pending") throw new Error("Android Bridge returned an unknown approval state.");
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error("Timed out waiting for the user to review the browser action in Android Bridge.");
}


/**
 * Perform a Chrome action on Android through the native Accessibility Bridge.
 * The current Chrome origin is read from the device, the user approves the
 * exact action in Android, and only then does the Bridge execute the stored
 * immutable request against the same browser session and origin.
 */
export async function executeNativeAction(
  action: NativeApprovalAction,
  target: NativeTargetDescriptor,
  value: string | undefined,
  bridgeToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<BridgeResponse> {
  if (!bridgeToken || bridgeToken.length > 256) {
    throw new Error("A valid OBA_ANDROID_BRIDGE_TOKEN is required for native browser actions.");
  }
  if (action === "fill" && (typeof value !== "string" || value.length > 20_000)) {
    throw new Error("A fill action requires its exact value (maximum 20,000 characters).");
  }
  if (action === "click" && value !== undefined) {
    throw new Error("A click action cannot include a fill value.");
  }

  const headers = {
    "Accept": "application/json",
    "Content-Type": "application/json",
    "Authorization": `Bearer ${bridgeToken}`
  };
  const fetchBridge = async (url: string, init: RequestInit, label: string) => {
    try {
      return await fetchImpl(url, {
        ...init,
        headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(3000)
      });
    } catch {
      throw new Error(`${label}: Android Bridge is unavailable. Keep the Bridge app running on this device.`);
    }
  };

  const browserResponse = await fetchBridge(
    "http://127.0.0.1:8765/browser",
    { method: "GET" },
    "Chrome state check"
  );
  const browser = await readJson(browserResponse, "Chrome state check");
  if (browser.browserDetected !== true || browser.activePackage !== "com.android.chrome") {
    throw new Error("Chrome must be in the foreground on the Android device.");
  }
  if (typeof browser.origin !== "string") {
    throw new Error("Chrome did not expose a verified HTTP(S) origin. No action was sent.");
  }
  const browserSessionId = browser.browserSessionId;
  if (typeof browserSessionId !== "string" || !/^[0-9a-f-]{36}$/i.test(browserSessionId)) {
    throw new Error("Android Bridge did not provide a valid foreground Chrome session id. No action was sent.");
  }
  let page: URL;
  try {
    page = new URL(browser.origin);
  } catch {
    throw new Error("Android Bridge returned an invalid browser origin.");
  }
  if (!["http:", "https:"].includes(page.protocol) || page.username || page.password ||
      page.pathname !== "/" || page.search || page.hash) {
    throw new Error("Android Bridge returned a non-canonical browser origin.");
  }

  const requestBody = JSON.stringify({
    action,
    ...target,
    ...(action === "fill" ? { value } : {}),
    pageUrl: page.origin,
    browserSessionId
  });
  if (new TextEncoder().encode(requestBody).byteLength > 65_536) {
    throw new Error("Native action request exceeds the Android Bridge 65,536-byte limit.");
  }

  const createResponse = await fetchBridge(
    "http://127.0.0.1:8765/approval-request",
    { method: "POST", body: requestBody },
    "Native approval request"
  );
  const created = await readJson(createResponse, "Native approval request");
  if (created.ok !== true || typeof created.requestId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(created.requestId)) {
    throw new Error("Android Bridge did not create a valid native approval request.");
  }

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const statusResponse = await fetchBridge(
      `http://127.0.0.1:8765/approval-request/${created.requestId}`,
      { method: "GET" },
      "Native approval status"
    );
    const status = await readJson(statusResponse, "Native approval status");
    if (status.browserSessionId !== browserSessionId) {
      throw new Error("Android approval belongs to a different browser session.");
    }
    if (status.status === "denied") throw new Error("The user denied this native browser action.");
    if (status.status === "expired") throw new Error("The native browser action approval expired.");
    if (status.status === "approved") {
      const executeResponse = await fetchBridge(
        `http://127.0.0.1:8765/approval-request/${created.requestId}/execute`,
        { method: "POST", body: JSON.stringify({ browserSessionId }) },
        "Native action execution"
      );
      const executed = await readJson(executeResponse, "Native action execution");
      if (executed.ok !== true || executed.executed !== true) {
        throw new Error("Android Bridge did not confirm native action execution.");
      }
      return executed;
    }
    if (status.status !== "pending") throw new Error("Android Bridge returned an unknown approval state.");
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error("Timed out waiting for the user to approve the native browser action.");
}
