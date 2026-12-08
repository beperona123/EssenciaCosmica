# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **Essência Cósmica**, please report it privately rather than opening a public GitHub issue.

- **Contact:** [contato@lojaessenciacosmica.com.br](mailto:contato@lojaessenciacosmica.com.br)
- **Subject line:** `[SECURITY] Brief description of the issue`

Please include:
- A clear description of the vulnerability and potential impact.
- Step-by-step reproduction instructions or a minimal proof of concept.
- The affected route, component, or configuration.

### What to Expect

- We aim to acknowledge reports within **3 business days**.
- Confirmed issues are prioritized based on severity and patched before public disclosure.
- Please avoid accessing other users' data, disrupting production traffic, or running automated high-volume scanners against the live store.

## Security Controls Overview

At a high level, the application implements defense-in-depth across the edge, application, and data layers:

- **Authentication & sessions:** HS256 JWT access tokens with short TTL and revocation tracking, `bcrypt` password hashing, Google OAuth, and email-OTP MFA + optional CIDR IP allowlisting for admin access.
- **Input & origin protection:** Strict Zod v4 validation on API routes and Server Actions, JSON body size caps, `Origin` / `Sec-Fetch-Site` CSRF origin verification on mutating API routes, and per-route rate limiting backed by Redis.
- **Browser security headers:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, restrictive `Permissions-Policy`, and `X-Powered-By` disabled.
- **Webhook & cron verification:** Cryptographic/token verification and idempotent handling for payment, shipping, and scheduled endpoints.
- **Data protection:** Sensitive fiscal documents encrypted at rest via envelope encryption; personal API responses served with `Cache-Control: private, no-store`; PII scrubbing in error telemetry.
