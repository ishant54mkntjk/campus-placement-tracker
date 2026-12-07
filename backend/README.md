# Backend

Node.js + TypeScript Lambda behind API Gateway. DynamoDB single-table. Thin handlers → services → repositories. Zod validation and least-privilege IAM.

## Operator Bootstrap (`TPO_ADMIN`)

`scripts/bootstrap-tpo-admin.ts` provisions an initial institutional `TPO_ADMIN` safely and idempotently:

- **Required Environment Variables:** `AWS_REGION`, `DYNAMODB_TABLE_NAME`, `COGNITO_USER_POOL_ID`, `TPO_EMAIL`, `TPO_NAME`, and an explicit `TPO_INSTITUTION` (no default `inst_default` fallback).
- **Email Verification Security Note:** The script sets `email_verified=true` and `MessageAction: 'SUPPRESS'` for `EMAIL_OTP` login. Only run this CLI with an operator-authorized, trusted institutional `TPO_EMAIL`.
- **Safe Retries & Rollback:** Checks Cognito and DynamoDB before creating anything, refuses to overwrite or adopt mismatched accounts, and deletes the newly created Cognito user via `AdminDeleteUser` if the DynamoDB transaction fails.
