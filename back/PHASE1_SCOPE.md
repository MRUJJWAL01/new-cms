# Phase 1 Scope Guard

Phase 1 is intentionally a single Node.js/Express API backed by Prisma/PostgreSQL. The migration preserves the existing canteen/POS-facing API and core workflows without introducing infrastructure or product scope that is not required for the MVP.

## Explicitly out of scope

Do not add the following during Phase 1 unless a later requirement explicitly changes scope:

- microservices or service decomposition
- Redis or other application caching tiers
- Kafka, RabbitMQ, queues, event buses, CQRS or event sourcing
- GraphQL or WebSocket APIs
- Kubernetes/platform orchestration
- multi-tenant, multi-branch or multi-outlet architecture
- a redesigned/complex RBAC system
- OTP or social-login authentication
- real payment-gateway or Pine Labs integration
- complex refund/settlement processing
- PDF invoice generation
- email/SMS delivery integrations
- a file/object-storage architecture
- advanced GST/accounting, accounting ledger, payroll or attendance
- purchase approval workflow
- demand forecasting
- complex recipe versioning or advanced batch traceability
- distributed locks

## Extension boundaries retained

Keep integrations behind the existing controller/service boundaries when they are introduced later. PostgreSQL remains the source of truth for Phase 1 transactions and uniqueness. Payment records remain manual/local; invoice approval remains the small workflow already required; row/advisory locks are database-local and are not distributed locking infrastructure.

Any future scope expansion should be introduced as a separate, explicit phase rather than silently changing the Phase 1 API contract.
