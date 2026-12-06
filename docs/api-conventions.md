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
