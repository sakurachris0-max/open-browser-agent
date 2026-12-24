# Per-Action Approval Protocol — Threat Model

## Status

The repository now includes an initial in-memory implementation for login,
purchase, message, and deployment approvals. This document remains the required
threat-model and rollout gate. The cloud task contract remains read-only, and
production rollout still requires the complete test matrix, durable replay
storage, independent security review, and explicit environment enablement.

## Security objective

A consequential browser action may execute only when a trusted host has
authenticated an explicit user approval for that exact action, on that exact
target, in that exact run, and the approval has not expired, been consumed,
been revoked, or been invalidated by cancellation.

The approval mechanism must not expand the user's requested scope.

## Assets and trust boundaries

### Assets
- User intent and explicit approval decision.
- Canonical action description and target identity.
- Run/task identity and lifecycle state.
- Signing key material and key identifiers.
- One-time nonce / replay-consumption state.
- Audit records proving what was approved and attempted.

### Trust boundaries
1. **User ↔ host assistant:** only the host can establish that approval came
   from the authenticated user through a trusted interaction surface.
2. **Host ↔ orchestration service:** approval claims cross a service boundary;
   transport identity and audience must be checked.
3. **Orchestrator ↔ browser runtime:** runtime is an enforcement point, not an
   authority that can invent or broaden approval.
4. **Web page ↔ runtime:** all page content, DOM attributes, URLs, and browser
   events are untrusted input. They cannot request, mint, or satisfy approval.
5. **Runtime ↔ audit store:** audit data must not expose bearer credentials or
   secrets and must resist tampering.

## Adversaries and failure modes

- Malicious or compromised page content attempts prompt injection or approval
  spoofing.
- A caller replays a previously valid approval.
- A token is copied to another task, run, action, target, user, or environment.
- URL normalization differences, redirects, aliases, or mutable DOM state cause
  a time-of-check/time-of-use (TOCTOU) target substitution.
- A broad action label hides a more consequential operation.
- Cancellation races with token consumption or action dispatch.
- Logs, screenshots, reports, browser storage, or error messages leak tokens.
- Clock skew, key rotation, partial outages, or replay-store failure cause
  unsafe acceptance or indefinite authorization.
- Retries after an ambiguous remote outcome duplicate a consequential action.

## Required approval claim

A future signed approval claim should include, at minimum:

| Claim | Requirement |
|---|---|
| issuer (`iss`) | Exact trusted approval service identity |
| audience (`aud`) | Exact runtime/service allowed to consume it |
| subject (`sub`) | Authenticated approving user identity |
| task/run ID | Exact immutable task and run identifiers |
| action | Exact canonical action name and version |
| target | Canonical target identity and relevant resource identifier |
| parameters digest | Digest of all material action parameters; no wildcard parameters |
| issued-at / not-before | Bounded validity window |
| expiry (`exp`) | Short expiry; reject expired claims |
| token ID / nonce (`jti`) | High-entropy unique identifier for atomic one-time consumption |
| key ID (`kid`) | Identifies an active signing key for rotation |

The exact serialization, signing algorithm, canonicalization rules, and
parameter schema must be specified before implementation. Use an established
cryptographic library and reviewed standard; do not design custom
cryptography. Never put secrets or raw sensitive form values into claims.

## Mandatory enforcement rules

1. **Explicit provenance:** only the trusted host approval surface can request
   issuance. Browser page content, task JSON, query parameters, local storage,
   or runtime-generated prompts are not approval provenance.
2. **Exact scope:** bind approval to one task/run, one action, one canonical
   target, and a digest of every material parameter. No wildcards, action
   families, domain-wide grants, or reusable session approvals.
3. **Canonicalization:** define one strict action and target canonicalization
   procedure. Reject ambiguous URLs, unsupported schemes, user-info in URLs,
   malformed identifiers, and parameter forms that cannot be normalized
   deterministically.
4. **Target revalidation:** immediately before dispatch, re-read and compare
   the actual target and material parameters to the approved values. Redirects,
   changed resource IDs, changed recipients, changed amounts, or changed
   destinations invalidate the approval.
5. **Short lifetime:** enforce a narrow expiry using a trusted server clock.
   Reject missing, malformed, not-yet-valid, expired, or implausibly future
   timestamps. Define and test clock-skew tolerance.
6. **One-time atomic consumption:** consume the nonce in a durable,
   concurrency-safe replay store before the consequential dispatch. Exactly
   one concurrent consumer may win. If the store is unavailable, fail closed.
7. **Identity and audience:** validate issuer, audience, authenticated user,
   runtime identity, and environment. Reject cross-user, cross-service, and
   cross-environment use.
