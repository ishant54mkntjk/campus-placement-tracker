# Final Submission Checklist — Campus Placement Tracker SaaS

**Last Verified:** 2026-12-07 (Final Pre-Submission Pass: Backend 34/34 files 115/115 tests; Web 9/9 files 19/19 tests; Mobile 7/7 suites 14/14 tests; Live AWS `/v1/health` `200` + Vercel `/` `/login` `/register` `/verify-otp` `200`)
- **AWS Region:** `ap-south-1` (Mumbai)

## 1. Mandatory Submission Deliverables

| Deliverable | Required Result | Current Status | Verified URL / Artifact & Notes |
|---|---|---|---|
| **Hosted Web Link** | Public working Vercel HTTPS URL + AWS backend | **PASS** | Web: `https://campus-placement-tracker-six.vercel.app` (`/` & `/login` -> `200 OK`, `/api/auth/me` -> `401`, API Gateway & S3 CORS configured). AWS Backend: `https://e0puwosoda.execute-api.ap-south-1.amazonaws.com/dev` (`/v1/health` -> `200 OK`, Cognito `ap-south-1_ECmaqQbYx`, WebSocket `wss://6ynfa36kbe.execute-api.ap-south-1.amazonaws.com/dev`). |
| **APK Link** | Actual Android APK in Google Drive, anyone-with-link access | **BLOCKED (Google Drive upload pending) / PASS (APK Built)** | Built & verified APK (`com.campusplacement.tracker`, `96.32 MB`, `PK` valid archive) at `https://expo.dev/artifacts/eas/x9RocFgXFmQeBcMo_yZ4sWpkS_Uf2mJ5GnjQ5uEQniE.apk` (EAS build `9b2e30fc-ec31-4b74-9653-2da37f20e427`). Downloaded locally to `C:\Users\acer\Downloads\campus-placement-tracker.apk`. Upload to Google Drive with **Anyone with the link** sharing to complete this deliverable. |
| **GitHub Repo** | Public repository with latest code on `main`, no secrets | **PASS** | `https://github.com/ishant54mkntjk/campus-placement-tracker` — Verified HTTP `200` via anonymous request; `.env.example` has placeholders only; zero tracked secret files. |
| **3-Min Demo Video** | Public Loom or YouTube video | **BLOCKED** | Awaits live Vercel Web URL + Android APK and manual screen recording/public upload by the user (`docs/demo-video-script.md`). |
| **Postman Collection** | Public collection with all APIs and deployed URLs | **BLOCKED** | `postman/Campus-Placement-API.postman_collection.json` and `postman/Campus-Placement-Environment.example.json` are updated with live AWS `baseUrl` & `wsUrl` (`VALID_POSTMAN_JSON`); awaiting public Postman workspace publish by user. |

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
