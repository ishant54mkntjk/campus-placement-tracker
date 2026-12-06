# Feature / milestone: 002 - Phase 2 AWS Foundation (DynamoDB, Cognito, S3, SAM JSON)

- Date: 2026-12-07
- Status: Implemented (awaiting user manual verification)
- Related commits: Pending user approval (follows `ee5be87`)

## User story and acceptance criteria
**User story:** As the Campus Placement Tracker engineering team, we want a complete AWS foundation (`infra/sam_template_prod.json`), a documented DynamoDB single-table schema (`docs/data-model.md`), and TDD-verified backend repository/auth/integration utilities so Phase 3 (Cognito Email OTP Auth) and Phases 4–6 can build directly on secure, zero-Scan AWS primitives.

**Acceptance criteria:**
1. Deterministic DynamoDB single-table key builders (`keys.ts`) cover all approved entities, authoritative `EMAIL#<emailLower>/LOCK`, same-partition `NOTIFICATION_UNREAD`, `STATS_DRIVES`/`STATS_APPS`/`STATS_DAILY`, and TTL entities (`WS_CONNECTION`, `RATE_LIMIT`, `IDEMPOTENCY`).
2. Signed HMAC-SHA256 Base64URL cursor pagination (`cursor.ts`) validates version, expiry, expected index, and expected partition key.
3. Centralized domain status transitions (`statuses.ts`) enforce valid state changes across accounts, drives, applications, interviews, and offers.
4. Conditional-write / transaction-conflict mapping (`dynamodb-client.ts`), idempotency & transaction builders (`base-repository.ts`), RBAC/institution guards (`auth-context.ts`), Cognito `USER_AUTH`/`EMAIL_OTP` helpers (`cognito/client.ts`), and private S3 <=5 MB PDF/JPG/PNG pre-signed URL helpers (`s3/client.ts`) pass unit/security tests using mocked AWS SDK v3 clients.
5. `infra/sam_template_prod.json` defines `CampusPlacementTable`, `CampusPlacementUserPool` (`ESSENTIALS` + SES `DEVELOPER`), `CampusPlacementUserPoolClient` (`GenerateSecret: false`), `PlacementDocumentsBucket` (Block Public Access + explicit `AllowedCorsOrigins`), `CampusPlacementHttpApi` (`CognitoJwtAuthorizer`), and least-privilege IAM policies, with WebSockets deferred to Phase 6.
6. Backend test coverage exceeds the 70% minimum and `sam validate` passes.

## Approaches considered
| Decision | Chosen Option | Alternative Rejected | Rationale |
|---|---|---|---|
| Email lookup & uniqueness | Authoritative `EMAIL#<emailLower>/LOCK` + transactional `USER#<id>/PROFILE` | Overloading `GSI1` on `USER` for email lookup | Provides strongly consistent `GetItem` lookup, atomic uniqueness, and frees `USER` `GSI1` for name-prefix search |
| Unread notifications | Same-partition `UNREAD#<createdAt>#NOTIF#<id>` maintained transactionally | `FilterExpression (isRead = false)` | Zero post-read filtering and clean cursor pagination |
| Cognito OTP delivery | Mandatory SES `DEVELOPER` configuration (`SesVerifiedIdentityArn`) in both `dev` and `prod` | `COGNITO_DEFAULT` fallback | Cognito `EMAIL_OTP` requires `ESSENTIALS` + Amazon SES configuration |
| Pagination cursors | HMAC-SHA256 signed Base64URL cursor bound to `idx`, `pk`, and `exp` | Raw unsigned `LastEvaluatedKey` | Blocks tampering, cross-institution replay, wrong-index replay, and stale cursors |

## Recommendation and rationale
Implemented the reviewed 2-GSI single-table design (`GSI1`, `GSI2`) with zero `Scan` and zero post-read `FilterExpression`, separating record cardinality from write-throughput hotspot thresholds in `docs/data-model.md`.

## DynamoDB design (entities, PK/SK, GSIs, access patterns, pagination)
Documented in full in `docs/data-model.md` and implemented in `backend/src/repositories/keys.ts`. Supports `INSTITUTION`, `EMAIL_LOCK`, `USER`, `DRIVE`, `DRIVE_ASSIGNMENT`, `APPLICATION`, `APPLICANT_GUARD`, `INTERVIEW`, `OFFER`, `NOTIFICATION` + `NOTIFICATION_UNREAD`, `AUDIT`, `WS_CONNECTION`, `RATE_LIMIT`, `IDEMPOTENCY`, `STATS_DRIVES`, `STATS_APPS`, and `STATS_DAILY`.

## API contract and authorization
- `infra/sam_template_prod.json` configures `CampusPlacementHttpApi` with `CognitoJwtAuthorizer` as default authorizer while keeping `GET /v1/health` public (`Authorizer: NONE`).
- `backend/src/middleware/auth-context.ts` provides `requireActiveAccount`, `requireRole`, `requireInstitutionScope`, and `requireSelfOrTpoAdmin` for Lambda-side RBAC and IDOR prevention.

## Backend implementation
- `backend/src/domain/statuses.ts`
- `backend/src/repositories/{keys,cursor,dynamodb-client,base-repository}.ts`
- `backend/src/middleware/auth-context.ts`
- `backend/src/integrations/{cognito,s3}/client.ts`
- `backend/src/shared/config/env.ts` (added `CURSOR_HMAC_SECRET`, `SES_VERIFIED_IDENTITY_ARN`, `ALLOWED_CORS_ORIGINS`)

