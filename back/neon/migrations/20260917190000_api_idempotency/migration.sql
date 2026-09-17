-- Part 26: durable request idempotency. No existing business tables are replaced.
CREATE TABLE IF NOT EXISTS "IdempotencyRequest" (
  key varchar(128) PRIMARY KEY,
  "requestHash" char(64) NOT NULL,
  status varchar(16) NOT NULL CHECK (status IN ('PROCESSING','COMPLETED','FAILED')),
  "statusCode" integer,
  "responseBody" jsonb,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IdempotencyRequest_expiresAt_idx" ON "IdempotencyRequest" ("expiresAt");
