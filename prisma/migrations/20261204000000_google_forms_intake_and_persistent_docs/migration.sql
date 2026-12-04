-- AlterTable
ALTER TABLE "CourtCase" ADD COLUMN     "sourceChannel" TEXT NOT NULL DEFAULT 'web_portal';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "content" BYTEA;

-- CreateTable
CREATE TABLE "ExternalSubmission" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'google_forms',
    "externalFormId" TEXT NOT NULL,
    "externalResponseId" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "respondentEmail" TEXT,
    "identityVerified" BOOLEAN NOT NULL DEFAULT false,
    "processingStatus" TEXT NOT NULL,
    "reviewReason" TEXT,
    "courtNumber" TEXT NOT NULL,
    "caseNumber" TEXT NOT NULL,
    "contemptNumber" TEXT,
    "ritNumber" TEXT,
    "token" TEXT,
    "status" TEXT NOT NULL,
    "hearingDateRaw" TEXT NOT NULL,
    "complianceAmount" DOUBLE PRECISION,
    "docOriginalName" TEXT,
    "docStoredPath" TEXT,
    "docMimeType" TEXT,
    "docSizeBytes" INTEGER,
    "docSha256" TEXT,
    "docContent" BYTEA,
    "courtCaseId" TEXT,
    "conflictCaseId" TEXT,
    "assignedAdvocateId" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "rawPayloadJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExternalSubmission_courtCaseId_key" ON "ExternalSubmission"("courtCaseId");

-- CreateIndex
CREATE INDEX "ExternalSubmission_processingStatus_createdAt_idx" ON "ExternalSubmission"("processingStatus", "createdAt");

-- CreateIndex
CREATE INDEX "ExternalSubmission_externalResponseId_idx" ON "ExternalSubmission"("externalResponseId");

-- CreateIndex
CREATE INDEX "ExternalSubmission_conflictCaseId_idx" ON "ExternalSubmission"("conflictCaseId");

-- CreateIndex
CREATE INDEX "ExternalSubmission_assignedAdvocateId_idx" ON "ExternalSubmission"("assignedAdvocateId");

-- CreateIndex
CREATE INDEX "ExternalSubmission_reviewedById_idx" ON "ExternalSubmission"("reviewedById");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalSubmission_channel_externalFormId_externalResponseI_key" ON "ExternalSubmission"("channel", "externalFormId", "externalResponseId");

-- CreateIndex
CREATE INDEX "CourtCase_active_caseNumber_idx" ON "CourtCase"("active", "caseNumber");

-- AddForeignKey
ALTER TABLE "ExternalSubmission" ADD CONSTRAINT "ExternalSubmission_courtCaseId_fkey" FOREIGN KEY ("courtCaseId") REFERENCES "CourtCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalSubmission" ADD CONSTRAINT "ExternalSubmission_assignedAdvocateId_fkey" FOREIGN KEY ("assignedAdvocateId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalSubmission" ADD CONSTRAINT "ExternalSubmission_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
