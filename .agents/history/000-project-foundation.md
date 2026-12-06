# Feature / milestone: 000 - Project Foundation (Milestone 0)

- Date: 2026-12-07
- Status: User verified
- Related commits: `5ca21fc` (`feat(foundation): initialize backend, web, mobile, SAM health probe, and CI`)

## User story and acceptance criteria
**User story:** As a solo developer / student engineer building Campus Placement Tracker SaaS, I want a verified TypeScript + Lambda + Next.js + Expo + SAM foundation with strict linting, environment validation, shared utilities, smoke tests, and a public `GET /v1/health` probe so that every subsequent feature follows TDD and clean architectural boundaries without rework.

**Acceptance criteria:**
1. All mandated directories from `docs/folder-architecture.md` exist (`frontend-web/`, `frontend-mobile/`, `backend/`, `infra/`, `tests/`, `.github/workflows/`).
2. `backend/` builds TypeScript (`strict: true`, no `any`) into a Node.js 22 Lambda bundle via `esbuild`, passes ESLint, and passes Vitest unit, security, and compiled-bundle smoke tests with measured V8 coverage.
3. `GET /v1/health` is public, lightweight, returns a UTC ISO timestamp and `requestId`, sets security headers, and leaks no sensitive infrastructure details.
4. `infra/sam_template_prod.json` defines `CampusPlacementHttpApi` and `HealthFunction` matching the `esbuild` output path and `index.handler`, and passes `sam validate`.
5. `postman/Campus-Placement-API.postman_collection.json` includes `GET {{baseUrl}}/v1/health` and validates as JSON with zero secrets.
6. `frontend-web/` (Next.js App Router + Tailwind + TanStack Query + Vitest) and `frontend-mobile/` (Expo Router + Jest `jest-expo`) pass typecheck, lint, and smoke tests.

## Approaches considered
| Option | Advantages | Trade-offs |
|---|---|---|
| `backend/scripts/build.mjs` (`esbuild` -> `dist/functions/<name>/index.mjs`) + SAM `CodeUri: "../backend/dist/functions/health"` | Directly verifies `TypeScript -> esbuild -> Node 22` locally via `npm run build`, produces tiny per-function Lambda bundles, and enables local smoke testing of the exact bundle SAM deploys. | Requires running `npm run build` before `sam validate` / `sam deploy` so `dist/` exists. |
| SAM `Metadata.BuildMethod: "esbuild"` pointing to `src/` | Handled inside `sam build`. | Couples bundling verification to SAM CLI build cache; harder to smoke-test the exact bundle directly in Vitest. |
| Separate `roles.ts` in `backend/`, `frontend-web/`, `frontend-mobile/` enforced by cross-cutting contract test | Preserves the exact five mandated root folders without monorepo symlink issues in Expo Metro on Windows. | Requires updating three small enum files when roles change (guarded automatically by `roles-contract.test.ts`). |
| Extra root `packages/shared` workspace | Single file import for roles. | Adds a 6th code folder outside the mandated five root folders and increases Expo/Metro monorepo complexity. |

## Recommendation and rationale
- Chose **`esbuild` ESM (`index.mjs`) per-function bundling** with `Handler: "index.handler"` and `CodeUri: "../backend/dist/functions/health"`. Testing caught that emitting `.js` CommonJS inside `backend/` (whose `package.json` has `"type": "module"`) fails when loaded locally in Node; emitting `.mjs` (`format: "esm"`) behaves identically both locally and inside AWS Lambda `nodejs22.x`.
- Chose **per-app `roles.ts` + `roles-contract.test.ts`** to keep the exact five root folders (`frontend-web/`, `frontend-mobile/`, `backend/`, `infra/`, `tests/`) while guaranteeing `TPO_ADMIN`, `STUDENT`, and `RECRUITER` stay synchronized.

## DynamoDB design (entities, PK/SK, GSIs, access patterns, pagination)
- **Not applicable in Milestone 0.** No DynamoDB table, GSIs, or business entities were created yet. DynamoDB single-table design will be authored before Feature 1/2 per `.agents/instructions.md` and `docs/data-model.md`.

