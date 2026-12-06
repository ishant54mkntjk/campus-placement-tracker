# Feature 005: Phase 5 — Placement Drives, Applications, Shortlisting, Interviews & Offers

- Date: 2026-12-07
- Status: Implemented
- Related commits: `5f82985`, `a10eaa9`, `ea257dd`, `f684657`, `a863bf9`, `3cfb8ba` (Unit 7 committing)

## User story and acceptance criteria

- **Story:** As `TPO_ADMIN`, `STUDENT`, and `RECRUITER`, I need an end-to-end campus placement workflow backed by DynamoDB transactions, role/institution/recruiter-assignment enforcement, eligibility evaluation, idempotent applications, numbered interview rounds, offer issuance/response, Web BFF dashboards, Mobile screens, and Postman documentation.
- **Acceptance criteria:**
  1. Centralized state transitions (`DRIVE_TRANSITIONS`, `APPLICATION_TRANSITIONS`, `INTERVIEW_TRANSITIONS`, `OFFER_TRANSITIONS`) enforced server-side (`409` on illegal transitions).
  2. Strict DynamoDB `GSI1`/`GSI2` access patterns with HMAC-signed pagination cursors and zero `ScanCommand` or post-read `FilterExpression`.
  3. `TPO_ADMIN` drive creation, editing, lifecycle transitions, and active-recruiter assignment (`inst`-scoped).
  4. `STUDENT` `OPEN`-only drive discovery, eligibility check (`minCgpa`, `allowedBranches`, `graduationYears`, deadline, prior apply), idempotent application (`Idempotency-Key` + `APPLICANT_GUARD`), self-listing, withdrawal, and offer acceptance/decline.
  5. Assigned `RECRUITER` & `TPO_ADMIN` applicant listing (`GSI2`), shortlisting/selection/rejection, interview scheduling/evaluation, and offer issuance (`403` for unassigned recruiters).
  6. Web (`/admin`, `/student`, `/recruiter` via `/api/proxy/v1/...`), Mobile (`(tpo)`, `(student)`, `(recruiter)` via SecureStore), `docs/api-conventions.md`, and Postman collection updated and tested.

## Approaches considered

| Option | Advantages | Trade-offs |
|---|---|---|
| Per-lambda thin handlers -> domain/services -> single-table repositories (`Drives`, `Applications`, `Interviews`, `Offers`) | Least-privilege IAM per function, reusable domain & repository logic, clean 7-commit modularity | Requires keeping SAM template routes synchronized |
| Monolithic placement Lambda | Fewer SAM resources | Larger cold start and broader IAM blast radius |

## Recommendation and rationale

Used thin dedicated Lambda entrypoints (`drives`, `applications`, `interviews`, `offers`) delegating to shared domain/validators/services/repositories, keeping functions small and SAM policies least-privilege.

## DynamoDB design (entities, PK/SK, GSIs, access patterns, pagination)

- **Drive (`INST#<inst>#DRIVE#<drv>` / `METADATA`):** `GSI1` (`INST#<inst>#DRIVES`, `STATUS#<status>#DATE#<iso>#DRIVE#<drv>`), `GSI2` (`INST#<inst>#DRIVES#COMPANY`, `COMPANY#<prefix>#DRIVE#<drv>`), stats counter `INST#<inst>#STATS / DRIVES`.
- **Recruiter Assignment (`INST#<inst>#DRIVE#<drv>` / `RECRUITER#<recId>`):** `GSI2` (`INST#<inst>#RECRUITER#<recId>#DRIVES`, `DATE#<iso>#DRIVE#<drv>`).
- **Applicant Guard (`INST#<inst>#DRIVE#<drv>` / `APPLICANT#<stuId>`):** Atomic uniqueness lock blocking duplicate student applications per drive.
- **Application (`INST#<inst>#APP#<appId>` / `METADATA`):** `GSI1` (`INST#<inst>#STUDENT#<stuId>#APPS`), `GSI2` (`INST#<inst>#DRIVE#<drv>#APPS`), atomic `STATS / APPS`, `STATS#DAILY / DAY#<YYYY-MM-DD>`, `AUDIT`, and `NOTIFICATION`.
- **Interview (`INST#<inst>#APP#<appId>` / `INTERVIEW#<roundPadded>#<intId>`):** Base partition sort order (`ScanIndexForward: true`).
- **Offer (`INST#<inst>#APP#<appId>` / `OFFER`):** `GSI1` (`INST#<inst>#STUDENT#<stuId>#OFFERS`, `ISSUED#<iso>#OFFER#<offId>`).

## API contract and authorization

