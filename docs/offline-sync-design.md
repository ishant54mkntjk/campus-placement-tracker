# Offline Sync Design

Use Expo SQLite for user-scoped cached records and durable outbox. Each queued operation has operation ID, idempotency key, entity ID, payload version, createdAt, attempts and status. On reconnect, revalidate session, send pending actions, let server revalidate permissions/state, and mark synced only after server acknowledgement. Show queued/syncing/synced/failed/conflict. Do not queue payments/refunds/final offer issuance. Never silently overwrite conflicts.
