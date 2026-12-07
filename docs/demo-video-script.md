# 3-Minute Public Demo Video Script & Recording Checklist

- **Target Length:** ~2:45 – 3:00 minutes
- **Visibility Requirement:** Publish as **PUBLIC** on Loom or YouTube (do not leave as Private or Unlisted if Public is required).

## Pre-Recording Setup
1. Ensure AWS SAM stack (`ap-south-1`), Vercel web app, and Android preview APK are deployed and smoke-tested.
2. Have two active accounts ready:
   - `TPO_ADMIN` (e.g., `tpo@institution.edu`)
   - `STUDENT` (e.g., `student@institution.edu`)
   - *(Optional third tab/window for `RECRUITER`)*
3. Prepare a sample `resume.pdf` (< 5 MB) and a Razorpay Test-Mode failure scenario (e.g., `failure@razorpay` UPI or Razorpay Checkout Failure button).

## Recording Sequence (~3 Minutes)

| Time | Segment | Exact Actions on Screen | What to Narrate |
|---|---|---|---|
| **0:00 – 0:35** | **1. Role 1 (`TPO_ADMIN`) Login & Drive Creation** | Open public Vercel HTTPS URL -> Enter `TPO_ADMIN` email -> Sign in with Cognito **Email OTP** -> Open `/admin` dashboard -> Create & publish (`OPEN`) a new Placement Drive -> Show Audit Log entry. | "Campus Placement Tracker uses passwordless Cognito Email OTP and server-enforced RBAC. Here the TPO Admin logs in, publishes a placement drive, and every mutation is recorded in DynamoDB audit logs." |
| **0:35 – 1:15** | **2. Role 2 (`STUDENT`) Login, Document Upload & Application** | Open Student session -> Log in with Cognito Email OTP -> In **Resume Uploads**, upload `resume.pdf` (direct PUT via 300s private S3 pre-signed URL) -> Click **Download** to show authorized pre-signed access -> Apply to the newly opened drive (show 100% free student application). | "Students sign in to their isolated role dashboard, upload resumes directly to a private S3 bucket via short-lived pre-signed URLs, and apply to eligible drives completely free." |
| **1:15 – 2:10** | **3. Mobile Offline Mode & Sync (`frontend-mobile` APK)** | Open installed Android APK (`com.campusplacement.tracker`) -> Show cached drives loaded in **Airplane Mode / Offline** -> Queue an allowed student action (`Apply` or `Withdraw`) -> Show `Offline & Sync Outbox (Offline)` with `PENDING` state -> Re-enable network -> Show automatic sync with `Idempotency-Key` -> Refresh shows updated state. | "On Android, Expo SQLite caches authorized drives and applications locally. While offline, only safe student actions queue into the durable outbox with unique idempotency keys, and sync automatically on reconnect." |
| **2:10 – 2:55** | **4. Razorpay Test Mode Payment Failure Handling** | Switch to `RECRUITER` dashboard (`/recruiter`) -> Create a Razorpay Test Mode participation order -> Trigger a **Test Mode failure** (or `payment.failed` webhook / invalid signature verification check) -> Show clear `FAILED` status and error handling without fake success. | "Only recruiter drive fees use Razorpay Test Mode (`rzp_test_*`). Payment signatures and webhooks are verified server-side via HMAC-SHA256, and failed payments are recorded cleanly without granting paid status." |
| **2:55 – 3:00** | **Wrap-Up** | Show final WebSocket notification / audit summary and close. | "All core workflows run serverless on AWS `ap-south-1`, Vercel, and Expo." |
