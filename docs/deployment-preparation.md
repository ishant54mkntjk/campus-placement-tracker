# Phase 10 — Deployment Preparation & Cost Review

> **Important:** This document is a pre-deployment preparation guide. **No AWS resources, domains, or builds have been deployed yet.** Do not run `sam deploy` or `eas build` until all prerequisites are configured and explicitly authorized.

## 1. Readiness Summary (Compared with Pre-Deployment Verification Report)

Based on `docs/pre-deployment-verification-report.md` (baseline `bd6479a` and verified report `24953b1`):

| Area | Status | Notes |
|---|---|---|
| **Backend Lambdas & Build** | **PASS** | All 12 Node.js 22 ARM64 Lambda bundles build cleanly (`34` test files / `113` tests passing, `77.98%` Stmts coverage). |
| **SAM Template (`infra/sam_template_prod.json`)** | **PASS** | `sam validate --template infra/sam_template_prod.json --region ap-south-1` passes. |
| **Web App (`frontend-web/`)** | **PASS** | `next build --webpack` compiles 16 routes cleanly (`9` test files / `18` tests passing). |
| **Mobile App (`frontend-mobile/`)** | **PASS** | `expo config` + `eas.json` valid (`7` test suites / `14` tests passing; SQLite offline sync tested). |
| **Live Deployment & E2E Tests** | **BLOCKED** | Blocked solely by missing live AWS account credentials, verified SES identity, Razorpay Test-Mode secrets, and deployed URLs. |

## 2. AWS Deployment Readiness Audit (`infra/sam_template_prod.json`)

- **AWS Region:** `ap-south-1` (Mumbai) — enforced in `SesVerifiedIdentityArn` pattern and `app.config.ts`.
- **Lambda Runtime:** `nodejs22.x` on `arm64`, 256 MB memory, 10s timeout (in `Globals.Function`).
- **API Gateway HTTP API & JWT Authorizer:** Configured with Cognito User Pool JWT issuer & audience validation; public routes (`POST /v1/auth/*` and `POST /v1/payments/webhook` with HMAC verification) explicitly marked.
- **Cognito `EMAIL_OTP` & SES:** `SignInPolicy.AllowedFirstAuthFactors` includes `["PASSWORD", "EMAIL_OTP"]` with `EmailConfiguration.EmailSendingAccount: "DEVELOPER"` bound to `SesVerifiedIdentityArn`.
  - *Configuration prerequisite:* Amazon SES starts in **Sandbox Mode** in `ap-south-1`. Either verify every test recipient email in SES or request SES Production Access before inviting external students/recruiters.
- **DynamoDB Single-Table:** `campus-placement-${AppEnv}` using `PAY_PER_REQUEST`, server-side encryption, TTL on `expiresAt`, and `PointInTimeRecoveryEnabled` conditional on `AppEnv == "prod"`.
- **Private S3 Bucket:** `PlacementDocumentsBucket` has all 4 `PublicAccessBlockConfiguration` flags set to `true`, explicit CORS from `AllowedCorsOrigins` (no `*`), and 5 MB / PDF-JPG-PNG enforcement in backend `uploads-service.ts`.
- **WebSocket API:** `CampusPlacementWebSocketApi` (`wss://`) with `$connect`, `$disconnect`, and `$default` routes.
- **Razorpay Test Mode:** `RazorpayKeyId` (`rzp_test_*`), `RazorpayKeySecret` (`NoEcho: true`), and `RazorpayWebhookSecret` (`NoEcho: true`) wired to `PaymentsFunction`. Live keys (`rzp_live_*`) are rejected at runtime.
- **Secrets Management:** `CursorHmacSecret`, `RazorpayKeySecret`, and `RazorpayWebhookSecret` must be stored in AWS SSM Parameter Store (`SecureString`) or Secrets Manager—never committed to Git or exposed in `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*`.

## 3. Missing Prerequisites & Required Accounts