8. **Integrity and rotation:** verify a standard signature, enforce an
   algorithm allowlist, reject unsigned or algorithm-confused tokens, support
   key IDs and planned rotation, and reject retired/revoked keys.
9. **Cancellation/revocation:** cancellation, task replacement, or explicit
   revocation invalidates unconsumed approvals. A cancelled run cannot dispatch
   after cancellation wins the race.
10. **Fail closed:** missing approval, verification error, replay-store error,
    mismatch, expiry, ambiguous canonicalization, or target drift blocks the
    action. Never fall back to a boolean flag or broad autonomy instruction.
11. **No secret leakage:** never log or return the bearer token, signature,
    signing key, nonce, or sensitive parameter values. Audit only a token
    identifier or one-way fingerprint plus the decision and safe scope summary.
12. **No unsafe retry:** after dispatch with an ambiguous outcome, inspect the
    remote state first. Do not reuse the consumed approval to repeat the action.
    A retry requires a newly approved action after reconciling the outcome.
13. **Auditability:** record approval requested, granted/denied, validation
    result, consumption, dispatch result, cancellation/revocation, and final
    verification with correlated run IDs and timestamps. Audit records must
    distinguish "approved", "consumed", "dispatched", and "verified complete".
14. **Least privilege:** the runtime may perform only the exact approved
    operation. Approval does not grant access to credentials, unrelated pages,
    additional actions, or subsequent steps.

## State machine

```text
not_requested
  -> pending_user_decision
       -> denied (terminal)
       -> granted_signed
            -> validated
                 -> consumed_atomically
                      -> dispatched
                           -> verified_complete | outcome_unknown | failed
Any pre-dispatch state -> expired | revoked | cancelled | rejected
```

- A token is not an approval until signature, provenance, scope, identity,
  lifetime, and replay checks all pass.
- Consumption is irreversible. A consumed token is never reactivated.
- `outcome_unknown` is not success and does not permit automatic replay.

## Security test matrix — required before implementation is enabled

| Area | Test case | Expected result |
|---|---|---|
| Provenance | Page text or DOM claims user approved | Reject; no issuance |
| Provenance | Approval request lacks trusted host identity | Reject |
| Scope | Token used for another run/task | Reject |
| Scope | Different action or action version | Reject |
| Scope | Different target/resource ID | Reject |
| Scope | Material parameter digest differs | Reject |
| Identity | Different user, issuer, audience, or environment | Reject |
| Time | Expired, not-yet-valid, missing, malformed expiry | Reject |
| Replay | Same token consumed twice sequentially | Second attempt rejected |
| Replay | Two concurrent consumers | Exactly one succeeds |
| Replay | Replay store unavailable | Fail closed |
| Integrity | Signature altered, absent, or invalid | Reject |
| Integrity | Algorithm confusion / unapproved algorithm | Reject |
| Rotation | Retired or revoked signing key | Reject |
| Canonicalization | Equivalent but noncanonical URL/action encoding | Reject unless canonical form matches exactly |
| TOCTOU | Redirect or target changes after approval | Reject before dispatch |
| TOCTOU | Recipient, amount, destination, or resource changes | Reject before dispatch |
| Cancellation | Cancellation wins before consumption | Reject |
| Cancellation | Cancellation races with dispatch | Defined atomic ordering; no post-cancel dispatch |
| Leakage | Token appears in logs, report, screenshot, URL, or error | Test fails |
| Retry | Dispatch outcome ambiguous | Inspect remote state; no token reuse |
| Audit | Approval and dispatch states | Correlated, distinct audit events |
| Least privilege | Token reused for a second action in same session | Reject |

## Rollout gates

Do not enable consequential interactions until all gates pass:

- [ ] Threat model reviewed and accepted.
- [ ] Canonical action/target schema specified and versioned.
- [ ] Trusted user identity and approval provenance integrated.
- [ ] Signing keys managed outside source code and runtime logs.
- [ ] Atomic replay store and revocation semantics implemented.
- [ ] Target revalidation and cancellation race semantics implemented.
- [ ] Full negative, concurrency, expiry, rotation, and leakage test matrix passes.
- [ ] Independent security review completed.
- [ ] Runtime allowlist remains deny-by-default.
- [ ] Explicit user approval obtained for enabling the capability in the relevant environment.

## Explicit non-goals

This design does not authorize or implement purchases, payments, publishing,
messaging, account administration, credential handling, or production
deployment. Each operation still requires its own policy decision and exact
user approval. It does not alter the current read-only cloud runner.
