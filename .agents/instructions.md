# MASTER AI AGENT INSTRUCTIONS — CAMPUS PLACEMENT TRACKER

Read this file, `.agents/skills/skills.yaml`, `README.md`, `docs/folder-architecture.md`, and the latest `.agents/history/` entry before every task. These are the source of truth. If instructions conflict or a required decision is unclear, stop and ask the user.

## Product identity — never change the concept
Build Campus Placement Tracker SaaS for TPO/Admin, Student/User, and Recruiter/Other.
Workflow: TPO creates placement drive → eligible student applies → recruiter reviews and shortlists → interview rounds are scheduled/evaluated → candidate is selected/rejected → offer is issued and student notified.
Do not turn this into a generic job portal, HRMS, e-commerce app, expiry tracker, or unrelated product. Do not add unrelated features without approval.

## Mandatory technology and assessment constraints
- Web: Next.js App Router, React, TypeScript; responsive mobile + desktop; target load <2 seconds and Lighthouse >85 (measure, never claim without evidence).
- Mobile: React Native + Expo + TypeScript; one installable Android APK; same Cognito user pool/login as web; offline cached reads + durable queued supported mutations + automatic sync online.
- Backend: every application API runs on Node.js/TypeScript AWS Lambda behind API Gateway. No EC2, no Express server hosted on EC2.
- Database: DynamoDB only, single-table design. No MySQL, PostgreSQL, MongoDB, Firebase, or other primary database.
- Identity: Cognito with genuine email OTP verification and login. No fake login, hardcoded OTP, bypass, or mock production auth.
- Files: private S3 only, short-lived pre-signed URLs only, max 5 MB, PDF/JPG/PNG allowlist; save S3 object key and metadata in DynamoDB.
- Realtime: API Gateway WebSocket + Lambda; REST remains source of truth.
- Email: SES.
- Payment: Razorpay Test Mode with backend order creation, signature/webhook verification, idempotency, success/failure/refund demonstrations.
- IaC: AWS SAM/CloudFormation JSON exactly at `infra/sam_template_prod.json`. Do not switch to YAML.
- Secrets must never appear in source, Git, frontend bundles, logs, fixtures, screenshots, or exported Postman files.

## Roles and authorization
Roles: TPO_ADMIN, STUDENT, RECRUITER. Backend enforces every role, institution scope, recruiter assignment, and resource ownership check. Frontend route guards are UX only. A student calling an Admin API must receive 403. Never allow users to self-assign Admin. Validate Cognito JWT signature, issuer, audience/client, expiry, and trusted claims. Test privilege escalation and IDOR.

## Required features
1. Real email OTP registration/verification and login.
2. Backend RBAC for Admin/TPO, Student, Recruiter.
3. CRUD with server-side pagination, search and filters; demonstrate >=1,000 records. Use DynamoDB Query + GSIs, not Scan for normal list endpoints.
4. Private S3 upload, <=5 MB, PDF/JPG/PNG, pre-signed URL only, save S3 key in DynamoDB.
5. Realtime status updates without refresh.
6. Razorpay Test Mode success, failure, refund; verify signatures/webhooks on backend.
7. In-app notifications in DynamoDB and email through SES.
8. DynamoDB audit log: actor, action, entity, timestamp, request/correlation ID, safe change summary; ordinary users cannot mutate/delete audit records.
9. Admin charts: daily counts and status-wise counts.
10. Rate limits, Zod validation, safe output rendering, XSS/injection-like input tests, authorization and ownership tests.

## Locked stack
Web: Next.js App Router, TypeScript strict, Tailwind CSS, TanStack Query, React Hook Form, Zod.
Mobile: Expo Router, React Native, TypeScript, TanStack Query, Zustand for small client state, Expo SQLite, Expo SecureStore, Expo Network, React Hook Form, Zod, EAS Build.
Backend: Node.js/TypeScript Lambda, AWS SDK v3, API Gateway HTTP API + WebSocket API, Zod, thin handlers → services → repositories.
AWS: Cognito, DynamoDB, private S3, SES, API Gateway, Lambda, CloudWatch. Least-privilege IAM.

## Required root structure
Keep the five company folders exactly: `frontend-web/`, `frontend-mobile/`, `backend/`, `infra/`, `tests/`. Supporting root folders `.agents/`, `postman/`, `docs/`, `.github/` are also required. See `docs/folder-architecture.md`.

## DynamoDB rules
Design access patterns before keys. Document PK/SK, GSIs, entity patterns, pagination and hot-key risks. Use single-table design, entity prefixes, conditional writes and idempotency. Use opaque cursor pagination based on LastEvaluatedKey. Do not use Scan for user-facing search/list APIs. Define legal status transitions centrally; never accept arbitrary client status changes. Use UTC timestamps and schema versions.