1. **AWS Account & IAM CLI Profile:** IAM user/role with permissions for CloudFormation, SAM CLI, Lambda, API Gateway v2, DynamoDB, Cognito, S3, SES, CloudWatch Logs, and SSM/Secrets Manager in `ap-south-1`.
2. **Verified Amazon SES Identity (`ap-south-1`):** Verified email address or domain ARN (`SesVerifiedIdentityArn`) and sender header (`SesFromEmailHeader`).
3. **Razorpay Account (Test Mode Only):** Test-mode `Key Id` (`rzp_test_*`), `Key Secret`, and `Webhook Secret` from the Razorpay Dashboard.
4. **Web Hosting Account (Recommended: Vercel Free/Hobby):** Connects directly to GitHub for `frontend-web/`.
5. **Expo / EAS Account:** Free Expo account (`npx eas login`) for cloud Android APK builds (`preview` profile in `frontend-mobile/eas.json`).

## 4. Recommended Hosting Approach

- **Backend & Stateful AWS Services (`infra/` + `backend/`):** Deploy directly with **AWS SAM (`sam build` + `sam deploy`)** in `ap-south-1`.
- **Next.js Web App (`frontend-web/`):** Deploy on **Vercel** (root directory: `frontend-web`). Next.js App Router + `/api/auth/*` + `/api/proxy/[...path]` BFF routes work out of the box with zero framework changes, automatic HTTPS, and free hobby tier for demos. Set `AllowedCorsOrigins` in SAM to your Vercel URL (e.g., `https://your-app.vercel.app`).
- **Mobile Android App (`frontend-mobile/`):** Build an installable **Android APK** using **Expo EAS Build (`preview` profile)** defined in `frontend-mobile/eas.json`.

## 5. Estimated Monthly AWS Cost Review (Estimates Only — Not Official AWS Quotes)

All estimates assume `ap-south-1` on-demand pricing, DynamoDB `PAY_PER_REQUEST`, Node.js 22 ARM64 Lambdas (256 MB), and no NAT Gateways / VPCs / EC2 instances.

| Service | Low Usage / Assessment Demo<br>(~200 users, <10k req/mo) | Moderate Usage<br>(~2,000 users, ~150k req/mo) | Higher Usage<br>(~10,000 users, ~1M req/mo) | Primary Cost Driver |
|---|---|---|---|---|
| **AWS Lambda (12 functions)** | \$0.00 (Free Tier) | \$0.00 – \$1.50 | \$3.00 – \$8.00 | Requests + GB-seconds |
| **API Gateway (HTTP + WebSocket)** | \$0.00 – \$0.10 | \$0.25 – \$1.00 | \$1.50 – \$4.50 | HTTP requests + WS messages/minutes |
| **DynamoDB (`PAY_PER_REQUEST`)** | \$0.00 (Free Tier) | \$0.50 – \$2.50 | \$4.00 – \$15.00 | Write Request Units (WRUs) & PITR in `prod` |
| **Amazon Cognito (`EMAIL_OTP`)** | \$0.00 (MAU Free Tier) | \$0.00 (under 50k MAUs) | \$0.00 – \$10.00 | Monthly Active Users (MAUs) |
| **Amazon S3 (Private Bucket)** | \$0.00 – \$0.10 (<1 GB) | \$0.25 – \$1.00 (~5 GB) | \$1.50 – \$5.00 (~25 GB) | Storage GB + PUT/GET requests |
| **Amazon SES (Email OTP + Alerts)** | \$0.00 – \$0.10 | \$0.20 – \$1.00 | \$2.00 – \$6.00 | \$0.10 per 1,000 emails |
| **CloudWatch Logs & Artifacts** | \$0.00 – \$0.50 | \$1.00 – \$3.00 | \$4.00 – \$12.00 | Log ingestion & retention |
| **Estimated Monthly Total** | **~\$0.00 – \$1.00 / mo** | **~\$2.20 – \$10.00 / mo** | **~\$16.00 – \$60.50 / mo** | DynamoDB writes, CloudWatch logs, S3/SES volume |

*Note: Within the AWS 12-month Free Tier, an assessment demo stack typically stays under \$1/month if CloudWatch log retention is kept short and `AppEnv=dev` (PITR disabled) is used.*

## 6. Android APK Readiness (`frontend-mobile/`)

- **Android Package Identifier:** `com.campusplacement.tracker` (`frontend-mobile/app.config.ts`)
- **EAS Build Profiles (`frontend-mobile/eas.json`):**
  - `preview`: `distribution: "internal"`, `android.buildType: "apk"` (recommended for direct sideloading / assessment demo).
  - `production`: `android.buildType: "app-bundle"` (`.aab` for Google Play Store).
