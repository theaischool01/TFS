-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "courtCaseId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CASE_DOCUMENT',
    "originalName" TEXT NOT NULL,
    "storedPath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "reportNumber" TEXT,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Document_courtCaseId_fkey" FOREIGN KEY ("courtCaseId") REFERENCES "CourtCase" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Document_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- RedefineTables (non-destructive migration preserving all existing CourtCase rows)
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_CourtCase" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "courtNumber" TEXT NOT NULL,
    "caseNumber" TEXT NOT NULL,
    "contemptNumber" TEXT,
    "ritNumber" TEXT,
    "token" TEXT,
    "status" TEXT NOT NULL,
    "hearingDate" DATETIME NOT NULL,
    "complianceAmount" REAL,
    "paymentStatus" TEXT NOT NULL DEFAULT 'Not due',
    "paymentReference" TEXT,
    "paidOn" DATETIME,
    "paidById" TEXT,
    "sentOn" DATETIME,
    "sentById" TEXT,
    "approvedOn" DATETIME,
    "approvedById" TEXT,
    "rejectionRemark" TEXT,
    "rejectedOn" DATETIME,
    "rejectedById" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CourtCase_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CourtCase_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CourtCase_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CourtCase_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

INSERT INTO "new_CourtCase" (
    "id",
    "courtNumber",
    "caseNumber",
    "status",
    "hearingDate",
    "paymentStatus",
    "active",
    "createdAt",
    "updatedAt"
)
SELECT
    "id",
    "courtNumber",
    "caseNumber",
    CASE "status"
        WHEN 'Closed' THEN 'Disposed'
        WHEN 'Compliance pending' THEN 'Compliance'
        WHEN 'Counter-affidavit due' THEN 'Counter-affidavit'
        WHEN 'Notice received' THEN 'Admission'
        WHEN 'Hearing scheduled' THEN 'Admission'
        WHEN 'Order passed' THEN 'Admission'
        ELSE 'Admission'
    END,
    "date",
    'Not due',
    "active",
    "createdAt",
    "updatedAt"
FROM "CourtCase";

DROP TABLE "CourtCase";
ALTER TABLE "new_CourtCase" RENAME TO "CourtCase";

CREATE INDEX "CourtCase_active_status_idx" ON "CourtCase"("active", "status");
CREATE INDEX "CourtCase_active_hearingDate_idx" ON "CourtCase"("active", "hearingDate");
CREATE INDEX "CourtCase_active_paymentStatus_idx" ON "CourtCase"("active", "paymentStatus");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Document_courtCaseId_kind_isCurrent_idx" ON "Document"("courtCaseId", "kind", "isCurrent");

-- CreateIndex
CREATE INDEX "Document_courtCaseId_uploadedAt_idx" ON "Document"("courtCaseId", "uploadedAt");
