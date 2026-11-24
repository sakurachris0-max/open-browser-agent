export function sanitizeCanonicalUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  if (raw.length > 2000) return null;
  try {
    const parsed = new URL(raw);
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
    ? source.headings.flatMap((heading) => {
      if (!heading || typeof heading !== "object" || ![1, 2, 3].includes(heading.level)) return [];
      const text = boundedString(heading.text, 300);
      return text ? [{ level: heading.level, text }] : [];
    }).slice(0, 20)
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

export function sanitizeExtractedLinks(value, limit = 20) {
  if (!Array.isArray(value)) return [];
  const safeLimit = Number.isInteger(limit) ? Math.min(50, Math.max(1, limit)) : 20;
  return value.flatMap((link) => {
    if (!link || typeof link !== "object") return [];
    const href = sanitizeCanonicalUrl(link.href);
    if (!href) return [];
    return [{ text: boundedString(link.text, 300) ?? "", href }];
  }).slice(0, safeLimit);
}
