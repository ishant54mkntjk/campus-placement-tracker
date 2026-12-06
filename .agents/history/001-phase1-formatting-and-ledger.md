# Feature / milestone: 001 - Phase 1 Formatting, Vitest Cache Hygiene, and Commit Ledger

- Date: 2026-12-07
- Status: Implemented (awaiting user manual verification)
- Related commits: Pending user approval (follows `5ca21fc`)

## User story and acceptance criteria
**User story:** As a student developer preparing for company evaluation, I want a single shared code formatter (Prettier + `eslint-config-prettier`), clean Vitest cache placement, CI format enforcement, and a genuine development commit ledger so Phase 1 is completely polished before starting AWS Phase 2.

**Acceptance criteria:**
1. One shared root `.prettierrc.json` and `.prettierignore` govern `backend/`, `frontend-web/`, `frontend-mobile/`, and `tests/backend/` without duplicating Prettier configs.
2. `eslint-config-prettier` is appended to all three ESLint flat configs so ESLint and Prettier never conflict.
3. Running `backend` tests writes Vitest cache inside `backend/node_modules/` and never recreates `<repoRoot>/node_modules/`.
4. `.github/workflows/ci.yml` runs `npm run format:check` in every app job without removing any existing checks.
5. `.agents/history/commit-ledger.md` tracks only actual Git commit hashes (`64f4028`, `5ca21fc`) and honest phase status.
6. All formatting, lint, typecheck, test, backend coverage, build, and `sam validate` checks pass with measured results.

## Approaches considered
| Option | Advantages | Trade-offs |
|---|---|---|
| Single root `.prettierrc.json` + `.prettierignore` referenced via `--config ../.prettierrc.json` | Zero duplicated formatting rules; no root `package.json` needed outside the 5 mandated folders. | Each app `package.json` passes relative `--config ../.prettierrc.json`. |
| Separate `.prettierrc` per app | No `../` flags. | Duplicates formatting config across 3 folders and risks style drift. |

## Recommendation and rationale
- Chose **single shared root `.prettierrc.json` + `.prettierignore`** with `eslint-config-prettier` at the end of each `eslint.config.mjs` and `"endOfLine": "auto"` to avoid Windows CRLF vs Linux CI LF false failures.
- Switched `backend/vitest.config.ts` `root` to `backendDir` with `cacheDir: path.join(backendDir, 'node_modules', '.vite')` and `include: ['../tests/backend/**/*.test.ts']` so Vitest no longer generates `<repoRoot>/node_modules/.vitest*`.

## DynamoDB design (entities, PK/SK, GSIs, access patterns, pagination)
- **Not applicable in Phase 1.** Deferred to Phase 2.

## API contract and authorization
- Unchanged from Milestone 0 (`GET /v1/health` public lightweight endpoint).

## Backend implementation
- Added `prettier@^3.10.2` and `eslint-config-prettier@^10.1.9` to `backend/package.json` (`format`, `format:check` scripts).
- Appended `eslintConfigPrettier` to `backend/eslint.config.mjs`.
- Updated `backend/vitest.config.ts` (`root: backendDir`, `cacheDir` inside `backend/node_modules/.vite`, removed deprecated `test.cache.dir`).

## Web implementation
- Added `prettier@^3.10.2` and `eslint-config-prettier@^10.1.9` to `frontend-web/package.json` (`format`, `format:check` scripts).
- Appended `eslintConfigPrettier` to `frontend-web/eslint.config.mjs`.

## Mobile implementation
- Added `prettier@^3.10.2` and `eslint-config-prettier@^10.1.9` to `frontend-mobile/package.json` (`format`, `format:check` scripts).
- Appended `eslintConfigPrettier` to `frontend-mobile/eslint.config.mjs`.

## Tests and actual results (commands, output, coverage)
1. **Backend (`backend/`):**
   - `npm run format:check`: **Passed** (`All matched files use Prettier code style!`)
   - `npm run typecheck`: **Passed**
   - `npm run lint` + repo-root `eslint --config backend/eslint.config.mjs tests/backend`: **Passed**
   - `npm run build` (`esbuild`): **Passed** (`dist/functions/health/index.mjs`, `554.3kb`, `113ms`)
   - `npm run test:coverage`: **Passed** (`8` files, `20/20` tests passed; `100%` Stmts | `95.08%` Branch | `100%` Funcs | `100%` Lines)
   - `Test-Path node_modules` at repo root after test run: **`False`**
