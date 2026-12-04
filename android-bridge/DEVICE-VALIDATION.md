# Android Bridge real-device validation

Date: 2026-12-04

## Device and environment

- Device: Xiaomi 13 Lite
- Android: 15
- Client: Termux
- Bridge endpoint: `http://127.0.0.1:8765`
- Browser package observed: `com.android.chrome`

## Confirmed checks

The following checks were executed on the physical Android device:

1. `GET /ping` returned HTTP 200 and identified `chatgpt-android-bridge`.
2. Authenticated `GET /state` returned HTTP 200 with `accessibilityConnected: true`.
3. Unauthenticated `GET /state` returned HTTP 401, confirming token enforcement.
4. Authenticated `GET /browser` while Termux was foreground returned `browserDetected: false` and `reason: chrome_not_foreground`.
5. Authenticated `GET /browser` while Chrome was foreground returned `browserDetected: true` and `activePackage: com.android.chrome`.
6. After navigating Chrome to `https://example.com`, the endpoint returned `browserDetected: true` and `origin: https://example.com`.

The successful navigation-detection response was:

```json
{
  "ok": true,
  "activePackage": "com.android.chrome",
  "browserDetected": true,
  "origin": "https://example.com"
}
```

## Scope and limitations

This validates the Android Bridge HTTP service, bearer-token authentication, Accessibility connection status, foreground Chrome detection, and origin extraction from Chrome's address bar on this device.

It does **not** validate page DOM access, browser clicks or form filling, the native approval notification lifecycle on a physical device, cloud-session handoff, Chrome Private Network Access, or a complete MCP-to-Android browser-control flow. Those remain separate test milestones.

No bearer token, private page URL, page content, or personal account data is recorded in this document.
