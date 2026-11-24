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

function boundedString(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) || null : null;
}

export function sanitizeMetadataResult(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const headings = Array.isArray(source.headings)
    ? source.headings.slice(0, 20).flatMap((heading) => {
      if (!heading || typeof heading !== "object" || ![1, 2, 3].includes(heading.level)) return [];
      const text = boundedString(heading.text, 300);
      return text ? [{ level: heading.level, text }] : [];
    })
    : [];

  return {
    title: boundedString(source.title, 500) ?? "",
    description: boundedString(source.description, 1000),
    openGraphTitle: boundedString(source.openGraphTitle, 1000),
    openGraphDescription: boundedString(source.openGraphDescription, 1000),
    canonical: sanitizeCanonicalUrl(source.canonical),
    headings
  };
}
