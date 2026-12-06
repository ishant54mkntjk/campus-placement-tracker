# Detailed Folder Architecture

```text
campus-placement-tracker/
├── frontend-web/                         # Next.js App Router
│   ├── public/
│   ├── src/
│   │   ├── app/
│   │   │   ├── (auth)/                    # register, login, OTP verification
│   │   │   ├── (dashboard)/
│   │   │   │   ├── admin/                 # TPO/Admin
│   │   │   │   ├── student/
│   │   │   │   └── recruiter/
│   │   │   ├── layout.tsx
│   │   │   └── page.tsx
│   │   ├── components/{ui,layout,forms,feedback}/
│   │   ├── features/{auth,users,drives,applications,interviews,offers,notifications,payments,dashboard}/
│   │   ├── hooks/
│   │   ├── lib/                           # API client/session helpers
│   │   ├── providers/
│   │   ├── styles/
│   │   └── types/
│   ├── tests/
│   ├── next.config.ts
│   ├── package.json
│   └── README.md
│
├── frontend-mobile/                       # React Native + Expo
│   ├── assets/
│   ├── app/                               # Expo Router
│   │   ├── (auth)/
│   │   ├── (tpo)/
│   │   ├── (student)/
│   │   ├── (recruiter)/
│   │   └── _layout.tsx
│   ├── src/
│   │   ├── components/
│   │   ├── features/{auth,drives,applications,interviews,offers,notifications,offline}/
│   │   ├── database/                      # SQLite schema and migrations
│   │   ├── sync/                          # durable outbox, retries, conflict resolution
│   │   ├── services/                      # API, Cognito, connectivity
│   │   ├── stores/
│   │   ├── hooks/
│   │   ├── theme/
│   │   ├── types/
│   │   └── utils/
│   ├── tests/
│   ├── app.config.ts
│   ├── eas.json
│   ├── package.json
│   └── README.md
│
├── backend/                               # All application APIs on Lambda
│   ├── src/
│   │   ├── functions/{auth,users,drives,applications,interviews,offers,uploads,payments,notifications,dashboard,audit,realtime}/
│   │   ├── domain/                         # entities, enums, state transitions
│   │   ├── services/                       # business use cases
│   │   ├── repositories/                   # DynamoDB data access
│   │   ├── middleware/                     # auth, role, ownership guards
│   │   ├── validators/                     # Zod schemas
│   │   ├── integrations/{cognito,s3,ses,razorpay}/
│   │   ├── shared/{errors,logger,response,config}/
│   │   └── types/
│   ├── scripts/
│   ├── package.json
│   └── tsconfig.json
│
├── infra/
│   ├── sam_template_prod.json              # required SAM/CloudFormation JSON
│   └── README.md
├── tests/
│   ├── backend/{unit,integration,security}/
│   ├── frontend-web/
│   ├── frontend-mobile/
│   ├── e2e/
│   └── fixtures/
├── .agents/
│   ├── instructions.md                    # master AI rules
│   ├── skills/{skills.yaml,instructions.md}
│   └── history/{README.md,feature-template.md}
├── postman/
│   ├── Campus-Placement-API.postman_collection.json
│   └── Campus-Placement-Environment.example.json
├── docs/
│   ├── folder-architecture.md
│   ├── system-architecture.md
│   ├── data-model.md
│   ├── api-conventions.md
│   ├── security-model.md
│   └── offline-sync-design.md
├── .github/workflows/
├── .env.example
├── .gitignore
└── README.md
```

Keep the five company-required root folders exactly. Do not add a second backend or duplicate business rules in either client. Feature-local tests may live near source, but cross-cutting tests belong in `/tests`.
