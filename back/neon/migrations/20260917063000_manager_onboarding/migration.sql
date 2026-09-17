ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "mustChangePassword" boolean NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "onboardingSentAt" timestamptz(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordChangedAt" timestamptz(3);
