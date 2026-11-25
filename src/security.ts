export function validateTargetUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new Error("Invalid URL. Provide a complete http:// or https:// address."); }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http:// and https:// targets are allowed.");
  }
  if (url.username || url.password) throw new Error("URLs containing embedded credentials are not allowed.");
  return url;
}

/**
 * Local browser clicks and form filling are disabled unless explicitly opted in.
 * This is an opt-in switch, not a per-action human approval mechanism.
 */
export function assertInteractionEnabled(
  allowInteractions: boolean = process.env.OBA_ALLOW_INTERACTIONS === "true"
): void {
  if (!allowInteractions) {
    throw new Error("Browser interactions are disabled. Set OBA_ALLOW_INTERACTIONS=true only for a trusted, explicitly authorized task.");
  }
}
