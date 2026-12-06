# Security Model

## Identity & Cognito `EMAIL_OTP` (`ap-south-1`)
- **User Pool:** Cognito `ESSENTIALS` tier (`UserPoolTier: "ESSENTIALS"`), email username/auto-verification, `Policies.SignInPolicy.AllowedFirstAuthFactors: ["PASSWORD", "EMAIL_OTP"]`. Backend/clients initiate `USER_AUTH` with `PREFERRED_CHALLENGE: "EMAIL_OTP"` and never use passwordless bypasses or hardcoded OTPs.
- **Mandatory SES Delivery:** Uses `EmailConfiguration.EmailSendingAccount: "DEVELOPER"` in both `dev` and `prod` (no `COGNITO_DEFAULT` fallback), bound to a verified SES identity ARN in `ap-south-1` (`SesVerifiedIdentityArn`).
- **Same-Account SES Permissions:** Cognito sends through the service-linked role `AWSServiceRoleForAmazonCognitoIdpEmailService` (trusting `email.cognito-idp.amazonaws.com`); the deploying IAM identity needs `iam:CreateServiceLinkedRole` if the SLR does not yet exist. No separate SES identity resource policy is required for same-account sending. While in the SES Sandbox, recipient test addresses must be verified in SES (`ap-south-1`).
- **Shared Public App Client:** `GenerateSecret: false` enables both Next.js SSR BFF (`/api/auth/*` -> `HttpOnly; Secure; SameSite=Lax` cookies; never `localStorage`) and Expo Mobile (`Expo SecureStore`) to share one pool and client.

## API Gateway + Lambda RBAC & Tenant Isolation
- **Edge Validation:** `CampusPlacementHttpApi` (`CognitoJwtAuthorizer`) validates JWT signature, issuer, audience, and expiry before invoking protected Lambdas.
- **Lambda Enforcement:** `auth-context.ts` checks `accountStatus === "ACTIVE"`, role membership (`TPO_ADMIN | STUDENT | RECRUITER`), institution scope (`institutionId`), and ownership/assignment (`requireSelfOrTpoAdmin`).

## Signed HMAC Cursor Security
- Cursors (`cursor.ts`) use Base64URL `<payload>.<HMAC-SHA256>` with `crypto.timingSafeEqual`, schema version (`v: 1`), expiration (`exp`), `idx` (expected index), and `pk` (expected partition key) to block tampering, cross-institution replay, wrong-index replay, and expired cursors.

## Private S3, Input Validation, Logging & Secrets
- **Private S3:** All 4 Public Access Block flags `true`, `AES256` SSE, explicit `AllowedCorsOrigins` (no `*`), short-lived pre-signed URLs (`300s`), `<= 5 MB`, `application/pdf | image/jpeg | image/png` allowlist, and sanitized `institutions/<instId>/users/<userId>/<category>/<docId>.<ext>` keys.
- **Least-Privilege IAM:** Scoped to `CampusPlacementTable` + `GSI1`/`GSI2` (no `Scan`) and `${PlacementDocumentsBucket.Arn}/institutions/*`.
- **Logs & Secrets:** `logger.ts` redacts `token`, `otp`, `authorization`, `cookie`, `secret`, `signature`, and `presigned` keys. Secrets live in runtime env / AWS Secrets Manager / SSM SecureString—never in Git or client bundles.
