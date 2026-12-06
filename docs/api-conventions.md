# API Conventions

Use `/v1` routes, JSON, UTC ISO timestamps, Zod validation, consistent errors (`code`, `message`, optional `fieldErrors`, `requestId`), opaque cursor pagination, Cognito JWT on protected routes, backend role/ownership checks, idempotency keys for sensitive mutations/webhooks, and OpenAPI + Postman documentation for every endpoint.
