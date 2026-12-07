# Final Submission Checklist — Campus Placement Tracker SaaS

- **Last Verified:** 2026-12-07 (Backend 34/34 files 115/115 tests; Web 9/9 files 19/19 tests; Mobile 7/7 suites 14/14 tests; Playwright Live E2E 3/3 passed against Vercel + AWS)
- **AWS Region:** `ap-south-1` (Mumbai)

## 1. Mandatory Submission Deliverables

| Deliverable | Required Result | Current Status | Verified URL / Artifact & Notes |
|---|---|---|---|
| **Hosted Web Link** | Public working Vercel HTTPS URL + AWS backend | **PASS** | Web: `https://campus-placement-tracker-six.vercel.app` (`/` `/login` `/register` `/verify-otp` -> `200 OK`, `/api/auth/me` -> `401`, Playwright Live E2E `3/3 passed`). AWS Backend: `https://e0puwosoda.execute-api.ap-south-1.amazonaws.com/dev` (`/v1/health` -> `200 OK`, Cognito `ap-south-1_ECmaqQbYx`, WebSocket `wss://6ynfa36kbe.execute-api.ap-south-1.amazonaws.com/dev`). |
| **APK Link** | Actual Android APK in Google Drive, anyone-with-link access | **BLOCKED (Google Drive upload pending) / PASS (APK Built)** | Built & verified APK (`com.campusplacement.tracker` v`0.1.0`, `96.32 MB`, `PK` valid ZIP/APK) at `https://expo.dev/artifacts/eas/x9RocFgXFmQeBcMo_yZ4sWpkS_Uf2mJ5GnjQ5uEQniE.apk` (EAS build `9b2e30fc-ec31-4b74-9653-2da37f20e427`). Local file: `C:\Users\acer\Downloads\campus-placement-tracker.apk`. Device `adb` install and Drive **Anyone with the link** upload pending user action. |
| **GitHub Repo** | Public repository with latest code on `main`, no secrets | **PASS** | `https://github.com/ishant54mkntjk/campus-placement-tracker` — Verified HTTP `200` via anonymous request; `.env.example` has placeholders only; zero tracked secret files. |
| **3-Min Demo Video** | Public Loom or YouTube video | **BLOCKED** | Awaits owner OTP login confirmation, Drive APK upload, and screen recording/public upload following `docs/demo-video-script.md`. |
| **Postman Collection** | Public collection with all APIs and deployed URLs | **PASS (GitHub Raw JSON) / BLOCKED (Postman Cloud Share)** | GitHub-hosted raw links verified HTTP `200`: `https://raw.githubusercontent.com/ishant54mkntjk/campus-placement-tracker/main/postman/Campus-Placement-API.postman_collection.json` and `Campus-Placement-Environment.example.json` (`44` requests, live AWS URLs, zero secrets). Postman Cloud public workspace share link requires owner Postman login. |

## 2. Live End-to-End & External Blockers

1. **Live Cognito OTP Confirmation:** Both Gmail identities are verified in Amazon SES `ap-south-1` (`VerificationStatus: SUCCESS`), and SES telemetry shows `7` `DeliveryAttempts` with `0` bounces/rejects, **but** all 3 Cognito users remain `UNCONFIRMED` awaiting manual 6-digit OTP entry from the owner's email inbox. Live authenticated E2E journeys (drive apply, S3 upload/download, and offer response) cannot run without a confirmed account's OTP.
2. **Razorpay Test-Mode Secret (`PaymentsFunction`):** `RAZORPAY_KEY_ID` is in Test Mode (`rzp_test_*`), while `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` are still deployment placeholders. Set the real Razorpay Test-Mode `Key Secret` and `Webhook Secret` before testing live Razorpay order creation.

## 2. Deployed AWS Backend Resources (`ap-south-1`, Stack: `campus-placement-tracker`)

- **HTTP API URL:** `https://e0puwosoda.execute-api.ap-south-1.amazonaws.com/dev` (`/v1/health` -> `200 OK`)
- **WebSocket API URL:** `wss://6ynfa36kbe.execute-api.ap-south-1.amazonaws.com/dev`
- **Cognito User Pool:** `ap-south-1_ECmaqQbYx` (App Client: `44pc5l5mpspsmjeanibf09abm8`)
- **DynamoDB Single Table:** `campus-placement-dev` (`PAY_PER_REQUEST`, PITR disabled in `dev`)
- **Private S3 Bucket:** `campus-placement-docs-dev-754767887425-ap-south-1` (all 4 PublicAccessBlock flags `true`)
- **Lambdas:** 12 `nodejs22.x` (`arm64`) functions (`Health`, `Auth`, `Users`, `Drives`, `Applications`, `Interviews`, `Offers`, `Notifications`, `Realtime`, `Audit`, `Uploads`, `Payments`)
- **SES Identity (`ap-south-1`):** `ishant3010y@gmail.com` (`VerificationStatus: Success`)

## 3. Exact Remaining User Actions (One Step at a Time)

1. **Vercel Login (Next Step):** Run `npx vercel login` in your terminal and complete browser authentication so I can deploy `frontend-web/` with the live AWS env vars.
2. **EAS Login:** Run `npx eas-cli login` so I can build the preview Android APK (`com.campusplacement.tracker`).
3. **Upload APK to Google Drive:** Download the built `.apk` from EAS, upload to Google Drive, and set sharing to **Anyone with the link**.
4. **Publish Postman & 3-Min Demo Video:** Import `postman/Campus-Placement-API.postman_collection.json` into Postman and publish a public link; record and publish the 3-minute **PUBLIC** video following `docs/demo-video-script.md`.
