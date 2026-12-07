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
