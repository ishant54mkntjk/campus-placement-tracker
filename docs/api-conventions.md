# API Conventions

Use `/v1` routes, JSON, UTC ISO timestamps, Zod validation, consistent errors (`code`, `message`, optional `fieldErrors`, `requestId`), opaque HMAC-signed cursor pagination, Cognito JWT on protected routes, backend role/ownership checks, idempotency keys for sensitive mutations/webhooks, and Postman documentation for every endpoint.

## Phase 3 Authentication Endpoints (`/v1/auth`)

| Method | Route | Auth | Purpose |
|---|---|---|---|
| `POST` | `/v1/auth/register` | Public (rate-limited) | Register `STUDENT` or `RECRUITER` without password; rejects `TPO_ADMIN`; creates Cognito user + `EMAIL_LOCK` + `USER` + `AUDIT` |
| `POST` | `/v1/auth/confirm-signup` | Public (rate-limited) | Verify signup Email OTP via Cognito `ConfirmSignUp` and mark `emailVerified = true` |
| `POST` | `/v1/auth/resend-confirmation` | Public (rate-limited) | Resend Cognito signup confirmation OTP |
| `POST` | `/v1/auth/login/send-otp` | Public (rate-limited) | Initiate Cognito `USER_AUTH` with `PREFERRED_CHALLENGE: EMAIL_OTP` for active, verified users |
| `POST` | `/v1/auth/login/verify-otp` | Public (rate-limited) | Verify `EMAIL_OTP_CODE` via Cognito `RespondToAuthChallenge`; returns tokens + DynamoDB user profile |
| `POST` | `/v1/auth/refresh` | Public | Exchange Cognito `refreshToken` for fresh `accessToken` and `idToken` |
| `POST` | `/v1/auth/logout` | Cognito JWT (`Bearer`) | Revoke active sessions via Cognito `GlobalSignOut` (and `RevokeToken` when provided) + `AUDIT` |
| `GET` | `/v1/auth/me` | Cognito JWT (`Bearer`) | Verify JWT and return authoritative DynamoDB user profile (`ACTIVE` accounts only) |

## Phase 4 Users & RBAC Endpoints (`/v1/users`)

| Method | Route | Allowed Roles | Purpose |
|---|---|---|---|
| `GET` | `/v1/users` | `TPO_ADMIN` | Institution-scoped user list (`GSI2` by `role`/`status`, or `GSI1` by `search` name prefix) with signed HMAC `cursor` pagination (`limit` 1–50) |
| `GET` | `/v1/users/{userId}` | `TPO_ADMIN` (same inst) or Self | Retrieve user profile (`403` on cross-user IDOR or cross-institution access) |
| `PATCH` | `/v1/users/me` | `TPO_ADMIN`, `STUDENT`, `RECRUITER` | Update safe self-editable fields (`fullName`, `cgpa`, `branch`, `graduationYear`, `enrollmentNumber`, `companyName`); strict schema rejects `role`, `accountStatus`, `institutionId`, `email` |
| `PATCH` | `/v1/users/{userId}/status` | `TPO_ADMIN` (same inst, non-self) | Transition `accountStatus` (`PENDING_APPROVAL -> ACTIVE/DISABLED`, `ACTIVE <-> DISABLED`) via `ACCOUNT_TRANSITIONS`, sync Cognito `AdminDisableUser`/`AdminEnableUser` + `AdminUserGlobalSignOut`, and write `AUDIT` |

## Phase 5 Placement Workflows (`/v1/drives`, `/v1/applications`, `/v1/interviews`, `/v1/offers`)

