# Security hardening status

This document records the security controls added by the security hardening pull request.

## Browser destination controls

- The local MCP browser validates the initial URL and every intercepted HTTP request, including popups and subresources. HTTP redirects are blocked rather than followed.
- Localhost, local hostnames, private IPv4/IPv6 ranges, link-local ranges, and special-use addresses are rejected.
- The cloud browser validates the initial URL and every intercepted request.
- The cloud GitHub Actions runner installs IPv4 and IPv6 egress-deny rules for loopback, private, shared, link-local, documentation, multicast, and other special-use destination ranges. DNS traffic to the runner's configured resolver is explicitly allowed so public hostname resolution continues to work.
- The browser workflow fails closed if the firewall commands or rules cannot be installed.

### Local browser interception boundaries

- Chromium Service Workers are disabled in the persistent context because Playwright request routing does not intercept requests handled by Service Workers.
- WebSocket connections are blocked by default until a separate public-destination validation policy is implemented.
- HTTP requests are fetched with automatic redirects disabled. Any 3xx response other than 304 is aborted, preventing Chromium from following an unchecked redirect target.
- This is intentionally fail-closed but reduces compatibility: websites that require HTTP redirects may not load. Redirect support should only be restored with a design that validates every hop before the next connection.

## DNS rebinding limitation

Application-level DNS validation is a preflight control. Chromium performs its own DNS resolution after interception, so validation and connection are not cryptographically bound to the same resolved address. The cloud runner's egress firewall is the network-layer mitigation for this time-of-check/time-of-use gap.

The local MCP deployment does not install a host firewall automatically. On machines where untrusted tasks or untrusted web content are in scope, the operator must additionally enforce outbound network policy at the host/container boundary. Do not describe application-level DNS validation alone as complete DNS-rebinding protection.

## OAuth redirect

The Worker accepts only the exact dashboard URL:
`https://sakurachris0-max.github.io/open-browser-agent/`

Any other origin, path, credentials, query string, or fragment configured through `FRONTEND_URL` is rejected. The short-lived session is then placed in the URL fragment, which is not sent in the HTTP request to the server.

## GitHub Actions and dependencies

- Third-party Actions used by the CI, browser, and Worker deployment workflows are pinned to full commit SHAs.
- Dependabot checks root npm dependencies, Worker npm dependencies, and GitHub Actions weekly.
- CI runs `npm audit --audit-level=high` after dependency installation.

## Operational boundaries

- This hardening does not make a persistent authenticated browser profile safe for arbitrary untrusted tasks.
- `OBA_ALLOW_INTERACTIONS=true` remains a broad opt-in switch, not per-action human approval.
- Sensitive operations must remain disabled unless an explicit approval mechanism is implemented.
- Review CI results and inspect this PR before merging. A successful static test suite is not a substitute for penetration testing or review of production secrets and account settings.
