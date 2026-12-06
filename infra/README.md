# Infrastructure

`sam_template_prod.json` defines the Phase 2 AWS SAM/CloudFormation JSON stack for `ap-south-1`:
- **DynamoDB (`CampusPlacementTable`):** Single-table (`PK`, `SK`), `PAY_PER_REQUEST`, `GSI1` + `GSI2`, `expiresAt` TTL, conditional PITR in `prod`.
- **Cognito (`CampusPlacementUserPool` + `CampusPlacementUserPoolClient`):** `ESSENTIALS` tier, `USER_AUTH` + `EMAIL_OTP`, `GenerateSecret: false`, mandatory `DEVELOPER` Amazon SES delivery (`SesVerifiedIdentityArn`, `SesFromEmailHeader`).
- **Private S3 (`PlacementDocumentsBucket`):** Block Public Access (all 4 flags), `AES256` SSE, versioning, multipart abort lifecycle, explicit `AllowedCorsOrigins`.
- **API Gateway (`CampusPlacementHttpApi`):** Cognito JWT Authorizer (`CognitoJwtAuthorizer`) with public `GET /v1/health` override.
- **Least-Privilege IAM Managed Policies:** `DynamoDbDataAccessPolicy` (table + `GSI1`/`GSI2`, no `Scan`) and `PrivateS3DocumentsPolicy` (`institutions/*` prefix only).

WebSocket infrastructure (`AWS::ApiGatewayV2::Api`) is deferred to Phase 6.

## Pre-Deployment Prerequisites (`ap-south-1`)
1. Verify your sender email or domain identity in Amazon SES (`ap-south-1`) and note its ARN for `SesVerifiedIdentityArn`.
2. Ensure your deploying IAM role has `iam:CreateServiceLinkedRole` for `email.cognito-idp.amazonaws.com` (for `AWSServiceRoleForAmazonCognitoIdpEmailService` used in same-account Cognito SES delivery).
3. While in the SES Sandbox, verify recipient test emails in SES (`ap-south-1`); request SES Production Access before general rollout.
4. Build backend Lambda bundles (`cd backend && npm run build`) and validate (`sam validate --template infra/sam_template_prod.json --region ap-south-1`).

Do not deploy or create billable resources without explicit user approval.
