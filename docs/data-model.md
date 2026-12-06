# DynamoDB Single-Table Data Model (`CampusPlacementTable`)

- **Billing & Durability:** `PAY_PER_REQUEST`, Point-in-Time Recovery enabled in `prod`, SSE enabled, TTL attribute `expiresAt` enabled.
- **Indexes:** Base Table (`PK`, `SK`), `GSI1` (`GSI1PK`, `GSI1SK`, `ProjectionType: ALL`), `GSI2` (`GSI2PK`, `GSI2SK`, `ProjectionType: ALL`).
- **Query Guarantee:** All normal application operations use `GetItem`, `Query`, `UpdateItem`, `PutItem`, or `TransactWriteItems`. **Zero `Scan` and zero post-read `FilterExpression`** in normal user-facing paths.
- **Key Builders & Status Rules:** Implemented in [keys.ts](file:///c:/Users/acer/Downloads/campus-placement-tracker/backend/src/repositories/keys.ts) and [statuses.ts](file:///c:/Users/acer/Downloads/campus-placement-tracker/backend/src/domain/statuses.ts).

## Access-Pattern Matrix

| Pattern | Index | Partition Key | Sort Key Condition | Order & Pagination | Institution Isolation |
|---|---|---|---|---|---|
| Institution metadata | Base | `INST#<instId>` | `SK = "METADATA"` | `GetItem` | Strict in `PK` |
| User profile by ID | Base | `USER#<userId>` | `SK = "PROFILE"` | `GetItem` | Enforced in Lambda middleware |
| User profile by email (authoritative) | Base | 1) `EMAIL#<emailLower>` -> 2) `USER#<userId>` | 1) `SK = "LOCK"` -> 2) `SK = "PROFILE"` | `GetItem` (`ConsistentRead: true`) | Checked after resolve |
| Institution-scoped user listing | `GSI2` | `INST#<instId>#USERS` | All, `ROLE#<role>#`, or `ROLE#<role>#STATUS#<status>#` | Asc + HMAC cursor | Strict in `GSI2PK` |
| Search users by name prefix | `GSI1` | `INST#<instId>#USERS#NAME` | `begins_with("NAME#<prefixLower>")` | Asc + HMAC cursor | Strict in `GSI1PK` |
| Drives by institution, status & date | `GSI1` | `INST#<instId>#DRIVES` | `STATUS#<status>#` or `BETWEEN` date range | Asc/Desc + HMAC cursor | Strict in `GSI1PK` |
| Search drives/companies by prefix | `GSI2` | `INST#<instId>#DRIVES#COMPANY` | `begins_with("COMPANY#<prefixLower>")` | Asc + HMAC cursor | Strict in `GSI2PK` |
| Recruiter assigned drives | `GSI2` | `INST#<instId>#RECRUITER#<recId>#DRIVES` | `begins_with("DATE#")` | Desc + HMAC cursor | Strict in `GSI2PK` |
| Student applications by status | `GSI1` | `INST#<instId>#STUDENT#<stuId>#APPS` | `STATUS#` or `STATUS#<status>#` | Asc/Desc + HMAC cursor | Strict in `GSI1PK` |
| Applications by drive & status | `GSI2` | `INST#<instId>#DRIVE#<drvId>#APPS` | `STATUS#` or `STATUS#<status>#` | Asc/Desc + HMAC cursor | Strict in `GSI2PK` |
| Interviews by application | Base | `INST#<instId>#APP#<appId>` | `begins_with("INTERVIEW#")` | Asc round (`001`..) | Strict in `PK` |
| Offers by student | `GSI1` | `INST#<instId>#STUDENT#<stuId>#OFFERS` | `begins_with("ISSUED#")` | Desc + HMAC cursor | Strict in `GSI1PK` |
| All notifications by user & time | Base | `INST#<instId>#USER#<uid>#NOTIFS` | `begins_with("TIME#")` | Desc + HMAC cursor | Strict in `PK` |
| Unread notifications by user & time | Base | `INST#<instId>#USER#<uid>#NOTIFS` | `begins_with("UNREAD#")` | Desc + HMAC cursor (no `FilterExpression`) | Strict in `PK` |
| Audit history by entity & time | Base | `INST#<instId>#AUDIT#<type>#<id>` | `begins_with("TIME#")` | Desc + HMAC cursor | Strict in `PK` |
| Audit history by actor & time | `GSI1` | `INST#<instId>#ACTOR#<actorId>#AUDIT` | `begins_with("TIME#")` | Desc + HMAC cursor | Strict in `GSI1PK` |
| Audit history institution-wide & time | `GSI2` | `INST#<instId>#AUDIT` (or `#S#<shard>`) | `begins_with("TIME#")` | Desc + HMAC cursor | Strict in `GSI2PK` |
| Dashboard drive/app status totals | Base | `INST#<instId>#STATS` | `SK = "DRIVES"` or `"APPS"` | `GetItem` | Strict in `PK` |
| Dashboard daily aggregates | Base | `INST#<instId>#STATS#DAILY` | `BETWEEN "DAY#<from>" AND "DAY#<to>"` | Asc/Desc | Strict in `PK` |
| WebSocket connections & TTL | Base / `GSI1` | `WSCONN#<connId>` / `INST#<instId>#USER#<uid>#WSCONNS` | `METADATA` / `CONN#<connId>` | `expiresAt` TTL | Strict in `GSI1PK` |
| Rate limits & idempotency w/ TTL | Base | `RATELIMIT#<scope>#<actor>` / `IDEMP#<scope>#<actor>#<key>` | `WINDOW#<epoch>` / `RECORD` | `expiresAt` TTL | Scoped by actor/inst |

## Search Limitations
DynamoDB `begins_with` supports normalized case-insensitive prefix search (`NAME#<prefixLower>`, `COMPANY#<prefixLower>`) and exact email lookup (`EMAIL#<emailLower>/LOCK`). Arbitrary middle-of-word substring search and fuzzy ranking are not natively supported without an external search engine (excluded per DynamoDB-only policy).

## Throughput, Hotspot & Reconciliation Notes
- **Cardinality vs. Throughput:** A partition with 2,000 items is low cardinality, yet a burst of concurrent submissions when a flagship drive opens can create write throughput contention on `GSI2PK = INST#<instId>#DRIVE#<drvId>#APPS`, `GSI2PK = INST#<instId>#AUDIT`, or `INST#<instId>#STATS`.
- **Sharding Thresholds:**
  - `INST#<instId>#AUDIT`: if sustained campus writes exceed ~250–500 WCU/s, enable deterministic sharding (`#S#<0..7>`).
  - `INST#<instId>#DRIVE#<drvId>#APPS`: if burst writes approach ~800 WCU/s, shard `GSI2PK` across `#S#<0..3>`.
  - `INST#<instId>#STATS` / `STATS#DAILY`: transactional counter updates mitigate drift; if concurrent applications/sec exceed ~20–50/s, retry with jitter or shard counters (`APPS#S#<0..9>`) summed on read.
- **Reconciliation:** Counters update atomically inside `TransactWriteItems`; an operator script can reconcile via `Query` on drives/applications (zero `Scan`).
