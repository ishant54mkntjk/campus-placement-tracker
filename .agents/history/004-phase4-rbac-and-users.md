# Feature 004: Phase 4 — Role-Based Access & User Management

## User story and acceptance criteria

- **Story:** As an authenticated `TPO_ADMIN`, `STUDENT`, or `RECRUITER`, I need institution-scoped user management APIs, strict RBAC guards, a secure Web BFF authenticated proxy, and role-specific dashboards on Web and Mobile so that only authorized roles can manage users, edit their own profiles safely, and approve or disable accounts within their institution.
- **Acceptance criteria:**
  1. `GET /v1/users` is restricted to `TPO_ADMIN` and always scoped to the actor's `institutionId`, routing strictly to `GSI2` (`INST#<instId>#USERS`) for list/role/status queries and `GSI1` (`INST#<instId>#USERS#NAME`) for name-prefix `search` with signed HMAC cursors and zero `Scan` or post-read `FilterExpression`.
  2. Invalid filter combinations (`status` without `role`, or `search` combined with `role`/`status`) fail fast with `400 VALIDATION_ERROR`.
  3. `GET /v1/users/{userId}` enforces self-or-same-institution `TPO_ADMIN` access (`403` on cross-institution or unauthorized access).
  4. `PATCH /v1/users/me` validates input with a strict Zod schema (allowing only `fullName`, `branch`, `cgpa`, `graduationYear`, `enrollmentNumber`, `companyName`), rejects privilege-escalation fields (`role`, `accountStatus`, `institutionId`, `userId`, etc.) with `400`, uses optimistic locking (`version`), updates `GSI1SK` when `fullName` changes, and writes an atomic `AUDIT` record.
  5. `PATCH /v1/users/{userId}/status` is `TPO_ADMIN`-only, blocks self-status changes (`409`), enforces `ACCOUNT_TRANSITIONS`, blocks cross-institution updates (`403`), atomically updates DynamoDB (`GSI2SK`, `accountStatus`, `version`) + writes `AUDIT`, and synchronizes Cognito (`AdminDisableUser` + `AdminUserGlobalSignOut` on `DISABLED`; `AdminEnableUser` on `ACTIVE`).
  6. Web `frontend-web` exposes an allowlisted `/api/proxy/[...path]` BFF route reading `HttpOnly` cookies (`cpt_access`, `cpt_refresh`) with `401` refresh retry, plus server-side role guards (`requireServerRole`) on `(dashboard)/admin`, `(dashboard)/student`, and `(dashboard)/recruiter`.
  7. Mobile `frontend-mobile` enforces `RoleGate` across `(tpo)`, `(student)`, and `(recruiter)` route groups with TPO recruiter/user management and self-profile editing.
  8. Backend, Web, Mobile, and `sam validate` checks pass cleanly.

## Approaches considered

1. **Direct client calls with Cognito tokens vs. Allowlisted Next.js BFF Proxy (`/api/proxy/[...path]`):**
   - Exposing tokens to browser JavaScript violates the `HttpOnly` cookie security rule.
   - Using an allowlisted catch-all Next.js App Router proxy (`/api/proxy/[...path]`) keeps JWTs server-side in `HttpOnly` cookies, rejects path traversal (`..`) and non-allowlisted prefixes, and automatically retries once after calling `/v1/auth/refresh` on `401`.
2. **DynamoDB `FilterExpression` on user queries vs. Strict `GSI1`/`GSI2` Index Routing:**
   - Using `FilterExpression` wastes read capacity, shrinks page sizes unpredictably, and risks pagination bugs.
   - Routing directly to `GSI2` (`ROLE#<role>#STATUS#<status>#`) or `GSI1` (`NAME#<normalizedPrefix>`) via `KeyConditionExpression` guarantees predictable single-index key lookups and signed cursor safety (`decodeSignedCursor` binds `index` and `partitionKey`).

## Recommendation and rationale

Adopted the **Allowlisted Next.js BFF Proxy + Strict Index Routing (`GSI1`/`GSI2`) + Server/Client Role Gates** approach. It satisfies single-table no-scan DynamoDB rules, zero-trust RBAC/IDOR prevention, and zero browser token exposure while keeping endpoints simple and testable in isolation.

## DynamoDB design

- **Base record (`USER#<userId>` / `PROFILE`):**
  - Extended profile attributes: `branch`, `cgpa`, `graduationYear`, `enrollmentNumber`, `companyName`, `version`.
- **`GSI1` (name-prefix search):**
  - `GSI1PK = INST#<institutionId>#USERS#NAME`
  - `GSI1SK = NAME#<normalizeSearchText(fullName)>#USER#<userId>` (updated automatically in `PATCH /v1/users/me` when `fullName` changes).
- **`GSI2` (institution directory by role & accountStatus):**
  - `GSI2PK = INST#<institutionId>#USERS`
  - `GSI2SK = ROLE#<role>#STATUS#<accountStatus>#USER#<userId>` (updated atomically in `PATCH /v1/users/{userId}/status`).
