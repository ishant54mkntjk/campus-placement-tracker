# Feature / milestone: 003 - Phase 3 Authentication (Cognito Email OTP, Web BFF, Mobile SecureStore)

- Date: 2026-12-07
- Status: User verified
- Related commits: Phase 3 authentication commit on main (follows `f2a83bb`)

## User story and acceptance criteria
**User story:** As a Student or Recruiter, I want to register and sign in with my email address and a genuine Amazon Cognito Email OTP (passwordless) on both the Next.js web portal and the Expo mobile app, while keeping tokens out of `localStorage` on web (`HttpOnly` cookies) and encrypted inside `Expo SecureStore` on mobile; and as a `TPO_ADMIN`, I want admin creation restricted to an operator bootstrap script so nobody can self-assign Admin.

**Acceptance criteria:**
1. Backend `/v1/auth/*` endpoints (`register`, `confirm-signup`, `resend-confirmation`, `login/send-otp`, `login/verify-otp`, `refresh`, `logout`, `me`) integrate with Cognito `USER_AUTH` + `EMAIL_OTP` without password fallback or hardcoded OTPs.
2. `POST /v1/auth/register` allows `STUDENT` (`ACTIVE`) or `RECRUITER` (`PENDING_APPROVAL`), rejects `TPO_ADMIN` self-assignment (`400`), enforces `EMAIL_LOCK` uniqueness (`409`), writes `AUDIT` logs, and performs compensating Cognito `AdminDeleteUser` cleanup if DynamoDB transaction fails.
3. Rate limits (`RATELIMIT#` TTL) protect registration, confirmation, resend, OTP send, and OTP verification (`429`).
4. Protected routes (`GET /v1/auth/me`, `POST /v1/auth/logout`) validate JWT claims (`aws-jwt-verify`) + DynamoDB `USER#<sub>/PROFILE` (`ACTIVE` + `emailVerified`), rejecting invalid/expired/wrong-issuer JWTs (`401`) and disabled/pending users (`403`).
5. Web uses Next.js SSR Route Handlers (`/api/auth/*`) storing `cpt_access` and `cpt_refresh` in `HttpOnly`, `SameSite=Lax` cookies and never returns raw JWTs in browser JSON or touches `localStorage`.
6. Mobile uses Expo `(auth)` screens storing tokens in `Expo SecureStore` (`cpt_auth_tokens_v1`) and hydrating state via `/v1/auth/me`.
7. `infra/sam_template_prod.json` adds `AuthFunction` (`nodejs22.x`) and passes `sam validate`; Postman `Authentication` folder documents all 8 endpoints.

## Approaches considered
| Decision | Chosen Option | Alternative Rejected | Rationale |
|---|---|---|---|
| Auth orchestration | Backend Lambda `/v1/auth/*` proxy + Next.js BFF cookies | Direct browser/mobile Cognito SDK | Enforces DynamoDB rate limits, `EMAIL_LOCK`, `AUDIT` logs, and blocks `TPO_ADMIN` signup server-side |
| User ID mapping | Cognito `UserSub` as `USER#<sub>` | Separate random UUID | Single `GetItem` on every authenticated call with zero secondary sub lookup |
| Web cookies | Split `cpt_access` + `cpt_refresh` `HttpOnly` cookies | Single combined JSON cookie | Combined Cognito JWTs frequently exceed the 4,096-byte browser cookie limit |
| JWT verification | API Gateway `CognitoJwtAuthorizer` + `aws-jwt-verify` in Lambda | Blindly trusting gateway claims | Defense-in-depth and direct unit-testability in Vitest |

## Recommendation and rationale
Implemented all four chosen options with `TPO_ADMIN` provisioning isolated in `backend/scripts/bootstrap-tpo-admin.ts` (never exposed via HTTP API).

## DynamoDB design (entities, PK/SK, GSIs, access patterns, pagination)
Reuses Phase 2 schema cleanly:
- `EMAIL#<emailLower> / LOCK` + `USER#<sub> / PROFILE` (`emailVerified`, optional `companyName` / `enrollmentNumber`)
- `RATELIMIT#<scope>#<emailLower> / WINDOW#<epoch>` (TTL `expiresAt`)
- `AUDIT` items written on `USER_REGISTERED`, `USER_EMAIL_CONFIRMED`, `LOGIN_OTP_REQUESTED`, `LOGIN_SUCCEEDED`, `LOGIN_FAILED`, `USER_LOGOUT`, and `TPO_ADMIN_BOOTSTRAPPED`.

## API contract and authorization
Documented in `docs/api-conventions.md` and `postman/Campus-Placement-API.postman_collection.json`:
- Public (rate-limited): `POST /v1/auth/register`, `/confirm-signup`, `/resend-confirmation`, `/login/send-otp`, `/login/verify-otp`, `/refresh`.
- JWT-protected: `GET /v1/auth/me`, `POST /v1/auth/logout`.

## Backend implementation
- `backend/src/validators/auth.ts`
- `backend/src/middleware/jwt-verifier.ts`
- `backend/src/repositories/{audit-repository,rate-limit-repository,user-repository}.ts`
- `backend/src/services/auth-service.ts`
- `backend/src/functions/auth/handler.ts`
- `backend/scripts/bootstrap-tpo-admin.ts`
- `infra/sam_template_prod.json` (`AuthFunction` + 8 HTTP API events)

## Web implementation
- `frontend-web/src/lib/bff/cookies.ts`
- `frontend-web/src/app/api/auth/{register,confirm-signup,resend-confirmation,login/send-otp,login/verify-otp,me,logout}/route.ts`
- `frontend-web/src/features/auth/{schemas.ts,api.ts,components/{RegisterForm,VerifySignupForm,LoginOtpForm}.tsx}`
- `frontend-web/src/app/(auth)/{login,register,verify-otp}/page.tsx` and updated `src/app/page.tsx`

