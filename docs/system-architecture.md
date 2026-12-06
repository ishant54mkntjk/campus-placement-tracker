# System Architecture

Web and Expo clients call API Gateway. API Gateway invokes Lambda. Lambda validates input, verifies Cognito JWT, authorizes role/ownership, calls services and DynamoDB repositories. Cognito owns identity; DynamoDB is the business source of truth; private S3 stores documents; SES sends email; WebSocket delivers realtime hints; clients refetch canonical state through REST.
