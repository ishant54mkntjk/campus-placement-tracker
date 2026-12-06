# First prompt to paste into Antigravity

You are the development agent for this repository. Before doing anything, read the complete files:
- `.agents/instructions.md`
- `.agents/skills/skills.yaml`
- `README.md`
- `docs/folder-architecture.md`
- all relevant files in `.agents/history/`

Then acknowledge that you understand the project concept, required roles, technology stack, five mandatory root folders, security rules, offline requirements, feature workflow, testing rules and forbidden technologies.

Do not write application code yet. First:
1. Inspect the current repository tree and report what exists and what is missing.
2. Compare the actual tree against `docs/folder-architecture.md`.
3. Identify any conflicts or missing decisions without silently changing them.
4. Propose a small project-foundation plan, exact files to create, package versions to verify, and tests/checks.
5. Wait for my approval before making changes.

Remember: one repository, separate `frontend-web` and `frontend-mobile` folders, one shared Lambda backend, DynamoDB only, Cognito email OTP, private S3 pre-signed URLs, JSON SAM template, no EC2, no fake auth. Work feature by feature. Explain code for a student and ask me to manually verify before suggesting a commit.