| Method | Route | Allowed Roles | Purpose |
|---|---|---|---|
| `POST` | `/v1/drives` | `TPO_ADMIN` | Create `DRAFT` drive in actor institution, validate active institution recruiters, update `STATS/DRIVES`, and write `AUDIT` |
| `GET` | `/v1/drives` | `TPO_ADMIN`, `STUDENT`, `RECRUITER` | TPO lists institution drives (`GSI1`/`GSI2` + cursor); Student sees `OPEN` drives with eligibility; Recruiter sees assigned drives (`GSI2`) |
| `GET` | `/v1/drives/{driveId}` | `TPO_ADMIN`, `STUDENT` (`OPEN` only), assigned `RECRUITER` | Retrieve drive details (plus eligibility for students or assigned recruiters list for TPO) |
| `GET` | `/v1/drives/{driveId}/eligibility` | `STUDENT` | Evaluate CGPA, allowed branches, graduation years, deadline, status, and prior application status |
| `PATCH` | `/v1/drives/{driveId}` | `TPO_ADMIN` | Edit mutable fields on non-terminal drives with optimistic locking + `AUDIT` |
| `PATCH` | `/v1/drives/{driveId}/status` | `TPO_ADMIN` | Transition drive status via `DRIVE_TRANSITIONS` (`DRAFT -> OPEN -> CLOSED -> COMPLETED/CANCELLED`) + `STATS` + `AUDIT` |
| `POST` | `/v1/drives/{driveId}/recruiters` | `TPO_ADMIN` | Assign active institution recruiters to drive |
| `DELETE` | `/v1/drives/{driveId}/recruiters/{recruiterId}` | `TPO_ADMIN` | Unassign recruiter from drive with `AUDIT` |
| `POST` | `/v1/drives/{driveId}/applications` | `STUDENT` | Idempotent (`Idempotency-Key`), eligibility-enforced apply with atomic `APPLICANT_GUARD` + stats + `AUDIT` + notification |
| `GET` | `/v1/applications/me` | `STUDENT` | Paginated student applications (`GSI1` + status filter + signed cursor) |
| `GET` | `/v1/drives/{driveId}/applications` | `TPO_ADMIN`, assigned `RECRUITER` | Paginated drive applicants (`GSI2` + status filter + signed cursor) |
| `GET` | `/v1/applications/{applicationId}` | `TPO_ADMIN`, owner `STUDENT`, assigned `RECRUITER` | Get application detail with interview rounds and offer |
| `PATCH` | `/v1/applications/{applicationId}/withdraw` | Owner `STUDENT` | Withdraw non-terminal application via `APPLICATION_TRANSITIONS` + stats + `AUDIT` + notification |
| `PATCH` | `/v1/applications/{applicationId}/status` | `TPO_ADMIN`, assigned `RECRUITER` | Shortlist, select, or reject candidate via `APPLICATION_TRANSITIONS` + stats + `AUDIT` + notification |
| `POST` | `/v1/applications/{applicationId}/interviews` | `TPO_ADMIN`, assigned `RECRUITER` | Schedule numbered interview round (`SHORTLISTED/INTERVIEW_SCHEDULED`) + `AUDIT` + notification |
| `GET` | `/v1/applications/{applicationId}/interviews` | `TPO_ADMIN`, owner `STUDENT`, assigned `RECRUITER` | List rounds sorted by `INTERVIEW#<round>#<id>` |
| `PATCH` | `/v1/applications/{applicationId}/interviews/{roundNumber}/{interviewId}` | `TPO_ADMIN`, assigned `RECRUITER` | Evaluate round outcome (`PASSED`/`FAILED`/`CANCELLED`/`NO_SHOW`) + `AUDIT` + notification |
| `POST` | `/v1/applications/{applicationId}/offer` | `TPO_ADMIN`, assigned `RECRUITER` | Issue job offer on `SELECTED` application (`SELECTED -> OFFER_ISSUED`) + `AUDIT` + notification |
| `GET` | `/v1/offers/me` | `STUDENT` | List student offers (`GSI1`) with signed cursor |
| `PATCH` | `/v1/offers/{applicationId}/respond` | Owner `STUDENT` (`ACCEPTED`/`DECLINED`) or reviewer (`REVOKED`) | Respond to or revoke offer via `OFFER_TRANSITIONS` + `AUDIT` + notification |

## Phase 6 Notifications, Real-time WebSocket, SES & Audit (`/v1/notifications`, `/v1/audit`, `wss://`)

