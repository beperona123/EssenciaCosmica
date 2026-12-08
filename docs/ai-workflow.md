# How This Project Is Built with AI Assistance

**Essência Cósmica** is a real, live e-commerce store built and operated by a solo engineer working alongside AI coding assistants. Rather than hiding AI usage — or accepting unreviewed generated code — this project treats AI as a disciplined engineering force multiplier governed by specifications, automated tests, and human review.

## The Workflow

Every non-trivial change follows a four-stage loop:

1. **Specification first (Propose):** Before editing code, the change is framed with its motivation, scope, explicit non-goals, and concrete acceptance scenarios. The human owner reviews and approves the plan before implementation starts.
2. **Test-driven implementation (Apply):** Behavior changes start with failing unit, integration, or E2E tests. Business logic lives in `src/services/`, inputs are validated with Zod, and concurrency hazards (double submits, duplicate webhooks, stale responses, multi-tab state) are checked explicitly.
3. **Automated local merge gate:** Before any PR opens, the branch runs static analysis (`npm run lint`, `npm run typecheck`), migration checks on a throwaway empty database, unit tests, PostgreSQL/Redis integration tests, Playwright E2E tests, and a mobile Lighthouse performance budget on the storefront home page.
4. **Human review & merge:** Every pull request is reviewed and merged manually by the repository owner. Automated agents are never authorized to push directly to `main` or merge pull requests.

## Division of Responsibilities

| Responsibility | Human Owner | AI Assistant |
|---|---|---|
| Product direction, business rules, legal/fiscal compliance | Decides | Proposes options & trade-offs |
| Architecture boundaries & security posture | Approves & enforces | Implements within rules |
| Code, migrations, and automated tests | Reviews every PR | Drafts & iterates via TDD |
| Real-provider & production operations | Owns credentials & cutover | Automates checks & runbooks |
| Merging to `main` and deploying | Always human | Never authorized |

## Concrete Architectural Decisions Validated by This Process

1. **Server-side pricing & atomic stock reservations:** Cart items reserve stock in Redis with a bounded TTL, and order totals (products, coupons, freight) are always recomputed on the server during checkout — verified by both PostgreSQL/Redis integration tests and Playwright checkout specs.
2. **Defense-in-depth CSRF & baseline security headers:** Mutating API routes wrapped in `apiHandler` enforce `Origin` and `Sec-Fetch-Site` checks (while cleanly exempting secret-authenticated payment/shipping webhooks and crons), paired with baseline security headers verified by unit and E2E tests.
3. **Zero-overhead storefront transitions & mobile LCP budget:** Replacing a heavy full-screen transition overlay with native React/Next.js view transitions, route skeletons, and a two-layer cookie banner kept mobile Lighthouse performance at 99–100 on the home page, enforced automatically by the merge gate.

## Why Tests Matter More with AI

Generated code can look plausible while hiding subtle edge cases. Treating tests as the primary contract — unit tests for pure logic and error paths, real Postgres/Redis integration tests for concurrency and idempotency, and Playwright E2E tests for full user journeys — ensures that every assistant-written change proves its behavior before it ever reaches human review.

See [CONTRIBUTING.md](../CONTRIBUTING.md) for the full set of engineering and testing conventions.