## Web implementation
- Not modified in Phase 2 (Phase 2 is AWS & shared backend foundation; Web BFF auth connects in Phase 3).

## Mobile implementation
- Not modified in Phase 2 (Mobile auth connects in Phase 3).

## Tests and actual results (commands, output, coverage)
1. **Backend (`backend/`):**
   - `npm run format:check`: **Passed**
   - `npm run typecheck`: **Passed**
   - `npm run lint` + repo-root `eslint --config backend/eslint.config.mjs tests/backend`: **Passed**
   - `npm run build` (`esbuild`): **Passed** (`dist/functions/health/index.mjs`, `554.4kb`, `92ms`)
   - `npm run test:coverage` (`vitest run --coverage`): **Passed** (`14` test files, `45/45` tests passed).
   - **Measured V8 Coverage:** `97.88%` Stmts | `88.27%` Branch | `100%` Funcs | `97.86%` Lines.
2. **Infrastructure & JSON:**
   - `sam validate --template infra/sam_template_prod.json --region ap-south-1`: **Passed** (`infra/sam_template_prod.json is a valid SAM Template`).
   - JSON parse check on `infra/sam_template_prod.json` and Postman JSON files: **Passed**.

## Required external setup
- Before any future deployment (`sam deploy` in `ap-south-1`):
  1. Verify sender email or domain identity in Amazon SES (`ap-south-1`) for `SesVerifiedIdentityArn`.
  2. Ensure deploying IAM identity has `iam:CreateServiceLinkedRole` for `email.cognito-idp.amazonaws.com` (`AWSServiceRoleForAmazonCognitoIdpEmailService`).
  3. While in SES Sandbox, verify test recipient email addresses in `ap-south-1`; request SES Production Access before general user rollout.
  4. Provision `CURSOR_HMAC_SECRET` in AWS Secrets Manager / SSM SecureString (never in Git).

## Manual verification checklist
- [ ] Review `docs/data-model.md`, `docs/security-model.md`, and `infra/sam_template_prod.json`.
- [ ] Run `cd backend; npm run format:check; npm run typecheck; npm run lint; npm run build; npm run test:coverage`.
- [ ] Run `sam validate --template infra/sam_template_prod.json --region ap-south-1` from repository root.
- [ ] Confirm readiness to commit Phase 2 before starting Phase 3.

## Known limitations / next steps
- `aws-sdk-client-mock` tests validate mocked SDK commands locally; real AWS Cognito/DynamoDB/S3 integration will be verified only once approved for deployment in a later phase.
- **Next step (Phase 3):** Authentication — Cognito Email OTP registration/verification/login/logout/session Lambdas, Web Next.js SSR BFF `HttpOnly` cookie handlers + UI, and Mobile SecureStore auth screens.

## Viva questions and answers
1. **Why does our DynamoDB single table store an `EMAIL#<emailLower> / LOCK` item separately from `USER#<userId> / PROFILE`?**
   DynamoDB enforces uniqueness (`attribute_not_exists(PK)`) only on the primary key (`PK+SK`), not on GSI attributes. Writing `EMAIL#<emailLower>/LOCK` and `USER#<userId>/PROFILE` together in `TransactWriteItems` guarantees two users can never register the same email concurrently, and gives a strongly consistent `GetItem` lookup by email.
2. **How does the `AWSServiceRoleForAmazonCognitoIdpEmailService` role relate to `iam:CreateServiceLinkedRole` when deploying Cognito with SES?**
   Because `EMAIL_OTP` uses `EmailSendingAccount: "DEVELOPER"`, Cognito sends emails through your Amazon SES identity in `ap-south-1` using the AWS service-linked role `AWSServiceRoleForAmazonCognitoIdpEmailService`. On first configuration in an account, the deployer needs `iam:CreateServiceLinkedRole` so Cognito can create that role (no separate SES resource policy is required for same-account sending).
3. **Why do we sign DynamoDB pagination cursors with HMAC-SHA256 and bind them to `idx` and `pk`?**
   An unsigned `LastEvaluatedKey` decoded from Base64 can be modified by an attacker to change `PK` (e.g., to another institution's `INST#other#DRIVES`) or replayed on another index. Signing `{ v, idx, pk, key, exp }` with HMAC-SHA256 and validating `timingSafeEqual`, expiry, index, and partition prevents cursor tampering and cross-tenant replay.
4. **How do we query unread notifications without using a DynamoDB `FilterExpression`?**
   We maintain a second item in the same user partition (`SK = UNREAD#<createdAt>#NOTIF#<id>`) created transactionally alongside `TIME#<createdAt>#NOTIF#<id>`, and deleted atomically inside `TransactWriteItems` when marked read. Querying `begins_with(SK, "UNREAD#")` reads only unread records directly.
5. **Why is low record cardinality (e.g., 2,000 applications per drive) not enough by itself to guarantee there is no DynamoDB hotspot?**
   Hotspots depend on **requests per second** hitting one partition key, not just total item count. If 1,500 students submit applications within a few seconds of a drive opening, concurrent writes concentrate on `DRIVE#<id>#APPS` and `INST#<id>#STATS`. Separating cardinality from throughput lets us define sharding thresholds (`#S#<0..N>`) and transaction retry/jitter strategies cleanly.
