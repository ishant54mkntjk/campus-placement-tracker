# Feature 006: Phase 6 — Notifications, SES Email, WebSocket Real-time Updates & Audit Logs

- Date: 2026-12-07
- Status: Implemented
- Related commits: `6be2386`, `d8bbcd3`, `0fb847e`, `a7377e4`, `642a2e2` (Unit 6 committing)

## User story and acceptance criteria

- **Story:** As a `TPO_ADMIN`, `STUDENT`, or `RECRUITER`, I want persistent in-app notifications with unread counts, transactional SES email delivery, real-time WebSocket updates, and immutable `TPO_ADMIN` audit logs across Web and Mobile.
- **Acceptance criteria:**
  1. Notification creation across placement events (`DRIVE_PUBLISHED`, `APPLICATION_SUBMITTED`, `APPLICATION_STATUS_UPDATED`, `INTERVIEW_SCHEDULED`, `INTERVIEW_EVALUATED`, `OFFER_ISSUED`, `OFFER_RESPONDED`, `ACCOUNT_STATUS_UPDATED`) stored in single-table `TIME#` + `UNREAD#` keys.
  2. `GET /v1/notifications`, `GET /v1/notifications/unread-count`, `PATCH /v1/notifications/{id}/read`, and `PATCH /v1/notifications/read-all` enforce user ownership, institution scope, signed cursor pagination, and transactional feed/unread consistency.
  3. SES integration (`ap-south-1`) uses sanitized HTML/text templates, idempotency keys (`SES_EMAIL`) to prevent duplicates, and catches SES errors without losing in-app notifications.
  4. API Gateway WebSocket (`$connect`, `$disconnect`, `$default`) authenticates Cognito JWTs, tracks TTL connections in DynamoDB (`WSCONN#<id>` / `GSI1`), pushes minimal `NOTIFICATION_CREATED` frames, and cleans up `GoneException` (`410`) stale connections.
  5. `GET /v1/audit` (`TPO_ADMIN` only) queries `GSI2` (institution), `GSI1` (`actorId`), or Base (`entityType` + `entityId`) with optional UTC date bounds, redacts sensitive strings, and blocks all mutations (`403`).
  6. Web (`NotificationBell` + `AuditActivityPanel`) and Mobile (`NotificationsPanel`) support live WebSocket reconnects and canonical REST refetch.

## Approaches considered

| Option | Advantages | Trade-offs |
|---|---|---|
| Persistent DynamoDB `TIME#`/`UNREAD#` + lightweight WebSocket hints + SES | Zero `FilterExpression` on unread counts, resilient to WS/SES outages | Clients refetch REST after WS hint |
| WebSocket-only notifications | Fewer REST reads | Drops notifications when offline or disconnected |

## Recommendation and rationale

Kept DynamoDB as the canonical source of truth while using API Gateway WebSocket strictly for real-time delivery hints and SES for non-blocking idempotent email notifications.

## DynamoDB design (entities, PK/SK, GSIs, access patterns, pagination)

- **Notifications (`INST#<inst>#USER#<uid>#NOTIFS`):** `SK = TIME#<iso>#NOTIF#<id>` (full feed) and `SK = UNREAD#<iso>#NOTIF#<id>` (unread index; `Select: COUNT` for badge, deleted atomically on mark-read).
- **WebSocket Connections (`WSCONN#<connId>` / `METADATA`):** `GSI1PK = INST#<inst>#USER#<uid>#WSCONNS`, `GSI1SK = CONN#<connId>`, `expiresAt` TTL.
- **Audit Logs (`INST#<inst>#AUDIT#<type>#<id>` / `TIME#<iso>#AUDIT#<id>`):** `GSI1` by `actorId`, `GSI2` institution-wide; read-only `GET /v1/audit`.

## API contract and authorization

