# Final Submission Checklist — Campus Placement Tracker SaaS

- **Last Verified:** 2026-12-07
- **AWS Region:** `ap-south-1` (Mumbai)

## 1. Mandatory Submission Deliverables

| Deliverable | Required Result | Current Status | Verified URL / Artifact & Notes |
|---|---|---|---|
| **Hosted Web Link** | Public working Vercel HTTPS URL + AWS backend | **BLOCKED** | Blocked on valid AWS credentials (`InvalidClientTokenId`) for SAM deployment and interactive Vercel CLI login (`vercel` not installed/authenticated). |
| **APK Link** | Actual Android APK in Google Drive, anyone-with-link access | **BLOCKED** | Blocked on deployed AWS `HttpApiUrl` / `WebSocketUrl` / Cognito IDs, interactive `eas login` (`eas-cli` not installed), and authenticated Google Drive upload. |
| **GitHub Repo** | Public repository with latest code on `main`, no secrets | **PASS** | `https://github.com/ishant54mkntjk/campus-placement-tracker` — Verified HTTP `200` via anonymous request; `.env.example` has placeholders only; zero tracked secret files. |
| **3-Min Demo Video** | Public Loom or YouTube video | **BLOCKED** | Requires live deployed Web + Android APK and manual screen recording/upload by the user. Recording script ready at `docs/demo-video-script.md`. |
| **Postman Collection** | Public collection with all APIs and deployed URLs | **BLOCKED** | Collection `postman/Campus-Placement-API.postman_collection.json` is complete and JSON-valid, but requires live deployed `baseUrl`/`wsUrl` and public Postman workspace sharing by the user. |

## 2. Exact Blockers Found During Phase 11

1. **AWS Credentials Invalid (`InvalidClientTokenId`):** `aws sts get-caller-identity` failed, blocking `sam build` + `sam deploy` (`infra/sam_template_prod.json`), SES identity verification check, `bootstrap-tpo-admin.ts`, `/v1/health` verification, and live Playwright E2E tests.
2. **Vercel CLI Not Installed / Authenticated:** `vercel` CLI was not found on `PATH`.
3. **Expo EAS CLI Not Installed / Authenticated:** `eas` CLI was not found on `PATH`, and `npx eas build -p android --profile preview` requires live AWS outputs + Expo account login.
4. **Google Drive & Loom/YouTube:** Requires user authentication for APK upload (with anyone-with-link sharing) and public 3-minute demo video recording.

## 3. Exact User Actions Required to Unblock & Complete Submission

1. **Authenticate AWS CLI & Verify Prerequisites (`ap-south-1`):**
   - Run `aws configure` (or `aws sso login`) with valid IAM credentials, confirm `aws sts get-caller-identity`, verify an SES sender identity in `ap-south-1`, and prepare `CursorHmacSecret` + Razorpay Test-Mode secrets (`rzp_test_*`).
2. **Deploy AWS SAM Backend:**
   - Follow `docs/deployment-preparation.md` Section 7 (`sam build --template-file infra/sam_template_prod.json` -> `sam deploy --guided --stack-name campus-placement-dev --region ap-south-1 --capabilities CAPABILITY_IAM`), then bootstrap `TPO_ADMIN`.
3. **Deploy Web on Vercel (`frontend-web/`):**
   - Run `npx vercel login` and `npx vercel --prod` from `frontend-web/` with the SAM output env vars, then update SAM `AllowedCorsOrigins` if needed.
4. **Build & Upload Android APK (`frontend-mobile/`):**
   - Set `EXPO_PUBLIC_*` env vars, run `npx eas-cli login` and `npx eas-cli build -p android --profile preview` inside `frontend-mobile/`, download the `.apk`, upload it to Google Drive, and set sharing to **Anyone with the link**.
5. **Publish Postman & 3-Min Demo Video:**
   - Import `postman/Campus-Placement-API.postman_collection.json` into Postman, set `baseUrl` and `wsUrl` to the deployed AWS outputs (never `localhost`), and publish a public Postman link.
   - Record the 3-minute walkthrough following `docs/demo-video-script.md` and publish as **PUBLIC** on Loom or YouTube.