Full endpoint matrix documented in [api-conventions.md](file:///c:/Users/acer/Downloads/campus-placement-tracker/docs/api-conventions.md) and [Campus-Placement-API.postman_collection.json](file:///c:/Users/acer/Downloads/campus-placement-tracker/postman/Campus-Placement-API.postman_collection.json).

## Backend implementation

- `backend/src/domain/placement.ts`, `backend/src/validators/{drives,applications}.ts`
- `backend/src/repositories/{drive,application}-repository.ts`
- `backend/src/services/{drives,applications,interviews-offers}-service.ts`
- `backend/src/functions/{drives,applications,interviews,offers}/handler.ts`
- `infra/sam_template_prod.json`: `DrivesFunction`, `ApplicationsFunction`, `InterviewsFunction`, `OffersFunction` wired to `CampusPlacementHttpApi` and `DynamoDbDataAccessPolicy`.

## Web implementation

- `frontend-web/src/features/drives/api.ts` (all calls via BFF `/api/proxy/v1/...`)
- `frontend-web/src/features/drives/components/{TpoDrivesPanel,StudentDrivesPanel,RecruiterDrivesPanel}.tsx`
- Wired into `src/app/(dashboard)/{admin,student,recruiter}/page.tsx`.

## Mobile implementation

- `frontend-mobile/src/services/placement-api.ts` (SecureStore bearer auth)
- Wired into `frontend-mobile/app/{(tpo),(student),(recruiter)}/index.tsx`.

## Tests and actual results (commands, output, coverage)

1. **Backend (`backend/` + `tests/backend/`):**
   - `npm run format:check`, `typecheck`, `lint`, `eslint tests/backend`: passed.
   - `npm run test:coverage`: **24 test files passed, 83/83 tests passed**; coverage **79.62% Stmts | 64.66% Branch | 89.23% Funcs | 79.73% Lines**.
   - `npm run build`: bundled all 7 Lambdas (`applications`, `auth`, `drives`, `health`, `interviews`, `offers`, `users`).
   - `sam validate --template infra/sam_template_prod.json --region ap-south-1`: passed (`is a valid SAM Template`).
2. **Web (`frontend-web/`):**
   - `npm run format:check`, `typecheck`, `lint`: passed.
   - `npm run test:coverage`: **6 test files passed, 13/13 tests passed**; coverage **45.93% Stmts | 38.68% Branch | 40.33% Funcs | 46.88% Lines**.
   - `npm run build` (`next build --webpack`): verified cleanly.
3. **Mobile (`frontend-mobile/`):**
   - `npm run format:check`, `typecheck`, `lint`: passed.
   - `npm run test:coverage`: **4 test suites passed, 9/9 tests passed**; coverage **53.38% Stmts | 40.58% Branch | 51.85% Funcs | 52.31% Lines**.

## Required external setup

- None beyond Phase 2–4 prerequisites (`sam_template_prod.json` validates locally with no AWS deployment performed).

## Manual verification checklist

- [x] Verify commits, `git diff --cached --check`, test suites, builds, and GitHub `origin/main` sync across all 7 logical Phase 5 commits.

## Known limitations / next steps

- Phase 6 will add offline SQLite/outbox sync, private S3 pre-signed resume/offer document uploads, Razorpay Test Mode, WebSocket realtime updates, notifications UI, admin analytics charts, and security hardening.

## Viva questions and answers

1. **Q: How does DynamoDB guarantee a student cannot submit duplicate applications to the same drive under concurrent requests?**
   - **A:** `createApplicationTransaction` writes an `APPLICANT_GUARD` item (`PK = INST#<inst>#DRIVE#<drvId>`, `SK = APPLICANT#<studentId>`) with `ConditionExpression: 'attribute_not_exists(PK)'` inside the same `TransactWriteItems` call as the `APPLICATION` item and stats updates, plus optional `Idempotency-Key` protection.
2. **Q: How are recruiters prevented from viewing or shortlisting applicants on drives they were not assigned to?**
   - **A:** `ApplicationsService.authorizeDriveReviewer` checks `requireRole(['TPO_ADMIN', 'RECRUITER'])`, validates institution scope on the drive, and for `RECRUITER` performs a `ConsistentRead` lookup on `RECRUITER#<recruiterId>` under `PK = INST#<inst>#DRIVE#<drvId>`, throwing `403 ForbiddenError` if missing.
3. **Q: Why does `GET /v1/drives` separate company prefix search from status/date filters?**
   - **A:** Company prefix search uses `GSI2` (`GSI2PK = INST#<inst>#DRIVES#COMPANY`, `GSI2SK = COMPANY#<prefix>...`) whereas status/date range uses `GSI1` (`GSI1PK = INST#<inst>#DRIVES`, `GSI1SK = STATUS#<status>#DATE#<iso>...`), preventing DynamoDB `Scan` or `FilterExpression`.
4. **Q: How does application withdrawal remain consistent with interview/selection rules?**
   - **A:** `updateApplicationStatusTransaction` checks `assertValidTransition(APPLICATION_TRANSITIONS, ...)`: only `APPLIED`, `SHORTLISTED`, and `INTERVIEW_SCHEDULED` can transition to `WITHDRAWN`, while `SELECTED`, `OFFER_ISSUED`, and `REJECTED` throw `409 ConflictError`, guarded further by optimistic `#version` checks in DynamoDB.
5. **Q: How is eligibility enforced on both discovery and submission?**
   - **A:** `evaluateStudentEligibility` is shared between `DrivesService` (returning eligibility badges/reasons in `GET /v1/drives` and `/eligibility`) and `ApplicationsService.applyToDrive` (re-evaluating `OPEN` status, deadline, `minCgpa`, `allowedBranches`, and `graduationYears` server-side before creating the application).
