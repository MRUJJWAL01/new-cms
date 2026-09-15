-- Invoice approval workflow without changing the existing ISSUED/VOID lifecycle.
CREATE TYPE "InvoiceApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
ALTER TABLE "Invoice" ADD COLUMN "approvalStatus" "InvoiceApprovalStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN "approvedAt" TIMESTAMPTZ(3), ADD COLUMN "approvedById" UUID,
ADD COLUMN "rejectedAt" TIMESTAMPTZ(3), ADD COLUMN "rejectionReason" VARCHAR(300);
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Invoice_approvalStatus_idx" ON "Invoice"("approvalStatus");

-- Additional practical ingredient units. PostgreSQL enum remains the authority.
ALTER TYPE "Unit" ADD VALUE IF NOT EXISTS 'mg';
ALTER TYPE "Unit" ADD VALUE IF NOT EXISTS 'dozen';