## Mobile implementation
- `frontend-mobile/src/services/{secure-session.ts,auth-api.ts}`
- `frontend-mobile/src/stores/auth-store.ts`
- `frontend-mobile/src/features/auth/schemas.ts`
- `frontend-mobile/app/(auth)/{_layout.tsx,login.tsx,register.tsx,verify-otp.tsx}` and updated `app/index.tsx`

## Tests and actual results (commands, output, coverage)
1. **Backend (`backend/`):**
   - `npm run format:check`, `npm run typecheck`, `npm run lint`, and repo-root `eslint --config backend/eslint.config.mjs tests/backend`: **Passed**.
   - `npm run build` (`esbuild`): **Passed** (`dist/functions/auth/index.mjs` `600.0kb`, `dist/functions/health/index.mjs` `554.4kb`).
   - `npm run test:coverage`: **Passed** (`16` files, **`53/53` tests passed**).
   - **Measured V8 coverage:** **`91.14%` Stmts | `77.66%` Branch | `98.24%` Funcs | `91.10%` Lines** (mocked Cognito/DynamoDB SDKs via `aws-sdk-client-mock`).
2. **Web (`frontend-web/`):**
   - `npm run format:check`, `npm run typecheck`, `npm run lint`: **Passed**.
   - `npm run test:coverage`: **Passed** (`3` files, **`8/8` tests passed**; `52.58%` Stmts | `44.27%` Branch | `51.11%` Funcs | `52.81%` Lines).
   - `npm run build` (`next build --webpack`): **Passed** (`13/13` routes compiled).
3. **Mobile (`frontend-mobile/`):**
   - `npm run format:check`, `npm run typecheck`, `npm run lint`: **Passed**.
   - `npm run test:coverage`: **Passed** (`2` suites, **`6/6` tests passed**; `46.99%` Stmts | `37.23%` Branch | `50%` Funcs | `46.66%` Lines).
4. **SAM & Postman:**
   - `sam validate --template infra/sam_template_prod.json --region ap-south-1`: **Passed**.
   - JSON checks on `infra/sam_template_prod.json` and Postman JSON files: **Passed**.

## Required external setup
- Live Cognito Email OTP testing requires deploying the SAM stack with a verified Amazon SES identity ARN in `ap-south-1`, `API_BASE_URL` / `NEXT_PUBLIC_API_BASE_URL` / `EXPO_PUBLIC_API_BASE_URL`, and running `bootstrap-tpo-admin.ts` to seed the first `TPO_ADMIN`.

## Manual verification checklist
- [ ] Review `backend/src/services/auth-service.ts`, `frontend-web/src/app/api/auth/login/verify-otp/route.ts`, and `frontend-mobile/src/services/secure-session.ts`.
- [ ] Verify `postman/Campus-Placement-API.postman_collection.json` `Authentication` folder has all 8 endpoints.
- [ ] Confirm readiness to commit Phase 3 before proceeding to **Phase 4 (Role-Based Access & User Management)**.

## Known limitations / next steps
- Tests run against mocked Cognito/DynamoDB/fetch boundaries locally until AWS deployment is approved.
- `frontend-web` `VerifySignupForm` and `frontend-mobile` `VerifyOtpScreen` have typecheck/lint/build verification, while component tests currently target Login & Register flows (can expand in Phase 7).
- **Next step (Phase 4):** Role-based access & user management (`TPO_ADMIN` approval of pending recruiters, protected `(dashboard)/{admin,student,recruiter}` and mobile `{(tpo),(student),(recruiter)}` shells, and RBAC/IDOR integration tests).

## Viva questions and answers
1. **Why does our Web BFF split `cpt_access` and `cpt_refresh` into separate `HttpOnly` cookies instead of storing one JSON cookie?**
   Browsers enforce a ~4,096-byte limit per cookie. Cognito JWTs (`AccessToken` + `IdToken` + `RefreshToken`) combined frequently exceed 4 KB, causing browsers to drop the cookie silently. Splitting them keeps each cookie under 4 KB and invisible to JavaScript (`HttpOnly`).
2. **Why can't a student pass `"role": "TPO_ADMIN"` during signup and gain Admin privileges?**
   First, `registerSchema` restricts `role` strictly to `['STUDENT', 'RECRUITER']` (`400` otherwise). Second, `authenticateRequest` loads the user's `role` and `accountStatus` exclusively from DynamoDB (`USER#<sub>/PROFILE`), never from client-supplied headers or signup claims. Initial `TPO_ADMIN` accounts are created only via the operator CLI script `bootstrap-tpo-admin.ts`.
3. **Why does `SignUpCommand` omit `Password` in our Cognito integration?**
   With `UserPoolTier: "ESSENTIALS"`, `SignInPolicy.AllowedFirstAuthFactors` containing `EMAIL_OTP`, and `ALLOW_USER_AUTH` enabled on the App Client, AWS Cognito natively supports passwordless user creation when `Password` is omitted—so we never store, generate, or handle user passwords.
4. **How does `AuthService.register` stay consistent if Cognito `SignUp` succeeds but the DynamoDB `TransactWriteItems` fails?**
   It catches the DynamoDB error and runs a compensating `AdminDeleteUserCommand` in Cognito so an orphaned Cognito user is not left behind without a matching DynamoDB `EMAIL_LOCK` and `USER` profile.
5. **Why does Mobile use `Expo SecureStore` instead of `AsyncStorage` or SQLite for JWT tokens?**
   `AsyncStorage` and plain SQLite store data unencrypted on disk, whereas `Expo SecureStore` encrypts tokens using Android Keystore / iOS Keychain hardware-backed key storage—protecting refresh and access tokens even on compromised storage.
