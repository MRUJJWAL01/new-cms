# Acceptance gate

Automated/static coverage protects manager isolation/onboarding, Purchase→Stock, canonical Stock Master reuse, Consumption A+B+C stock-out, daily closing derivation, consolidated sales, expenses/day book, mutation idempotency, refresh-loop protection, navigation submission locks and password reset. Parts 46–48 add independent receipt batches and multiple purchase payment allocations.

Live Neon migration/import, SMTP delivery and browser UAT remain environment-dependent and must be run against a backup/staging copy before production migration. Production data must never be reset to satisfy acceptance.
