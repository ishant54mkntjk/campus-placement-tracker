# Campus Placement Tracker SaaS

A role-based campus placement platform for TPO/Admin, Students and Recruiters.

## Required root structure
`frontend-web/`, `frontend-mobile/`, `backend/`, `infra/`, `tests/` are the five company-mandated folders. `.agents/`, `postman/`, `docs/` and `.github/` hold project governance and documentation.

## Stack
Next.js App Router; React Native + Expo; TypeScript; AWS Lambda; API Gateway; Cognito email OTP; DynamoDB single-table; private S3 + pre-signed URLs; SES; API Gateway WebSocket; Razorpay Test Mode; AWS SAM JSON; Zod; Expo SQLite offline queue.

## Main workflow
TPO posts drive → student applies → recruiter shortlists → interview rounds → outcome → offer letter and notifications.

## Start in Antigravity
Open this repository root. Before asking for code, tell Antigravity to read `.agents/instructions.md`, `.agents/skills/skills.yaml`, `docs/folder-architecture.md`, and latest `.agents/history/` entry. Use the bootstrap prompt in `docs/ANTIGRAVITY-BOOTSTRAP-PROMPT.md`.

## Notifications, SES & Real-time WebSocket
- Persistent in-app notifications (`TIME#` / `UNREAD#` single-table keys) are the source of truth; API Gateway WebSocket (`$connect`, `$disconnect`, `$default`) pushes lightweight `NOTIFICATION_CREATED` hints and cleans up stale `GoneException` connections.
- Amazon SES (`ap-south-1`) sends idempotent transactional emails via `SES_FROM_EMAIL` / `SesVerifiedIdentityArn`; in SES Sandbox mode, test recipient emails must be verified in SES.

## Important
This starter is documentation and directory scaffolding only. It does not claim application code, AWS resources, tests, coverage, APK or deployment are complete. Do not deploy billable resources without explicit approval.

## Private S3 Uploads & Razorpay Test-Mode Payments (Phase 7)

### Private S3 Document Uploads
- All student resumes, recruiter offer letters, and verification documents are stored in a private S3 bucket (`PublicAccessBlockConfiguration` enabled for all 4 public access blocks).
- Allowed formats: `PDF`, `JPG/JPEG`, and `PNG` up to `5 MB`.
- Object keys are always generated server-side (`institutions/<institutionId>/users/<userId>/<category>/upl_<uuid>.<ext>`); client-supplied S3 keys are rejected.
- Upload flow: `POST /v1/uploads/intent` -> direct `PUT` to 300s pre-signed URL -> `POST /v1/uploads/{uploadId}/complete` (`HeadObject` verification). Incomplete `PENDING` records carry a DynamoDB TTL for automatic cleanup.

### Razorpay Test-Mode Setup (Recruiter Drive Fees Only)
- Student applications remain **100% free** (`STUDENT` requests to `/v1/payments*` return `403`).
- Only Razorpay **Test Mode** keys (`rzp_test_*`) are permitted; live keys (`rzp_live_*`) are rejected at runtime.
- Configure `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in AWS Secrets Manager / SSM Parameter Store (never in source code or browser env vars).
- Test-mode verification checklist:
  1. Recruiter creates a drive participation order via `POST /v1/payments/orders`.
  2. Complete payment in Razorpay Test Mode (e.g., Razorpay test UPI `success@razorpay` or Razorpay test card).
  3. Verify signature via `POST /v1/payments/verify` or replay `payment.captured` webhook with valid `x-razorpay-signature`.
  4. Duplicate webhooks and invalid transitions are rejected/handled idempotently; `TPO_ADMIN` can issue refunds via `POST /v1/payments/{paymentId}/refund`.

## Mobile Offline Support & Complete MVP Status (Phase 8)

### Expo SQLite Offline Cache & Sync Outbox
- **Local Persistence (`expo-sqlite`):** Stores authenticated user metadata, placement drives, and student applications scoped by `(userId, institutionId)`.
- **Durable Outbox (`offline_outbox`):** Queues only safe student placement actions (`APPLY_DRIVE`, `WITHDRAW_APPLICATION`) with unique `opId` and `Idempotency-Key` values that survive app restarts and deduplicate repeated offline taps.
- **Safety Boundaries:** Payments, refunds, and offer issuance are strictly blocked from offline queueing (`assertSupportedOfflineOperation`).
- **Connectivity & Sync Engine:** Uses `expo-network` to detect reconnection, syncs with bounded exponential backoff (up to 5 retries), pauses on `401` expired auth until re-login, retains `409` conflicts clearly without complex merge heuristics, and refreshes cached server data after syncing.

### MVP Feature Completion Status
- **Backend (`backend/`):** Passwordless Cognito Email OTP auth, RBAC & institution isolation, DynamoDB single-table placement workflows (drives, applications, interviews, offers), SES + WebSocket real-time notifications, immutable TPO audit logs, private S3 pre-signed uploads, and Razorpay Test-Mode recruiter payments.
- **Web (`frontend-web/`):** Next.js BFF proxy, server-guarded `TPO_ADMIN`, `STUDENT`, and `RECRUITER` dashboards, notification bell + WebSocket updates, private S3 upload panels, and recruiter/TPO payment management.
- **Mobile (`frontend-mobile/`):** Expo Router role-gated app with SecureStore tokens, real-time notifications, private S3 resume/offer access, and Expo SQLite offline cache + outbox synchronization.

### Local Setup & Verification Commands
- Backend: `npm --prefix backend install`, `npm --prefix backend run typecheck`, `npm --prefix backend run test:coverage`, `npm --prefix backend run build`
- Web: `npm --prefix frontend-web install`, `npm --prefix frontend-web run typecheck`, `npm --prefix frontend-web run test:coverage`, `npm --prefix frontend-web run build`
- Mobile: `npm --prefix frontend-mobile install`, `npm --prefix frontend-mobile run typecheck`, `npm --prefix frontend-mobile run test:coverage`
