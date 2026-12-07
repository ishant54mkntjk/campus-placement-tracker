# Phase 7 — Private S3 File Uploads & Razorpay Test-Mode Payments

## Overview
Phase 7 delivered private S3 pre-signed file uploads (`resumes`, `offers`, `documents`) and Razorpay Test-Mode (`rzp_test_*`) recruiter placement-drive participation payments across backend Lambda handlers, DynamoDB single-table persistence, SAM infrastructure, Next.js Web dashboards, Expo Mobile document cards, Postman documentation, and automated unit/security/UI tests.

## Architecture & Security Guarantees
1. **Private S3 Uploads (`backend/src/functions/uploads/handler.ts`, `backend/src/services/uploads-service.ts`, `backend/src/repositories/upload-repository.ts`):**
   - Private S3 bucket (`PublicAccessBlockConfiguration` blocks all public ACLs/policies).
   - Server-generated unpredictable keys (`institutions/<institutionId>/users/<userId>/<category>/upl_<uuid>.<ext>`); client-supplied S3 keys are never accepted.
   - Strict validation on `POST /v1/uploads/intent`: allowed categories (`resumes`, `offers`, `documents`), allowed extensions/MIME (`PDF`, `JPG/JPEG`, `PNG`), and max size `5 MB` (`5242880` bytes).
   - Two-step verification: `PENDING` upload items carry a DynamoDB TTL for automatic cleanup if abandoned; `POST /v1/uploads/{uploadId}/complete` runs `HeadObjectCommand` to verify actual object existence, content type, and size before promoting to `COMPLETED` and clearing TTL.
   - `GET /v1/uploads/{uploadId}/download` enforces owner or same-institution `TPO_ADMIN` access and issues short-lived 300s pre-signed GET URLs.
2. **Razorpay Test-Mode Payments (`backend/src/integrations/razorpay/client.ts`, `backend/src/services/payments-service.ts`, `backend/src/repositories/payment-repository.ts`, `backend/src/functions/payments/handler.ts`):**
   - **Student applications remain 100% free:** `STUDENT` access to all `/v1/payments*` endpoints is rejected with `403 FORBIDDEN`.
   - **Test Mode Enforcement:** `razorpay/client.ts` rejects any live key (`rzp_live_*`) and requires `rzp_test_*`.
   - **Order Lock & Idempotency:** `createPendingPaymentWithOrderLock` atomically prevents duplicate active orders per `(driveId, recruiterUserId)` and records state transitions (`PENDING -> SUCCESSFUL | FAILED`, `SUCCESSFUL -> REFUNDED`) in `PAYMENT_TRANSITIONS`.
   - **Cryptographic Verification:** Payment verification (`POST /v1/payments/verify`) and webhook processing (`POST /v1/payments/webhook`) validate HMAC-SHA256 signatures using `crypto.timingSafeEqual`. Webhook event deduplication prevents replay/duplicate transitions.
   - **TPO-Only Refunds:** `POST /v1/payments/{paymentId}/refund` is restricted to same-institution `TPO_ADMIN` and emits `AUDIT` + in-app notifications.

## Verification Results (Latest Runs)
- **Backend:**
  - `npm --prefix backend run format:check` -> passed
  - `npm --prefix backend run typecheck` -> passed
  - `npm --prefix backend run test:coverage` -> **32 test files passed, 105 tests passed** (`77.93%` Stmts, `61.17%` Branch, `88.57%` Funcs, `78.13%` Lines)
  - `npm --prefix backend run build` -> all 12 Lambda ESM bundles built cleanly (`applications`, `audit`, `auth`, `drives`, `health`, `interviews`, `notifications`, `offers`, `payments`, `realtime`, `uploads`, `users`)
- **Infrastructure & Schemas:**
  - `sam validate --template infra/sam_template_prod.json --region ap-south-1` -> valid SAM template
  - `JSON.parse` validation -> `infra/sam_template_prod.json`, `postman/Campus-Placement-API.postman_collection.json`, `postman/Campus-Placement-Environment.example.json` all valid JSON
- **Web (`frontend-web`):**
  - `format`, `typecheck`, `lint` -> passed
  - `vitest run --coverage` -> **9 test files passed, 18 tests passed**
  - `npm run build` (`next build --webpack`) -> production build succeeded (16 routes)
- **Mobile (`frontend-mobile`):**
  - `format`, `typecheck`, `lint` -> passed
  - `jest --coverage` -> **6 test suites passed, 11 tests passed**

## Viva Q&A
1. **Why use a two-step `/v1/uploads/intent` + `/v1/uploads/{uploadId}/complete` flow instead of sending multipart uploads through API Gateway/Lambda?**
   - Binary uploads through Lambda waste compute memory and hit API Gateway payload limits (~10 MB). Short-lived pre-signed S3 PUT URLs let clients upload directly to private S3, while `/complete` verifies actual object size/MIME via `HeadObjectCommand` before marking metadata active.
2. **How are abandoned or incomplete file uploads cleaned up without a cron Lambda?**
   - `PENDING` upload records in DynamoDB are created with a `ttlEpochSeconds` attribute (2 hours). Once `HeadObjectCommand` succeeds on `/complete`, TTL is removed; otherwise DynamoDB automatically expires stale `PENDING` records.
3. **How does the system guarantee students are never charged for applications?**
   - Student application routes (`POST /v1/drives/{driveId}/applications`) have zero payment dependencies, and all `/v1/payments*` service methods explicitly reject `STUDENT` callers with `403 FORBIDDEN`.
4. **How are duplicate payment orders and duplicate Razorpay webhooks prevented?**
   - `createPendingPaymentWithOrderLock` writes an atomic DynamoDB `PAYORDERLOCK#<driveId>#<recruiterId>` guard inside a `TransactWriteCommand`, and webhook handling checks an idempotency record plus strict `PAYMENT_TRANSITIONS` (`PENDING -> SUCCESSFUL | FAILED`, `SUCCESSFUL -> REFUNDED`) so replays return `{ processed: true, idempotentReplay: true }` without mutating state twice.
5. **Why is `POST /v1/payments/webhook` configured with `Auth: { Authorizer: NONE }` in SAM, and how is it secured?**
   - Razorpay servers cannot obtain Cognito user JWTs. Instead, the handler reads `x-razorpay-signature` and verifies the raw request body HMAC-SHA256 digest against `RAZORPAY_WEBHOOK_SECRET` using constant-time `timingSafeEqual`.
