-- Additive non-destructive column for optional approval remark on compliance approval
ALTER TABLE "CourtCase" ADD COLUMN "approvalRemark" TEXT;
