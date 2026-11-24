export function sanitizeCanonicalUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = new URL(value);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) return null;
    const normalized = parsed.href;
    return normalized.length <= 2000 ? normalized : null;
  } catch {
    return null;
  }
}