| Method / RouteKey | Route | Allowed Roles | Purpose |
|---|---|---|---|
| `GET` | `/v1/notifications` | Authenticated User | Paginated user notifications (`TIME#` or `UNREAD#` when `unreadOnly=true`) + `unreadCount` + signed cursor |
| `GET` | `/v1/notifications/unread-count` | Authenticated User | Fast `Select: COUNT` over `UNREAD#` sort-key prefix |
| `PATCH` | `/v1/notifications/{notificationId}/read` | Owner User | Transactional mark-read (`TIME#` updated + `UNREAD#` deleted) |
| `PATCH` | `/v1/notifications/read-all` | Authenticated User | Batch transactional clear of `UNREAD#` items |
| `GET` | `/v1/audit` | `TPO_ADMIN` | Immutable institution-scoped audit logs (`GSI2` all, `GSI1` by `actorId`, Base by `entityType`+`entityId`, optional UTC `dateFrom`/`dateTo`); all mutations blocked (`403`) |
| `WSS $connect` | `wss://.../{env}?token=...` | Authenticated User | Verifies Cognito JWT (`ACTIVE`, `emailVerified`) and saves TTL connection metadata in DynamoDB |
| `WSS $disconnect` | `wss://.../{env}` | Connection Owner | Deletes `WSCONN#<connectionId>` |
| `WSS $default` | `wss://.../{env}` | Connection Owner | Handles `{ "action": "ping" }` heartbeat; real-time `NOTIFICATION_CREATED` hints delivered via API Gateway Management API (auto-cleaning `410 GoneException`) |

> **SES Sandbox Note:** Transactional emails use `SES_FROM_EMAIL` (`SesVerifiedIdentityArn` in `ap-south-1`). While an AWS account is in the Amazon SES Sandbox, both sender and recipient addresses must be verified in SES (`ap-south-1`). SES failures are logged safely and never lose persistent in-app notifications.

## Phase 7 Private S3 Uploads & Razorpay Test-Mode Payments (`/v1/uploads`, `/v1/payments`)

| Method | Route | Allowed Roles | Purpose |
|---|---|---|---|
| `POST` | `/v1/uploads/intent` | `STUDENT`, `RECRUITER`, `TPO_ADMIN` | Validate extension/MIME (`PDF`, `JPG/JPEG`, `PNG`), size (`<= 5 MB`), ownership/role category, and return a 300s pre-signed PUT URL + server-generated key (`PENDING` with TTL) |
| `POST` | `/v1/uploads/{uploadId}/complete` | Owner User | Verify actual S3 object via `HeadObjectCommand` (size `<= 5 MB`, matching MIME) and promote metadata to `COMPLETED` (clears TTL) |
| `GET` | `/v1/uploads/me` | Authenticated User | Paginated list of current user's uploads (`GSI1`) with signed cursor |
| `GET` | `/v1/uploads/{uploadId}/download` | Owner or same-institution `TPO_ADMIN` | Verify ownership/institution + `COMPLETED` status and return short-lived 300s pre-signed GET URL |
| `DELETE` | `/v1/uploads/{uploadId}` | Owner User | Delete S3 object (if present) and remove upload record from DynamoDB |
| `POST` | `/v1/payments/orders` | Assigned `RECRUITER` (`STUDENT` blocked `403`) | Create Razorpay Test-Mode (`rzp_test_*`) INR order for drive participation (`PENDING`) with `ORDER_LOCK` preventing duplicate open orders |
| `POST` | `/v1/payments/verify` | Owner `RECRUITER` | Verify Razorpay HMAC-SHA256 signature (`order_id|payment_id`) using `RAZORPAY_KEY_SECRET` and transition to `SUCCESSFUL` |
| `GET` | `/v1/payments` | `TPO_ADMIN` (institution `GSI2`), `RECRUITER` (own `GSI1`) | List drive participation payments (`STUDENT` blocked `403`) |
| `POST` | `/v1/payments/{paymentId}/refund` | `TPO_ADMIN` (same inst) | Trigger Razorpay Test-Mode refund on `SUCCESSFUL` payment and record `REFUNDED` state + `AUDIT` + notification |
| `POST` | `/v1/payments/webhook` | Public (HMAC-SHA256 `x-razorpay-signature`) | Verify Razorpay webhook signature (`RAZORPAY_WEBHOOK_SECRET`) and process `payment.captured`, `payment.failed`, and `refund.processed` idempotently |
