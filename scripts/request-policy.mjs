export async function assertReadOnlyPublicRequest(request, validatePublicUrl) {
  const method = request.method();
  if (method !== "GET" && method !== "HEAD") {
    throw new Error("Only read-only GET/HEAD browser requests are allowed.");
  }
  await validatePublicUrl(request.url());
}