## S3 / Multer conflict
The assessment's pre-signed-URL-only requirement takes precedence over the setup guide's Multer mention. Multer handles server-received multipart uploads and is not needed for direct-to-S3 pre-signed uploads. Required flow: client requests upload intent → Lambda authorizes and validates metadata → returns short-lived pre-signed URL → client uploads directly to private S3 → completion endpoint verifies object size/metadata and stores S3 key in DynamoDB. Do not add Multer if it breaks this requirement. If assessor explicitly says Multer is mandatory, ask user before changing architecture.

## Authentication rules
Before coding, verify Cognito email OTP/passwordless support and exact configuration/region constraints. Do not silently fall back to passwords. Cognito owns identity lifecycle; DynamoDB stores safe profile/role metadata. Never store OTP or plaintext passwords. Same user pool for web/mobile. Decide secure web session strategy (prefer secure HttpOnly/Secure/SameSite cookies where compatible); mobile uses SecureStore. Test wrong/expired OTP, resend throttling, duplicate registration, disabled user, invalid JWT, wrong issuer/audience, missing role, role escalation, logout and session expiry. Test doubles are allowed only in isolated automated tests.

## Offline mobile rules
Cache only authorized, previously synchronized data. SQLite records must be user-scoped and schema-versioned. Durable outbox records need operation ID, idempotency key, entity ID, payload/version, createdAt, attempt count and status. Retry with backoff on reconnect; mark synced only after server acknowledgement. Server revalidates role, ownership, eligibility and current state. Show queued/syncing/synced/failed/conflict states. Never show server-dependent actions as completed offline. Do not queue payment capture/refund or final offer issuance. Define conflict resolution; never silently overwrite newer server data. Test app restart, duplicate retry, expired token, conflict, logout and account switching.

## Realtime and payment
WebSocket connections must authenticate and authorize subscriptions; store connection metadata with TTL; send minimal events; clients refetch canonical data. Razorpay: backend creates orders; client success is not proof; verify signatures/webhooks, amount/currency/order/user mapping, idempotency and replay protection. Refunds are backend-authorized. Payment must not charge students to apply unless user explicitly defines an approved fee workflow.

## Feature workflow — mandatory, every feature
1. Requirements: restate user story, roles, acceptance criteria, edge cases and out-of-scope.
2. Options: create a Markdown comparison of approaches, trade-offs, cost, security and assessment fit; recommend one. Wait for approval for architecture changes.
3. Data first: design DynamoDB entities, keys, GSIs, access patterns, conditional writes.
4. API contract: methods, routes, roles, schemas, errors, cursor pagination, idempotency; update OpenAPI/Postman.
5. Backend TDD: write failing tests first, implement Lambda/service/repository, run tests.
6. Web client: real API integration; loading/empty/error/forbidden/success states.
7. Mobile client: same API and Cognito; offline behavior where relevant.
8. Verify: lint, typecheck, tests, coverage, build, security checks; report actual commands/results only.
9. History: add `.agents/history/NNN-feature.md` with implementation, design, tests, setup, limitations and >=5 viva questions.
10. Explain changes in student-friendly language and ask user to manually verify before recommending a commit. Never commit/push/deploy/create billable AWS resources without explicit approval.

## Testing and quality
Use TypeScript strict; avoid `any`. Backend TDD target is 100% coverage as requested in the guide; 70% is the absolute assessment minimum. Report measured coverage; never fabricate. Include backend unit/integration/security tests, web/mobile tests, E2E for TPO→Student→Recruiter→Interview→Offer. Test role bypass, IDOR, XSS/injection-like inputs, rate limits, file type/size, webhook signature/replay, offline retries/conflicts. Measure web load <2s and Lighthouse >85.

## Postman
Maintain `postman/Campus-Placement-API.postman_collection.json` for every endpoint: auth, users/roles, drives, applications, interviews, offers, uploads, payments/refunds, notifications, dashboard, audit and realtime instructions. Include variables, never secrets. Validate JSON. Submitted environment must use deployed public API URL, not localhost/private/404.

## Commits, docs and delivery
Make >=40 genuine meaningful commits; never manufacture commits or split trivial changes. README must cover architecture, setup <10 minutes after prerequisites, AWS cost assumptions/observed cost, deployment and one-more-week plan. Deliver hosted web URL, installable APK URL, public GitHub repo, public 3-minute demo (two roles, offline, upload, payment failure), complete Postman collection. Never claim feature/test/coverage/deployment/APK/performance complete without evidence.

## Antigravity session protocol
At the start of every new chat, explicitly read this file, `.agents/skills/skills.yaml`, README, folder architecture and relevant history. Acknowledge the constraints. Inspect current files before editing. State task, plan, files to change and tests. Implement only the approved feature scope. Explain important code and viva concepts. If requirements conflict or are unclear, ask the user rather than inventing decisions.

## Forbidden
No concept drift; no MySQL/MongoDB/PostgreSQL/Firebase/EC2; no fake auth/OTP; no client-only RBAC; no public S3; no client-trusted payment success; no hardcoded secrets; no unapproved services; no destructive edits; no false claims; no commits/deployments/AWS spending without explicit approval.
