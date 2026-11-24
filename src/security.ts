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