- **Audit trail (`AUDIT#YYYY-MM` / `<timestamp>#<requestId>`):**
  - Written in the same `TransactWriteCommand` alongside profile updates and status changes.

## API contract and authorization

| Method | Path | Caller Role | Authorization & Validation |
| --- | --- | --- | --- |
| `GET` | `/v1/users` | `TPO_ADMIN` | Institution-scoped; `role`, optional `status` (requires `role`), OR `search` prefix (mutually exclusive with `role`/`status`); `limit` 1..50; HMAC-signed `cursor`. |
| `GET` | `/v1/users/{userId}` | `TPO_ADMIN` (same institution) or Self | Enforced via `requireSelfOrTpoAdmin`; cross-institution or non-self non-admin returns `403`. |
| `PATCH` | `/v1/users/me` | Authenticated User (`ACTIVE`) | Strict Zod whitelist (`fullName`, `branch`, `cgpa`, `graduationYear`, `enrollmentNumber`, `companyName`); unknown/privilege keys rejected (`400`); atomic `AUDIT` + optimistic `version`. |
| `PATCH` | `/v1/users/{userId}/status` | `TPO_ADMIN` (same institution, non-self) | Allows `ACTIVE` / `DISABLED` target status per `ACCOUNT_TRANSITIONS`; `409` on self-modification; `403` cross-institution; updates Cognito + DynamoDB `AUDIT`. |

## Backend implementation

- `backend/src/validators/users.ts`: Strict Zod schemas (`listUsersQuerySchema`, `updateMyProfileSchema`, `updateUserStatusSchema`).
- `backend/src/repositories/user-repository.ts`: Added `getUserById`, `listUsersByInstitution`, `updateOwnProfileWithAudit`, `updateUserAccountStatusWithAudit`.
- `backend/src/services/users-service.ts`: Added `UsersService` (`listUsers`, `getUserProfile`, `updateMyProfile`, `updateUserStatus`) with Cognito status synchronization (`AdminDisableUserCommand` + `AdminUserGlobalSignOutCommand`, `AdminEnableUserCommand`).
- `backend/src/functions/users/handler.ts`: Lambda HTTP API v2 entrypoint wired to `authenticateRequest` and `/v1/users*` routes.
- `infra/sam_template_prod.json`: Added `CursorHmacSecret` (`NoEcho: true`, `MinLength: 16`) parameter and `UsersFunction` with `DynamoDbDataAccessPolicy`, `TpoCognitoUserStatusSync` (`AdminDisableUser`, `AdminEnableUser`, `AdminUserGlobalSignOut` scoped to `${CampusPlacementUserPool.Arn}`), and the 4 `HttpApi` routes.
- `docs/api-conventions.md` & `postman/Campus-Placement-API.postman_collection.json`: Updated `/v1/users` contract documentation and Postman collection requests.

## Web implementation

- `frontend-web/src/app/api/proxy/[...path]/route.ts`: Allowlisted catch-all BFF proxy forwarding `GET`, `POST`, `PUT`, `PATCH`, `DELETE` using `cpt_access` / `cpt_refresh` `HttpOnly` cookies, with path traversal rejection and single `401` refresh retry.
- `frontend-web/src/lib/bff/session.ts`: Server-side helpers `getServerSessionUser` and `requireServerRole` calling `/v1/auth/me` via BFF cookie and redirecting unauthorized users.
- `frontend-web/src/features/users/api.ts`: Client BFF wrappers for `/api/proxy/v1/users*`.
- `frontend-web/src/features/users/components/ProfileCard.tsx` & `UserManagementPanel.tsx`: Self profile editor and TPO institution user directory/approval/disable UI.
- `frontend-web/src/app/(dashboard)/{admin,student,recruiter}/{layout.tsx,page.tsx}`: Server-protected role dashboard layouts and pages.

## Mobile implementation

- `frontend-mobile/src/services/users-api.ts`: SecureStore-authenticated API client (`fetchMobileUsers`, `updateMobileMyProfile`, `updateMobileUserStatus`).
- `frontend-mobile/src/components/RoleGate.tsx`: Session hydration and role redirect gate for Expo Router layouts.
- `frontend-mobile/src/components/ProfileSection.tsx`: Shared mobile profile display and inline edit form.
- `frontend-mobile/app/(tpo)/{_layout.tsx,index.tsx}`, `frontend-mobile/app/(student)/{_layout.tsx,index.tsx}`, `frontend-mobile/app/(recruiter)/{_layout.tsx,index.tsx}`: Role-gated dashboard layouts and screens.

## Tests and actual results (commands, output, coverage)

1. **Backend (`backend/` + `tests/backend/`):**
   - `npm run format:check`, `npm run typecheck`, `npm run lint`, and repo-root `eslint --config backend/eslint.config.mjs tests/backend`: passed.
   - `npm run build` (`esbuild`): built `dist/functions/auth/index.mjs` (600.3kb), `dist/functions/health/index.mjs` (554.4kb), `dist/functions/users/index.mjs` (597.8kb).
   - `npm run test:coverage` (`vitest`): **18 test files passed, 59/59 tests passed** (includes `tests/backend/unit/users-service.test.ts` and `tests/backend/security/users-rbac-security.test.ts`).
   - Coverage: **88.73% Stmts | 72.53% Branch | 97.70% Funcs | 88.69% Lines**.