Documented in [api-conventions.md](file:///c:/Users/acer/Downloads/campus-placement-tracker/docs/api-conventions.md) and [Campus-Placement-API.postman_collection.json](file:///c:/Users/acer/Downloads/campus-placement-tracker/postman/Campus-Placement-API.postman_collection.json).

## Backend implementation

- `backend/src/domain/notifications.ts`, `backend/src/validators/notifications.ts`
- `backend/src/repositories/{notification,ws,audit}-repository.ts`
- `backend/src/integrations/ses/client.ts`
- `backend/src/services/{notifications,email-notifications,realtime,audit}-service.ts`
- `backend/src/functions/{notifications,realtime,audit}/handler.ts`
- `infra/sam_template_prod.json`: `NotificationsFunction`, `CampusPlacementWebSocketApi`, `RealtimeFunction`, `AuditFunction`, `WebSocketUrl` output.

## Web implementation

- `frontend-web/src/features/notifications/{api.ts,components/NotificationBell.tsx}` mounted in `(dashboard)/{admin,student,recruiter}/layout.tsx`
- `frontend-web/src/features/audit/{api.ts,components/AuditActivityPanel.tsx}` mounted in `(dashboard)/admin/page.tsx`

## Mobile implementation

- `frontend-mobile/src/services/notifications-api.ts`, `frontend-mobile/src/components/NotificationsPanel.tsx` mounted in `app/{(tpo),(student),(recruiter)}/index.tsx`

## Tests and actual results (commands, output, coverage)

1. **Backend (`backend/` + `tests/backend/`):**
   - `npm run format:check`, `typecheck`, `lint`, `eslint tests/backend`: passed.
   - `npm run test:coverage`: **29 test files passed, 96/96 tests passed**; coverage **78.76% Stmts | 62.35% Branch | 88.67% Funcs | 78.87% Lines**.
   - `npm run build`: bundled all 10 Lambdas (`applications`, `audit`, `auth`, `drives`, `health`, `interviews`, `notifications`, `offers`, `realtime`, `users`).
   - `sam validate --template infra/sam_template_prod.json --region ap-south-1`: passed (`is a valid SAM Template`).
2. **Web (`frontend-web/`):**
   - `npm run format:check`, `typecheck`, `lint`: passed.
   - `npm run test:coverage`: **8 test files passed, 15/15 tests passed**; coverage **48.35% Stmts | 39.14% Branch | 45.45% Funcs | 49.86% Lines**.
   - `npm run build` (`next build --webpack`): exited `0`.
3. **Mobile (`frontend-mobile/`):**
   - `npm run format:check`, `typecheck`, `lint`: passed.
   - `npm run test:coverage`: **5 test suites passed, 10/10 tests passed**; coverage **52.33% Stmts | 39.66% Branch | 52.63% Funcs | 52.23% Lines**.

## Required external setup

- In Amazon SES (`ap-south-1`), verify `SES_FROM_EMAIL` (`SesVerifiedIdentityArn`); while in SES Sandbox mode, verify recipient addresses as well.
- Supply `NEXT_PUBLIC_WS_URL` / `EXPO_PUBLIC_WS_URL` (`WebSocketUrl` stack output) and `WEBSOCKET_MANAGEMENT_ENDPOINT` after deployment.

## Manual verification checklist

- [x] Verified all 6 Phase 6 commits, `git diff --cached --check`, test suites, builds, `sam validate`, and `origin/main` push.

## Known limitations / next steps

- Phase 7 covers full E2E verification, Lighthouse/performance checks, AWS SAM deployment, Web URL, APK, and demo video.

## Viva questions and answers

1. **Q: Why does DynamoDB store both `TIME#` and `UNREAD#` keys for notifications instead of using a boolean `FilterExpression`?**
   - **A:** `UNREAD#` lets `getUnreadNotificationCount` use `Select: 'COUNT'` and `unreadOnly=true` return exact page sizes without scanning read notifications or consuming extra RCU on filtered items.
2. **Q: What happens if Amazon SES fails or throttles when an application status changes?**
   - **A:** `sendTransactionalEmail` catches SES errors, logs a redacted warning, and returns `{ sent: false }`, so the persistent DynamoDB notification and API response succeed without data loss.
3. **Q: How does WebSocket delivery clean up disconnected clients that didn't trigger `$disconnect`?**
   - **A:** `deliverRealtimeNotificationHint` catches `GoneException` (HTTP `410`) from `PostToConnectionCommand` and deletes the stale `WSCONN#<connectionId>` item from DynamoDB, backed by TTL `expiresAt`.
4. **Q: How are ordinary users prevented from modifying or reading audit logs?**
   - **A:** `GET /v1/audit` requires `TPO_ADMIN` (`requireRole(actor, ['TPO_ADMIN'])`) scoped to `actor.institutionId`, and `backend/src/functions/audit/handler.ts` rejects every non-`GET` HTTP method with `403 ForbiddenError`.
5. **Q: Why does `NotificationBell` refetch `/v1/notifications` when a WebSocket frame arrives instead of trusting the WebSocket payload directly?**
   - **A:** REST APIs backed by DynamoDB remain the single source of truth; WebSocket only delivers minimal `NOTIFICATION_CREATED` hints so missed frames or reconnects never leave stale client state.
