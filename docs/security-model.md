# Security Model

Verify Cognito JWT signature/issuer/audience/expiry. Enforce roles and ownership in Lambda. Rate-limit OTP and sensitive operations. Validate all inputs with Zod. Render untrusted text safely. Keep S3 private with short-lived pre-signed URLs; validate size <=5 MB, allowed PDF/JPG/PNG and file signature. Verify Razorpay signatures/webhooks and idempotency. Redact logs. Test privilege escalation, IDOR, XSS, injection-like payloads, rate limits, file validation and webhook replay.