2. **Web (`frontend-web/`):**
   - `npm run format:check`: **Passed**
   - `npm run typecheck`: **Passed**
   - `npm run lint`: **Passed**
   - `npm run test:coverage`: **Passed** (`1` file, `3/3` tests passed; `37.5%` Stmts | `41.66%` Branch | `36.36%` Funcs | `37.5%` Lines)
   - `npm run build` (`next build --webpack`): **Passed** (`3/3` static pages built in `4.1s`)
3. **Mobile (`frontend-mobile/`):**
   - `npm run format:check`: **Passed**
   - `npm run typecheck`: **Passed**
   - `npm run lint`: **Passed**
   - `npm run test:coverage`: **Passed** (`1` suite, `3/3` tests passed; `57.14%` Stmts | `57.14%` Branch | `50%` Funcs | `57.14%` Lines)
4. **SAM & JSON Validation:**
   - `sam validate --template infra/sam_template_prod.json --region ap-south-1` (with `APPDATA=$TEMP` and `SAM_CLI_TELEMETRY=0` in sandbox): **Passed**
   - JSON validation on `.prettierrc.json`, `infra/sam_template_prod.json`, `postman/Campus-Placement-API.postman_collection.json`, and `postman/Campus-Placement-Environment.example.json`: **Passed**

## Required external setup
- None (no AWS resources deployed or created).

## Manual verification checklist
- [ ] Run `npm run format:check` in `backend/`, `frontend-web/`, and `frontend-mobile/`.
- [ ] Verify `<repoRoot>\node_modules` does not exist after running `cd backend; npm run test:coverage`.
- [ ] Review `.agents/history/commit-ledger.md` and approve the Phase 1 completion commit.

## Known limitations / next steps
- `frontend-web` still uses `next build --webpack` because Next 16.5 Turbopack hits `EACCES 127.0.0.1` for its PostCSS worker TCP socket in this Windows environment.
- In `frontend-web`, `eslint-config-next@16.5.0` logs `ERESOLVE` npm peer warnings with `eslint@10.16.0` (its bundled `eslint-plugin-import`/`eslint-plugin-react` list `eslint` up to `^9`), though `npm run lint` executes cleanly with zero errors.
- Next step after approval: **Phase 2 — AWS Foundation (DynamoDB single-table design, Cognito Email OTP setup, Private S3, SAM JSON)**.

## Viva questions and answers
1. **Why do we install `eslint-config-prettier` alongside `prettier`?**
   ESLint handles code-quality bugs (like banning `any` or unused variables), while Prettier handles formatting (quotes, spacing, line wrapping). `eslint-config-prettier` turns off ESLint's stylistic formatting rules so the two tools never contradict each other.
2. **Why put one `.prettierrc.json` at the repository root instead of three separate copies?**
   A single source of truth ensures `backend/`, `frontend-web/`, and `frontend-mobile/` follow identical code style, avoiding noisy formatting diffs when moving code or reviewing PRs.
3. **Why did Vitest previously create a `node_modules/.vitest-cache` folder at the repository root, and how did we fix it?**
   Setting `root: repoRoot` told Vite/Vitest that the project root was the top-level repository folder, so it wrote its cache under `<repoRoot>/node_modules/`. Changing `root: backendDir` and `cacheDir: path.join(backendDir, 'node_modules', '.vite')` keeps caches inside `backend/node_modules/` while still discovering `../tests/backend/**/*.test.ts`.
4. **Why set `"endOfLine": "auto"` in `.prettierrc.json`?**
   Windows Git often checks out files with CRLF while Ubuntu GitHub Actions runners use LF. `"auto"` respects existing line endings so `npm run format:check` passes consistently on both Windows and Linux CI.
5. **Why does our commit ledger forbid manufacturing commits to reach 52+ commits?**
   Engineering assessments evaluate authentic incremental progress (feature → tests → UI → docs). Artificial empty or split-line commits clutter git blame and violate our project governance rules.