2. **Web (`frontend-web/`):**
   - `npm run format:check`, `npm run typecheck`, `npm run lint`: passed.
   - `npm run test:coverage` (`vitest`): **5 test files passed, 11/11 tests passed** (`tests/users-proxy.test.ts`, `tests/users-ui.test.tsx`, `tests/auth-bff.test.ts`, `tests/auth-ui.test.tsx`, `tests/smoke.test.tsx`).
   - Coverage: **49.39% Stmts | 40.35% Branch | 44.94% Funcs | 50% Lines**.
   - `npm run build` (`next build --webpack`): succeeded; built `/`, `/login`, `/register`, `/verify-otp`, `/admin`, `/student`, `/recruiter`, `/api/auth/*`, and `/api/proxy/[...path]`.
3. **Mobile (`frontend-mobile/`):**
   - `npm run format:check`, `npm run typecheck`, `npm run lint`: passed.
   - `npm run test:coverage` (`jest`): **3 test suites passed, 8/8 tests passed** (includes `tests/users-mobile.test.tsx`).
   - Coverage: **55.47% Stmts | 44.02% Branch | 59.70% Funcs | 54.27% Lines**.
4. **Infrastructure (`infra/`):**
   - `sam validate --template infra/sam_template_prod.json --region ap-south-1`: passed (`is a valid SAM Template`).
   - JSON parse check on `infra/sam_template_prod.json` & `postman/Campus-Placement-API.postman_collection.json`: passed.

## Required external setup

- None beyond Phase 1-3 prerequisites; `CursorHmacSecret` parameter in `infra/sam_template_prod.json` must be supplied securely at SAM deploy time (no default secret stored in git).

## Manual verification checklist

- [ ] Inspect `git status --short` and diff for backend, infra, web, mobile, and docs.
- [ ] Confirm `/v1/users` index routing (`GSI1` / `GSI2`), IDOR protection (`403` cross-institution / non-self), and Cognito disable + sign-out sync match expectations.
- [ ] Approve preparing the Phase 4 commit before moving to Phase 5.

## Known limitations / next steps

- Phase 5 (`POST /v1/drives` and placement drive eligibility/listing) is not started yet and awaits user approval after Phase 4 verification and commit.

## Viva questions and answers

1. **Q: Why does `GET /v1/users` reject combining `search` with `role`/`status`, and reject `status` without `role`?**
   - **A:** In our DynamoDB single-table design, name-prefix search uses `GSI1` (`GSI1PK = INST#<id>#USERS#NAME`, `GSI1SK = NAME#<prefix>...`), while role/status filtering uses `GSI2` (`GSI2PK = INST#<id>#USERS`, `GSI2SK = ROLE#<role>#STATUS#<status>#...`). DynamoDB can query only one index per request without scanning or using a `FilterExpression`, so rejecting unsupported combinations up front with `400 VALIDATION_ERROR` guarantees deterministic O(page size) index queries and valid pagination cursors.
2. **Q: How does `GET /v1/users/{userId}` prevent IDOR (Insecure Direct Object Reference) attacks?**
   - **A:** Even though API Gateway verifies the Cognito JWT, `UsersService.getUserProfile` loads the target user from DynamoDB and calls `requireSelfOrTpoAdmin(actor, target.userId, target.institutionId)`. A student or recruiter can only view their own `userId`, and a `TPO_ADMIN` can only view users whose `institutionId` matches the admin's `institutionId`; any mismatch throws `ForbiddenError` (`403`).
3. **Q: Why does `PATCH /v1/users/me` use a strict Zod schema instead of copying validated JSON keys flexibly?**
   - **A:** Using `.strict()` with only non-privileged profile fields (`fullName`, `branch`, `cgpa`, `graduationYear`, `enrollmentNumber`, `companyName`) blocks mass-assignment / privilege-escalation attempts (for example trying to send `role: "TPO_ADMIN"`, `accountStatus: "ACTIVE"`, or changing `institutionId`).
4. **Q: Why must `PATCH /v1/users/{userId}/status` call Cognito (`AdminDisableUser` and `AdminUserGlobalSignOut`) in addition to updating DynamoDB?**
   - **A:** Updating DynamoDB stops authenticated API handlers that check `PROFILE` status on request, while `AdminDisableUser` prevents the user from starting new Cognito sessions and `AdminUserGlobalSignOut` revokes active Cognito refresh tokens so a disabled user cannot keep minting new access tokens.
5. **Q: How does the Web BFF `/api/proxy/[...path]` protect JWTs and guard against SSRF or path traversal?**
   - **A:** It reads `cpt_access` and `cpt_refresh` exclusively from `HttpOnly` cookies on the Next.js server (never returning tokens to browser JS), checks every path against a strict `^\/v1\/(users|drives|...)` regex and rejects `..` segments before forwarding to `API_BASE_URL`, and refreshes expired access tokens server-side using `/v1/auth/refresh`.
