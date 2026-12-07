# Phase 8 — Mobile Offline Support & MVP Integration

## Overview
Phase 8 implemented Expo SQLite offline caching and durable outbox synchronization in `frontend-mobile`, added `Idempotency-Key` support to `withdrawApplication` on the backend so all queued student actions are idempotent end-to-end, and completed the final MVP integration review across all phases.

## Mobile Offline Architecture
1. **Local SQLite Store (`frontend-mobile/src/offline/sqlite-store.ts`):**
   - Persists `cached_users`, `cached_drives`, `cached_applications`, and `offline_outbox` in `campus_placement_offline.db` via `expo-sqlite`.
   - Enforces `(userId, institutionId)` scoping on all cache reads/writes and outbox queries.
   - Allows queueing ONLY `'APPLY_DRIVE'` and `'WITHDRAW_APPLICATION'` (`assertSupportedOfflineOperation` throws on payments, refunds, or offer issuance).
   - Generates unique `opId` / `idempotencyKey` per queued item and deduplicates active entries for the same `(userId, institutionId, opType, targetId)`.
2. **Sync Engine & Connectivity Hook (`frontend-mobile/src/offline/sync-engine.ts`, `frontend-mobile/src/offline/use-offline-sync.ts`):**
   - Detects network state changes via `expo-network` and triggers `syncOfflineOutbox` on reconnect.
   - Bounded exponential backoff (`Math.min(60000, 1000 * 2 ** attemptCount)`, max 5 retries).
   - Pauses sync on HTTP `401` (`PAUSED_AUTH`) until reauthentication.
   - Retains HTTP `409` conflicts (`CONFLICT`) with clear error details without complex merge logic.
   - Refreshes cached drives and applications from server after successful syncs.
3. **Backend Idempotency (`backend/src/functions/applications/handler.ts`, `backend/src/services/applications-service.ts`):**
   - Both `applyToDrive` (`APPLY_DRIVE`) and `withdrawApplication` (`WITHDRAW_APPLICATION`) process `Idempotency-Key` atomically using `beginIdempotentOperation` and `completeIdempotentOperation`.

## Final MVP Integration Checklist
1. `TPO_ADMIN` manages placement drives and users (`TpoDrivesPanel`, `UserManagementPanel`, `POST/GET/PATCH /v1/drives*`, `/v1/users*`) — verified.
2. `STUDENT` registers/logs in via Cognito Email OTP, views drives with eligibility, and applies (`applyToDrive` with `Idempotency-Key`) — verified.
3. `RECRUITER` accesses assigned drive applicants and reviews applications — verified.
4. Shortlisting, interview scheduling/evaluation, and offers work end-to-end — verified.
5. In-app notifications, SES transactional emails, WebSocket delivery, and immutable `TPO_ADMIN` audit logs work — verified.
6. Private S3 pre-signed uploads/downloads (`PDF`, `JPG/JPEG`, `PNG` <= 5 MB) work across web & mobile — verified.
7. Recruiter placement-drive Razorpay Test-Mode payments (`rzp_test_*`), signature verification, idempotent webhooks, and `TPO_ADMIN` refunds work — verified.
8. Student applications remain 100% free (`STUDENT` blocked `403` on `/v1/payments*`) — verified.
9. Mobile essential offline SQLite cache and outbox synchronization work — verified.
10. Role and institution isolation remain enforced server-side — verified.

## Observed Verification Results (Latest Runs)
- **Backend:**
  - `format` & `typecheck` passed
  - `vitest run --coverage`: **33 test files passed, 106 tests passed** (`application-withdraw-idempotency.test.ts` + all Phase 0–7 suites)
  - `npm --prefix backend run build`: all 12 Lambda ESM bundles built cleanly
- **Mobile (`frontend-mobile`):**
  - `format`, `typecheck`, `lint` passed
  - `jest --coverage`: **7 test suites passed, 14 tests passed** (`sqlite-store.ts` `90.56%` Stmts, `sync-engine.ts` `77.08%` Stmts)
- **Web (`frontend-web`):**
  - `format`, `typecheck`, `lint`, `vitest run --coverage` (**9 test files passed, 18 tests passed**), and `npm run build` (`next build --webpack`, 16 routes) passed cleanly on the unchanged web codebase from Phase 7.

## Viva Q&A
1. **Why restrict offline queueing to `APPLY_DRIVE` and `WITHDRAW_APPLICATION`?**
   - Financial transactions (payments, refunds) and irreversible/external-party actions (offer issuance) require live server validation and third-party gateway/notification state, so blocking them from offline queueing prevents inconsistent financial or contractual state.
2. **How does the app avoid duplicate submissions during flaky reconnects?**
   - Each outbox record stores a deterministic `idempotencyKey` created at enqueue time. Every retry sends the exact same `Idempotency-Key` header, and the backend DynamoDB idempotency lock replays the original response if already completed.
3. **What happens when an auth token expires while offline items are pending?**
   - Receiving `401 Unauthorized` transitions the outbox item to `PAUSED_AUTH` and breaks the sync loop immediately so remaining items wait until the user reauthenticates rather than burning retry attempts.