## API contract and authorization
- **Endpoint:** `GET /v1/health`
- **Authorization:** Public (no JWT required); returns no user or infrastructure secrets.
- **200 OK payload:**
  ```json
  {
    "status": "ok",
    "service": "campus-placement-tracker-api",
    "timestamp": "2026-12-07T00:00:00.000Z",
    "requestId": "<api-gateway-or-uuid>"
  }
  ```
- **Standard error shape (shared helper):** `{ code, message, fieldErrors?, requestId }` with security headers (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`).

## Backend implementation
- `backend/package.json`, `backend/tsconfig.json`, `backend/eslint.config.mjs`, `backend/vitest.config.ts`, `backend/scripts/build.mjs`
- `backend/src/types/roles.ts`: Canonical `USER_ROLES` (`TPO_ADMIN`, `STUDENT`, `RECRUITER`) and `isUserRole`.
- `backend/src/shared/config/env.ts`: Zod environment validation reading `AWS_REGION` from runtime environment (defaulting to `ap-south-1`), treating blank placeholders cleanly as `undefined`.
- `backend/src/shared/errors/app-error.ts`: `AppError` and HTTP subclasses (`400`, `401`, `403`, `404`, `409`, `429`).
- `backend/src/shared/logger/logger.ts`: Structured JSON CloudWatch logger with recursive redaction of `password`, `otp`, `token`, `authorization`, `cookie`, `secret`, `apikey`, `signature`, `presigned`, and `credential` keys, plus circular-reference safety.
- `backend/src/shared/response/api-response.ts`: Centralized API Gateway v2 response and error serializer with security headers.
- `backend/src/functions/health/handler.ts`: Thin Lambda handler for `GET /v1/health`.

## Web implementation
- `frontend-web/package.json`, `frontend-web/tsconfig.json`, `frontend-web/next.config.ts`, `frontend-web/postcss.config.mjs`, `frontend-web/vitest.config.mts`, `frontend-web/eslint.config.mjs`
- `frontend-web/src/app/layout.tsx`, `frontend-web/src/app/page.tsx`, `frontend-web/src/styles/globals.css`, `frontend-web/src/providers/query-provider.tsx`
- `frontend-web/src/types/roles.ts`, `frontend-web/src/lib/roles.ts` (`WEB_ROLE_ROUTE_MAP`), `frontend-web/src/lib/env.ts` (`parsePublicWebEnv` and `parseServerWebEnv` with browser guard).

## Mobile implementation
- `frontend-mobile/package.json`, `frontend-mobile/tsconfig.json`, `frontend-mobile/app.config.ts`, `frontend-mobile/eas.json`, `frontend-mobile/jest.config.cjs`, `frontend-mobile/eslint.config.mjs`
- `frontend-mobile/app/_layout.tsx`, `frontend-mobile/app/index.tsx`
- `frontend-mobile/src/types/roles.ts`, `frontend-mobile/src/utils/roles.ts` (`MOBILE_ROLE_ROUTE_MAP`), `frontend-mobile/src/utils/env.ts` (`parseMobileEnv`).

## Tests and actual results (commands, output, coverage)
1. **Backend (`backend/`):**
   - `npm run typecheck` (`tsc --noEmit`): **Passed** (0 errors).
   - `npm run lint` (`eslint src scripts`) and repo-root `eslint --config backend/eslint.config.mjs tests/backend`: **Passed** (0 errors).
   - `npm run build` (`node scripts/build.mjs`): **Passed** (`dist/functions/health/index.mjs`, `554.3kb`, `159ms`).
   - `npm run test:coverage` (`vitest run --coverage`): **Passed** (`8` test files, `20` tests passed, including `health-bundle.smoke.test.ts` invoking the compiled `dist/functions/health/index.mjs` bundle).
   - **Measured backend V8 coverage:** `100%` Stmts | `95.08%` Branch | `100%` Funcs | `100%` Lines.
2. **Web (`frontend-web/`):**
   - `npm run typecheck` (`tsc --noEmit`): **Passed**.
   - `npm run lint` (`eslint .`): **Passed**.
   - `npm run test:coverage` (`vitest run --coverage`): **Passed** (`1` test file, `3` tests passed). Measured smoke coverage: `37.5%` Stmts | `41.66%` Branch | `36.36%` Funcs | `37.5%` Lines (note: `layout.tsx`, `query-provider.tsx`, and `parseServerWebEnv` are untested shell/server stubs at Milestone 0).
   - `npm run build` (`next build --webpack`): **Passed** (`Compiled successfully in 2.4s`, static pages `3/3`).
3. **Mobile (`frontend-mobile/`):**
   - `npm run typecheck` (`tsc --noEmit`): **Passed**.
   - `npm run lint` (`eslint app src tests`): **Passed**.
   - `npm run test:coverage` (`jest --coverage`): **Passed** (`1` suite, `3` tests passed). Measured smoke coverage: `57.14%` Stmts | `57.14%` Branch | `50%` Funcs | `57.14%` Lines (`_layout.tsx` and error branch of `env.ts` untested at Milestone 0).
4. **Infrastructure & Postman:**
   - `sam validate --template infra/sam_template_prod.json --region ap-south-1`: **Passed** (`infra/sam_template_prod.json is a valid SAM Template`).
   - JSON parse check on `infra/sam_template_prod.json`, `postman/Campus-Placement-API.postman_collection.json`, and `postman/Campus-Placement-Environment.example.json`: **Passed**.

## Required external setup
- None for Milestone 0. No AWS resources were created or deployed, and no `.env` secrets were written.

## Manual verification checklist
- [ ] Review `infra/sam_template_prod.json` and confirm `CodeUri`, `Handler`, and `GET /v1/health` match expectations.
- [ ] Open `postman/Campus-Placement-API.postman_collection.json` and confirm the `System -> Health Check` request structure.
- [ ] Run `cd backend && npm run build && npm run test:coverage` locally if you wish to observe the test output directly.
- [ ] Confirm you are ready to commit Milestone 0 (or request edits first).

## Known limitations / next steps
- `frontend-web/package.json` uses `next build --webpack` because Next.js 16.5 Turbopack's PostCSS worker TCP socket fails with `connect EACCES 127.0.0.1` in this Windows environment.
- `frontend-web` and `frontend-mobile` have starter smoke tests only (not full coverage yet).
- Next milestone: **Feature 1 — Cognito Email OTP Registration, Login & BFF Session Handling** (starting with requirements, approach comparison, DynamoDB user/institution design, API contract, and backend TDD).

## Viva questions and answers
1. **Why do we compile backend TypeScript with `esbuild` into `dist/functions/<name>/index.mjs` instead of deploying raw `.ts` files to AWS Lambda?**
   AWS Lambda's Node.js 22 runtime executes JavaScript, not TypeScript. `esbuild` strips types, bundles dependencies like `zod` into a single fast-loading file (`index.mjs`), and marks `@aws-sdk/*` as external because AWS Lambda already includes AWS SDK v3 in the runtime—reducing bundle size and cold-start time.
2. **Why is `AWS_REGION` NOT placed inside `Globals.Function.Environment.Variables` in `infra/sam_template_prod.json`?**
   `AWS_REGION` is a reserved Lambda runtime environment variable automatically injected by AWS Lambda for the region where the function runs (e.g., `ap-south-1`). Attempting to override reserved variables in SAM `Environment.Variables` fails CloudFormation deployment, so `env.ts` reads `process.env.AWS_REGION` with `'ap-south-1'` as a local fallback.
3. **Why does `GET /v1/health` return only `status`, `service`, `timestamp`, and `requestId`?**
   Health endpoints are public and unauthenticated. Returning table names, Cognito pool IDs, S3 buckets, or internal stack traces would give attackers reconnaissance information about your AWS infrastructure.
4. **Why does the logger redact keys like `token`, `otp`, and `authorization` automatically?**
   CloudWatch logs are often inspected by developers or shipped to monitoring tools. Automatic recursive redaction ensures accidental logging of headers, Cognito tokens, OTP codes, or Razorpay signatures never leaks credentials into persistent log storage.
5. **Why does `frontend-web` avoid `output: "export"` and instead keep Next.js SSR enabled?**
   Our security model stores Cognito tokens in `HttpOnly`, `Secure`, `SameSite=Lax` cookies via Next.js Route Handlers (BFF pattern) so client-side JavaScript cannot read tokens from `localStorage`. Route Handlers require a server runtime (SSR) rather than a static HTML export.
