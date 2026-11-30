export async function handleSafeBrowserRoute(route, assertReadOnlyPublicRequest) {
  try {
    const request = route.request();
    await assertReadOnlyPublicRequest(request);
    // Never let Playwright follow a Location header before the destination is
    // independently validated. A 3xx response is rejected at this boundary.
    const response = await route.fetch({ maxRedirects: 0 });
    const status = response.status();
    if (status >= 300 && status < 400 && status !== 304) {
      await route.abort("blockedbyclient");
      return `HTTP redirect blocked (status ${status})`;
    }
    await route.fulfill({ response });
    return null;
  } catch (error) {
    await route.abort("blockedbyclient");
    return error instanceof Error ? error.message : String(error);
  }
}
