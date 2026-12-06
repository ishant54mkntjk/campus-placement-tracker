# DynamoDB Data Model

Design pending. Before coding, document all access patterns, entity types, PK/SK, GSIs, cursor pagination, hot-key risks and conditional writes. Use one table. Required access patterns include user profile/email lookup, drives by institution/status/date, applications by student and by drive/status, recruiter assigned drives, interviews by application, offers by student, notifications by user/time, audit by entity/actor/time, and WebSocket connections by user with TTL. Avoid Scan in normal user-facing paths.
