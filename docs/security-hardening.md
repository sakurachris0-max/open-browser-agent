# Security hardening status

This document records the security controls added by the security hardening pull request.

## Browser destination controls

- The local MCP browser validates the initial URL and every intercepted HTTP request, including popups and subresources. HTTP redirects are blocked rather than followed.
- Localhost, local hostnames, private IPv4/IPv6 ranges, link-local ranges, and special-use addresses are rejected.
- The cloud browser validates the initial URL and every intercepted request.
- The cloud GitHub Actions runner installs IPv4 and IPv6 egress-deny rules for loopback, private, shared, link-local, documentation, multicast, transition, NAT64, and other special-use destination ranges. Additional IPv6 special-use ranges (`2001:10::/28`, `2001:20::/28`, `3fff::/20`, and `64:ff9b:1::/48`) are blocked in both the cloud and local URL validators.
- The cloud runner rejects UDP egress, including QUIC, WebRTC/STUN, and arbitrary UDP. DNS exceptions are limited to exact resolver addresses discovered from `/etc/resolv.conf`, systemd-resolved's upstream resolver file (when present), and `resolvectl dns`; both UDP and TCP port 53 are allowed only to those addresses. This includes the upstream resolver when `/etc/resolv.conf` points to a local systemd-resolved stub. Chromium is also launched with QUIC disabled.
- The cloud URL guard permits only standard HTTP/HTTPS ports (80/443), preventing browser requests to public services on alternate TCP ports.
- Firewall rules are checked after installation. Missing resolver configuration, unavailable firewall commands, or missing expected rules cause the workflow to fail before Chromium starts. Resolver discovery includes the systemd-resolved upstream configuration so allowing a local stub does not leave its upstream DNS traffic blocked.

### Local browser interception boundaries

- Chromium Service Workers are disabled in the persistent context because Playwright request routing does not intercept requests handled by Service Workers.
- WebSocket connections are blocked by default until a separate public-destination validation policy is implemented.
- HTTP requests are fetched with automatic redirects disabled. Any 3xx response other than 304 is aborted, preventing Chromium from following an unchecked redirect target.
- This is intentionally fail-closed but reduces compatibility: websites that require HTTP redirects may not load. Redirect support should only be restored with a design that validates every hop before the next connection.

### Cloud runner egress policy boundaries

- The rules are an explicit destination denylist plus a UDP deny, not a complete default-deny network sandbox. The browser URL guard permits only standard HTTP/HTTPS ports (80/443), but the runner's underlying TCP egress remains open to public IPs on arbitrary ports for processes outside that browser request path.
- The configured DNS resolver is allowed only on TCP/UDP port 53. DNS-over-HTTPS over public TCP/443 is not blocked by this network policy.
- GitHub Actions still needs outbound HTTPS for runner services and artifact upload. The workflow therefore does not switch the runner's entire OUTPUT chain to DROP.
- This policy mitigates accidental SSRF and DNS-rebinding connections to the blocked special-use ranges. It is not a defense against a full Chromium/runner compromise: a compromised process with the runner's available privileges could attempt to alter local firewall rules. Do not treat this hosted workflow as a hostile-code sandbox or expose it as a public browser service.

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

## Persistent browser profile protection

- The local MCP browser profile contains sensitive state such as cookies, local storage, and authenticated sessions. It is not a disposable cache.
- Before Chromium starts, the server creates the profile directory if needed and enforces owner-only POSIX permissions (`0700`). Existing directories with broader permissions are tightened.
- The profile path must be a real directory, not a symlink or regular file, and on POSIX it must be owned by the current process user. The permission change is applied through an opened directory handle with no-follow semantics where supported.
- The absolute profile path is not returned by the `browser_open` or `browser_status` tools.
- `browser_close` intentionally retains the persistent profile so the user can reuse authenticated sessions. It does not wipe cookies or site data.
- Operators remain responsible for disk encryption, OS account security, backups, retention, and deliberate profile deletion when the browser identity is retired. Do not share the profile directory or copy it into logs, artifacts, or source control.
- Set `OBA_PROFILE_DIR` to a dedicated directory on a trusted local filesystem. Do not point it at a shared folder, cloud-synced public directory, or repository checkout.

## Operational boundaries

- This hardening does not make a persistent authenticated browser profile safe for arbitrary untrusted tasks.
- `OBA_ALLOW_INTERACTIONS=true` remains a broad opt-in switch, not per-action human approval.
- Sensitive operations must remain disabled unless an explicit approval mechanism is implemented.
- Review CI results and inspect this PR before merging. A successful static test suite is not a substitute for penetration testing or review of production secrets and account settings.