- **Required Expo Environment Variables (set via EAS secrets or `.env` before `eas build`):**
  - `EXPO_PUBLIC_API_BASE_URL` (SAM `HttpApiUrl` output)
  - `EXPO_PUBLIC_WS_URL` (SAM `WebSocketUrl` output)
  - `EXPO_PUBLIC_COGNITO_USER_POOL_ID` (SAM `CognitoUserPoolId` output)
  - `EXPO_PUBLIC_COGNITO_CLIENT_ID` (SAM `CognitoUserPoolClientId` output)
- **Exact APK Build Command (run inside `frontend-mobile/` after backend deployment):**
  - `npx eas build -p android --profile preview`
- **Install & Test Steps:** Download the `.apk` artifact from the EAS build URL onto an Android device (enable "Install unknown apps"), sign in with Cognito Email OTP, verify online drive/application/upload flows, enable Airplane Mode to test SQLite cached reads and queued `APPLY_DRIVE` / `WITHDRAW_APPLICATION` outbox actions, and disable Airplane Mode to confirm automatic sync.
- *Status note:* **No `.apk` file has been generated yet**; APK generation awaits deployed backend URLs.

## 7. Recommended Deployment Sequence (Do NOT Execute Until Authorized)

1. **Pre-flight Verify Local Code:**
   - `npm --prefix backend run build`
   - `sam validate --template infra/sam_template_prod.json --region ap-south-1`
2. **Configure Secrets in AWS SSM (`ap-south-1`) or Pass Securely During Deploy:**
   - Store `CursorHmacSecret` (>=16 random chars), `RazorpayKeySecret`, and `RazorpayWebhookSecret` (`rzp_test_*` keys only).
3. **Deploy Backend SAM Stack:**
   - `sam build --template-file infra/sam_template_prod.json`
   - `sam deploy --guided --stack-name campus-placement-dev --region ap-south-1 --capabilities CAPABILITY_IAM`
   - Record outputs: `HttpApiUrl`, `WebSocketUrl`, `CognitoUserPoolId`, `CognitoUserPoolClientId`, `DynamoDbTableName`, `DocumentsBucketName`.
4. **Bootstrap Initial `TPO_ADMIN` (Explicit Institution Required):**
   - `AWS_REGION=ap-south-1 DYNAMODB_TABLE_NAME=<tableName> COGNITO_USER_POOL_ID=<poolId> TPO_EMAIL=<trusted-tpo-email> TPO_NAME="Placement Officer" TPO_INSTITUTION=<inst_id> npx --prefix backend tsx backend/scripts/bootstrap-tpo-admin.ts`
5. **Deploy Web App (`frontend-web/` on Vercel):**
   - Set `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_WS_URL`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `API_BASE_URL`, `AWS_REGION=ap-south-1`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` in Vercel Project Settings and deploy.
   - Update SAM `AllowedCorsOrigins` with the deployed Vercel HTTPS URL if different from initial setup.
6. **Build Android APK (`frontend-mobile/`):**
   - Configure `EXPO_PUBLIC_*` env vars in EAS (`eas env:create` or `eas.json` / `.env`) and run `cd frontend-mobile && npx eas build -p android --profile preview`.
7. **Post-Deployment Smoke Tests:**
   - Verify `GET <HttpApiUrl>/v1/health` returns `200 OK`.
   - Import `postman/Campus-Placement-API.postman_collection.json` with deployed `baseUrl` and `wsUrl` and test TPO login, drive creation, student OTP signup/application, recruiter shortlist/interview/offer, S3 upload/download, and Razorpay Test-Mode order + webhook + refund.
   - Run Playwright E2E once live URLs and test accounts are provisioned.

## 8. Rollback & Cleanup Instructions

- **Web Rollback:** Promote the previous deployment in the Vercel dashboard (instant, zero downtime).
- **Backend / Infrastructure Rollback:** CloudFormation automatically rolls back failed `sam deploy` updates; to revert a live stack, redeploy the previous Git commit with `sam build && sam deploy`.
- **Full Teardown (Stop All Costs):**
  1. Empty the private S3 bucket (`aws s3 rm s3://<DocumentsBucketName> --recursive --region ap-south-1`).
  2. Delete the CloudFormation/SAM stack (`sam delete --stack-name campus-placement-dev --region ap-south-1`).
  3. Delete any manually created SSM parameters and Vercel project if no longer needed.
