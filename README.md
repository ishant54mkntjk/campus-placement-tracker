# Campus Placement Tracker — Serverless Multi-Role Placement SaaS

[![AWS Serverless](https://img.shields.io/badge/AWS-Serverless%20(ap--south--1)-FF9900?style=flat-square&logo=amazonaws&logoColor=white)](#aws-infrastructure-ap-south-1)
[![Next.js 16](https://img.shields.io/badge/Next.js-16%20App%20Router-000000?style=flat-square&logo=nextdotjs&logoColor=white)](#architecture-overview)
[![Expo](https://img.shields.io/badge/Expo-React%20Native%20Android-000020?style=flat-square&logo=expo&logoColor=white)](#4-expo-mobile-app--offline-sync)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white)](#architecture-overview)
[![DynamoDB](https://img.shields.io/badge/DynamoDB-Single--Table-4053D6?style=flat-square&logo=amazondynamodb&logoColor=white)](#architecture-overview)
[![CI Status](https://github.com/ishant54mkntjk/campus-placement-tracker/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ishant54mkntjk/campus-placement-tracker/actions/workflows/ci.yml)

Role-based Campus Placement Management Platform for **TPO Administrators**, **Students**, and **Recruiters**, built on **AWS Serverless Infrastructure** (AWS Lambda, API Gateway HTTP & WebSockets, Amazon Cognito Passwordless `EMAIL_OTP`, Amazon DynamoDB Single-Table, Private Amazon S3 with pre-signed URLs, Amazon SES, and Razorpay Test Mode) with **Next.js (Vercel)** and **React Native + Expo**.

> **Quick Links:** [Hosted Web App](https://campus-placement-tracker-six.vercel.app) · [Live Health Check](https://e0puwosoda.execute-api.ap-south-1.amazonaws.com/dev/v1/health) · [Postman Collection (Raw JSON)](https://raw.githubusercontent.com/ishant54mkntjk/campus-placement-tracker/main/postman/Campus-Placement-API.postman_collection.json) · [Postman Environment (Raw JSON)](https://raw.githubusercontent.com/ishant54mkntjk/campus-placement-tracker/main/postman/Campus-Placement-Environment.example.json) · [CI Workflows](https://github.com/ishant54mkntjk/campus-placement-tracker/actions)

---

## Live Cloud Deployment (`ap-south-1` Mumbai)

### Key Features

- **3 Role-Based Workspaces:** `TPO_ADMIN` (institution governance, recruiter approvals, drive management, payments & refunds, audit logs), `RECRUITER` (assigned drives, applicant pipeline, interview scheduling, offers, Razorpay Test Mode drive fees), and `STUDENT` (drive discovery, eligibility checks, free applications, resume uploads, offer tracking).
- **Passwordless Authentication:** Amazon Cognito `USER_AUTH` (`EMAIL_OTP`) with email verification, HttpOnly cookie sessions on Web BFF, and SecureStore token persistence on Mobile.
- **Private S3 Document Vault:** Server-generated object keys, strict `PDF`/`JPG`/`PNG` (`<= 5 MB`) validation, and short-lived pre-signed upload/download URLs (`PublicAccessBlockConfiguration` enabled).
- **Recruiter Payments & Refunds:** Authoritative server-side drive participation fees in Razorpay Test Mode with HMAC-SHA256 signature verification, webhook idempotency, and TPO-initiated refunds. Student applications remain **100% free**.
- **Real-Time Notifications & Offline Mobile:** Persistent in-app notifications paired with API Gateway WebSocket push updates, plus an Expo SQLite offline cache and idempotent sync outbox on Android.

### Project Links & Resources

| Resource | Link / Endpoint |
|---|---|
| Hosted Web Application (Vercel) | [https://campus-placement-tracker-six.vercel.app](https://campus-placement-tracker-six.vercel.app) |
| GitHub Repository | [https://github.com/ishant54mkntjk/campus-placement-tracker](https://github.com/ishant54mkntjk/campus-placement-tracker) |
| HTTP API Gateway (`dev`) | `https://e0puwosoda.execute-api.ap-south-1.amazonaws.com/dev` |
| WebSocket API Gateway (`dev`) | `wss://6ynfa36kbe.execute-api.ap-south-1.amazonaws.com/dev` |
| Live Health Endpoint | [https://e0puwosoda.execute-api.ap-south-1.amazonaws.com/dev/v1/health](https://e0puwosoda.execute-api.ap-south-1.amazonaws.com/dev/v1/health) |
| Postman Collection (`main`) | [Campus-Placement-API.postman_collection.json](https://raw.githubusercontent.com/ishant54mkntjk/campus-placement-tracker/main/postman/Campus-Placement-API.postman_collection.json) |
| Postman Environment (`main`) | [Campus-Placement-Environment.example.json](https://raw.githubusercontent.com/ishant54mkntjk/campus-placement-tracker/main/postman/Campus-Placement-Environment.example.json) |

### AWS Infrastructure (`ap-south-1`)

| Resource | Configuration |
|---|---|
| AWS Region | `ap-south-1` (Mumbai) |
| SAM Stack | `campus-placement-tracker` ([sam_template_prod.json](infra/sam_template_prod.json)) |
| Cognito User Pool | `ap-south-1_ECmaqQbYx` (App Client: `44pc5l5mpspsmjeanibf09abm8`) |
| Database Table | `campus-placement-dev` — DynamoDB Single-Table (`PAY_PER_REQUEST`, `GSI1`/`GSI2`, TTL) |
| Private S3 Bucket | `campus-placement-docs-dev-754767887425-ap-south-1` (all 4 PublicAccessBlock flags `true`) |
| Lambda Runtime | `nodejs22.x` (`arm64`) — 12 deployed HTTP/WebSocket functions (`Health`, `Auth`, `Users`, `Drives`, `Applications`, `Interviews`, `Offers`, `Notifications`, `Realtime`, `Audit`, `Uploads`, `Payments`) |

---

## Verified Quality & CI Metrics

Latest verified checks on `main` (commit `205ee45`):

| Suite / Check | Command | Verified Result |
|---|---|---|
| **Backend (`backend/`)** | `npm run format:check`, `typecheck`, `lint`, `build`, `npm test` | **35/35** files, **128/128** tests passed (`vitest run`) |
| **Web (`frontend-web/`)** | `npm test` | **10/10** files, **27/27** tests passed (`vitest run`) |
| **Mobile (`frontend-mobile/`)** | `npm test`, `npx expo export --platform android` | **9/9** suites, **22/22** tests passed (`jest`), Android `.hbc` bundle exported |
| **SAM Template** | `sam validate --template infra/sam_template_prod.json --region ap-south-1` | Valid SAM template |
| **GitHub Actions CI** | [Run #48740661053](https://github.com/ishant54mkntjk/campus-placement-tracker/actions/runs/48740661053) | All 4 jobs passed (`Backend`, `Web`, `Mobile`, `SAM Validation`) |

> **Verification Notes:** Live Web Lighthouse scores, public Google Drive APK sharing, and public 3-minute demo video links are not yet published/verified in this repository. Amazon SES in `ap-south-1` is currently in Sandbox Mode (restricting unverified recipients); a `CustomEmailSender` Gmail SMTP implementation has been prepared in Phase A (`205ee45`) and awaits production deployment approval.

---

## Repository Structure

```text
campus-placement-tracker/
├── .agents/                        # Agent instructions, skill specs, and session history
├── .github/
│   └── workflows/ci.yml            # GitHub Actions CI (Backend, Web, Mobile, SAM Validation)
├── backend/                        # TypeScript AWS Lambda handlers, services, repositories & build script
│   ├── scripts/                    # esbuild bundler (build.mjs) & TPO bootstrap script
│   ├── src/                        # Domain, functions, integrations, middleware, repositories, services, validators
│   └── package.json
├── docs/                           # Architecture, data model, security model, API conventions, checklists
├── frontend-mobile/                # React Native + Expo Router mobile app with SQLite offline outbox
│   ├── app/                        # Role-gated routes ((auth), (student), (recruiter), (admin))
│   ├── src/                        # API client, offline SQLite queue, components, stores
│   ├── tests/                      # Jest + React Native Testing Library suites
│   ├── app.config.ts
│   ├── eas.json
│   └── package.json
├── frontend-web/                   # Next.js App Router web app + BFF proxy routes
│   ├── src/                        # App Router pages, BFF routes (/api/auth/*, /api/proxy/*), features
│   ├── tests/                      # Vitest + Testing Library unit/UI tests & Playwright config
│   ├── next.config.ts
│   ├── playwright.config.ts
│   └── package.json
├── infra/                          # AWS SAM infrastructure template & parameter configs
│   ├── parameters/
│   ├── sam_template_prod.json
│   └── README.md
├── postman/                        # Public Postman collection & environment template (zero secrets)
│   ├── Campus-Placement-API.postman_collection.json
│   └── Campus-Placement-Environment.example.json
├── tests/                          # Backend unit, security, integration & Playwright E2E tests
│   ├── backend/
│   ├── e2e/
│   ├── fixtures/
│   ├── frontend-mobile/
│   └── frontend-web/
├── .env.example                    # Placeholder environment template (no real secrets)
├── .gitignore
├── .prettierignore
├── .prettierrc.json
└── README.md
```

---

## Architecture Overview

| Layer | Technology & Implementation |
|---|---|
| **Web Client & BFF** | Next.js App Router (`frontend-web/`) deployed on Vercel with server-side BFF routes (`/api/auth/*`, `/api/proxy/*`) managing `HttpOnly`, `Secure`, `SameSite` session cookies. |
| **Mobile Client** | React Native + Expo (`frontend-mobile/`) with Expo Router, `expo-secure-store`, `expo-document-picker`, `expo-sqlite` offline cache, and bounded-retry `offline_outbox` sync (`APPLY_DRIVE`, `WITHDRAW_APPLICATION`). |
| **API & Compute** | AWS API Gateway (HTTP API + WebSocket API) backed by AWS Lambda (`nodejs22.x`, `arm64`, bundled with `esbuild`). |
| **Database** | Amazon DynamoDB Single-Table Design (`PK`, `SK`, `GSI1`, `GSI2`) storing institution-scoped users, drives, applications, interviews, offers, payments, notifications, WebSocket connections, rate limits, and immutable audit events. |
| **Private Document Storage** | Amazon S3 private bucket with `PublicAccessBlockConfiguration` enabled, server-generated keys, 300s pre-signed upload/download URLs, and `HeadObject` verification. |
| **Authentication & Security** | Amazon Cognito `USER_AUTH` (`EMAIL_OTP`), JWT RS256 verification (`aws-jwt-verify`), strict RBAC (`TPO_ADMIN`, `STUDENT`, `RECRUITER`), institution isolation, Zod validation, and DynamoDB-backed rate limiting. |
| **Payments** | Razorpay Test Mode (`rzp_test_*`) for recruiter drive participation fees only, using Secrets Manager, timing-safe HMAC-SHA256 signature verification, idempotent webhooks, and TPO refunds. |

---

## Local Setup & Verification

### 1. Environment Setup

```bash
cp .env.example .env
```

Fill in local non-production test values in `.env` (and `frontend-web/.env.local` if running the web app locally). Never commit `.env`, `.env.local`, or real credentials.

### 2. Backend (`backend/`)

```bash
cd backend
npm install
npm run format:check
npm run typecheck
npm run lint
npm run build
npm test
```

### 3. Next.js Web App (`frontend-web/`)

```bash
cd frontend-web
npm install
npm run typecheck
npm run lint
npm test
npm run dev       # http://localhost:3000
npm run build     # Production build (next build --webpack)
```

### 4. Expo Mobile App & Offline Sync (`frontend-mobile/`)

```bash
cd frontend-mobile
npm install
npm run typecheck
npm run lint
npm test
npx expo export --platform android
```

To build a preview Android APK with Expo EAS (`frontend-mobile/eas.json`):

```bash
npx eas-cli login
npx eas-cli build -p android --profile preview
```

### 5. AWS SAM Validation (`infra/`)

```bash
sam validate --template infra/sam_template_prod.json --region ap-south-1
```

---

## Documentation Index

- [System Architecture](docs/system-architecture.md)
- [Folder Architecture](docs/folder-architecture.md)
- [DynamoDB Data Model](docs/data-model.md)
- [API Conventions](docs/api-conventions.md)
- [Security Model](docs/security-model.md)
- [Offline Sync Design](docs/offline-sync-design.md)
- [Final Submission Checklist](docs/final-submission-checklist.md)
