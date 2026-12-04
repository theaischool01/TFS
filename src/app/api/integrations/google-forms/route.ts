import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";
import {
  createCourtCaseRecord,
  findConflictingActiveCourtCase,
  validateCourtCaseSubmission,
} from "@/lib/courtCases";
import {
  GOOGLE_FORM_SIGNATURE_HEADER,
  GOOGLE_FORM_TIMESTAMP_HEADER,
  MAX_GOOGLE_FORMS_REQUEST_BYTES,
  verifyGoogleFormSignature,
} from "@/lib/googleForms";
import {
  computeBufferSha256,
  removeStoredFileQuietly,
  saveDocumentBuffer,
  toPrismaBytes,
  validateUploadedDocument,
} from "@/lib/storage";

function parseSubmittedAt(raw: string): Date {
  if (!raw) return new Date();
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

// Secure server-to-server Google Forms ingestion endpoint.
// Authenticates via HMAC-SHA256 over canonical metadata + SHA-256 of uploaded document bytes
// and a strict timestamp validity window. Reuses the exact core CourtCase validation & creation service.
export async function POST(request: Request) {
  const config = getConfig();
  if (!config.googleForms.enabled || !config.googleForms.webhookSecret) {
    return NextResponse.json(
      { error: "Google Forms integration is not enabled on this server" },
      { status: 503 }
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_GOOGLE_FORMS_REQUEST_BYTES
    ) {
      return NextResponse.json(
        { error: "Payload exceeds the 12 MB maximum request limit" },
        { status: 413 }
      );
    }
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    return NextResponse.json(
      { error: "Expected multipart/form-data payload" },
      { status: 400 }
    );
  }

  let stagedPathToRollback: string | null = null;

  try {
    const formData = await request.formData();

    const formId = String(formData.get("form_id") ?? "").trim();
    const responseId = String(formData.get("response_id") ?? "").trim();
    const submittedAtRaw = String(formData.get("submitted_at") ?? "").trim();
    const respondentEmail = String(
      formData.get("respondent_email") ?? ""
    ).trim();
    const identityVerifiedRaw = String(
      formData.get("identity_verified") ?? "false"
    )
      .trim()
      .toLowerCase();
    const identityVerified = identityVerifiedRaw === "true";

    const rawCourtNumber = String(formData.get("court_number") ?? "").trim();
    const rawCaseNumber = String(formData.get("case_number") ?? "").trim();
    const rawContemptNumber = String(
      formData.get("contempt_number") ?? ""
    ).trim();
    const rawRitNumber = String(formData.get("rit_number") ?? "").trim();
    const rawToken = String(formData.get("token") ?? "").trim();
    const rawStatus = String(formData.get("status") ?? "").trim();
    const rawHearingDate = String(formData.get("hearing_date") ?? "").trim();
    const rawComplianceAmount = String(
      formData.get("compliance_amount") ?? ""
    ).trim();

    const docEntries = formData
      .getAll("document")
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);
    const primaryFile = docEntries[0] ?? null;

    if (primaryFile && primaryFile.size > MAX_GOOGLE_FORMS_REQUEST_BYTES) {
      return NextResponse.json(
        { error: "Uploaded document exceeds maximum allowed size" },
        { status: 413 }
      );
    }

    const fileBuffer = primaryFile
      ? Buffer.from(await primaryFile.arrayBuffer())
      : Buffer.alloc(0);
    const documentName = primaryFile ? primaryFile.name : "";
    const documentSha256 = computeBufferSha256(fileBuffer);

    // 1. Authenticate request BEFORE performing any DB work or returning validation details
    const timestampHeader = request.headers.get(GOOGLE_FORM_TIMESTAMP_HEADER);
    const signatureHeader = request.headers.get(GOOGLE_FORM_SIGNATURE_HEADER);

    const sigCheck = verifyGoogleFormSignature({
      payload: {
        timestamp: timestampHeader ?? "",
        formId,
        responseId,
        submittedAt: submittedAtRaw,
        respondentEmail,
        identityVerified: identityVerified ? "true" : "false",
        courtNumber: rawCourtNumber,
        caseNumber: rawCaseNumber,
        contemptNumber: rawContemptNumber,
        ritNumber: rawRitNumber,
        token: rawToken,
        status: rawStatus,
        hearingDate: rawHearingDate,
        complianceAmount: rawComplianceAmount,
        documentName,
        documentSha256,
      },
      providedSignature: signatureHeader,
      timestampHeader,
      secret: config.googleForms.webhookSecret,
      maxSkewSeconds: config.googleForms.maxSkewSeconds,
    });

    if (!sigCheck.ok) {
      return NextResponse.json({ error: sigCheck.error }, { status: 401 });
    }

    // 2. Validate Form ID allow-list & required tracking identifiers
    if (!formId || !responseId) {
      return NextResponse.json(
        { error: "form_id and response_id are required" },
        { status: 400 }
      );
    }

    if (
      config.googleForms.allowedFormId &&
      formId !== config.googleForms.allowedFormId
    ) {
      return NextResponse.json(
        { error: "Submission rejected: unrecognized Google Form ID" },
        { status: 403 }
      );
    }

    // 3. Idempotency check (prevents duplicate imports on retries or duplicate triggers)
    const uniqueWhere = {
      channel_externalFormId_externalResponseId: {
        channel: "google_forms",
        externalFormId: formId,
        externalResponseId: responseId,
      },
    };

    const existingSub = await prisma.externalSubmission.findUnique({
      where: uniqueWhere,
      select: {
        id: true,
        processingStatus: true,
        courtCaseId: true,
        reviewReason: true,
      },
    });

    if (existingSub && existingSub.processingStatus !== "FAILED") {
      return NextResponse.json(
        {
          ok: true,
          duplicate: true,
          processingStatus: existingSub.processingStatus,
          submissionId: existingSub.id,
          courtCaseId: existingSub.courtCaseId,
          reviewReason: existingSub.reviewReason,
        },
        { status: 200 }
      );
    }

    const submittedAt = parseSubmittedAt(submittedAtRaw);
    const rawPayloadJson = JSON.stringify({
      form_id: formId,
      response_id: responseId,
      submitted_at: submittedAt.toISOString(),
      identity_verified: identityVerified,
      has_respondent_email: Boolean(respondentEmail),
      document_name: documentName,
      document_size_bytes: fileBuffer.length,
      document_sha256: documentSha256,
    });

    // Helper to record a FAILED submission for audit & retry reconciliation
    const recordFailure = async (errorMessage: string) => {
      const parsedAmount =
        rawComplianceAmount && Number.isFinite(Number(rawComplianceAmount))
          ? Number(rawComplianceAmount)
          : null;

      const failed = await prisma.externalSubmission.upsert({
        where: uniqueWhere,
        create: {
          channel: "google_forms",
          externalFormId: formId,
          externalResponseId: responseId,
          submittedAt,
          respondentEmail: respondentEmail || null,
          identityVerified,
          processingStatus: "FAILED",
          reviewReason: errorMessage,
          courtNumber: rawCourtNumber || "(missing)",
          caseNumber: rawCaseNumber || "(missing)",
          contemptNumber: rawContemptNumber || null,
          ritNumber: rawRitNumber || null,
          token: rawToken || null,
          status: rawStatus || "(missing)",
          hearingDateRaw: rawHearingDate || "",
          complianceAmount: parsedAmount,
          docOriginalName: documentName || null,
          docSizeBytes: fileBuffer.length || null,
          docSha256: documentSha256,
          rawPayloadJson,
        },
        update: {
          submittedAt,
          respondentEmail: respondentEmail || null,
          identityVerified,
          processingStatus: "FAILED",
          reviewReason: errorMessage,
          courtNumber: rawCourtNumber || "(missing)",
          caseNumber: rawCaseNumber || "(missing)",
          contemptNumber: rawContemptNumber || null,
          ritNumber: rawRitNumber || null,
          token: rawToken || null,
          status: rawStatus || "(missing)",
          hearingDateRaw: rawHearingDate || "",
          complianceAmount: parsedAmount,
          docOriginalName: documentName || null,
          docSizeBytes: fileBuffer.length || null,
          docSha256: documentSha256,
          rawPayloadJson,
        },
        select: { id: true },
      });

      return NextResponse.json(
        {
          ok: false,
          duplicate: false,
          processingStatus: "FAILED",
          submissionId: failed.id,
          error: errorMessage,
        },
        { status: 400 }
      );
    };

    // 4. Validate core court case fields using the single shared validator
    const rawFields = {
      court_number: rawCourtNumber,
      case_number: rawCaseNumber,
      contempt_number: rawContemptNumber,
      rit_number: rawRitNumber,
      token: rawToken,
      status: rawStatus as never,
      hearing_date: rawHearingDate,
      compliance_amount: rawComplianceAmount,
    };

    const validatedFields = validateCourtCaseSubmission(rawFields);
    if (!validatedFields.ok) {
      return await recordFailure(validatedFields.error);
    }

    // 5. Validate supporting document (exactly 1 file, PDF/DOC/DOCX, <= 10 MB, magic bytes)
    if (docEntries.length === 0) {
      return await recordFailure(
        "Case document upload (PDF, DOC, or DOCX) is required"
      );
    }
    if (docEntries.length > 1) {
      return await recordFailure(
        "Only one supporting document is allowed per submission"
      );
    }

    const docCheck = validateUploadedDocument(fileBuffer, documentName);
    if (!docCheck.ok) {
      return await recordFailure(docCheck.error);
    }

    // 6. Check for existing active court case conflict (never silently mutate existing records)
    const conflictCase = await findConflictingActiveCourtCase(
      validatedFields.data.courtNumber,
      validatedFields.data.caseNumber
    );

    // 7. Resolve verified respondent identity ONLY when Google verified email matches an active advocate/admin
    let matchedAdvocate: {
      id: string;
      email: string;
      name: string;
      role: string;
    } | null = null;

    if (identityVerified && respondentEmail) {
      const candidate = await prisma.user.findUnique({
        where: { email: respondentEmail.toLowerCase() },
        select: { id: true, email: true, name: true, role: true, active: true },
      });
      if (
        candidate &&
        candidate.active &&
        (candidate.role === "advocate" || candidate.role === "admin")
      ) {
        matchedAdvocate = {
          id: candidate.id,
          email: candidate.email,
          name: candidate.name,
          role: candidate.role,
        };
      }
    }

    // 8A. Direct Auto-Import: verified registered advocate + valid data + valid document + no conflict
    if (matchedAdvocate && !conflictCase) {
      let submissionId = "";

      const creation = await createCourtCaseRecord({
        rawFields,
        actorUserId: matchedAdvocate.id,
        sourceChannel: "google_forms",
        documentUpload: {
          buffer: fileBuffer,
          originalName: documentName,
        },
        auditExtras: {
          google_form_id: formId,
          google_form_response_id: responseId,
          verified_respondent_email: matchedAdvocate.email,
        },
        afterCreateInTx: async (tx, createdCaseId) => {
          const sub = await tx.externalSubmission.upsert({
            where: uniqueWhere,
            create: {
              channel: "google_forms",
              externalFormId: formId,
              externalResponseId: responseId,
              submittedAt,
              respondentEmail: matchedAdvocate.email,
              identityVerified: true,
              processingStatus: "IMPORTED",
              reviewReason: null,
              courtNumber: validatedFields.data.courtNumber,
              caseNumber: validatedFields.data.caseNumber,
              contemptNumber: validatedFields.data.contemptNumber,
              ritNumber: validatedFields.data.ritNumber,
              token: validatedFields.data.token,
              status: validatedFields.data.status,
              hearingDateRaw: validatedFields.data.hearingDateStr,
              complianceAmount: validatedFields.data.complianceAmount,
              docOriginalName: docCheck.file.originalName,
              docMimeType: docCheck.file.mimeType,
              docSizeBytes: docCheck.file.sizeBytes,
              docSha256: documentSha256,
              courtCaseId: createdCaseId,
              assignedAdvocateId: matchedAdvocate.id,
              reviewedById: matchedAdvocate.id,
              reviewedAt: new Date(),
              reviewNotes: "Auto-imported from verified advocate Google account",
              rawPayloadJson,
            },
            update: {
              submittedAt,
              respondentEmail: matchedAdvocate.email,
              identityVerified: true,
              processingStatus: "IMPORTED",
              reviewReason: null,
              courtNumber: validatedFields.data.courtNumber,
              caseNumber: validatedFields.data.caseNumber,
              contemptNumber: validatedFields.data.contemptNumber,
              ritNumber: validatedFields.data.ritNumber,
              token: validatedFields.data.token,
              status: validatedFields.data.status,
              hearingDateRaw: validatedFields.data.hearingDateStr,
              complianceAmount: validatedFields.data.complianceAmount,
              docOriginalName: docCheck.file.originalName,
              docMimeType: docCheck.file.mimeType,
              docSizeBytes: docCheck.file.sizeBytes,
              docSha256: documentSha256,
              courtCaseId: createdCaseId,
              assignedAdvocateId: matchedAdvocate.id,
              reviewedById: matchedAdvocate.id,
              reviewedAt: new Date(),
              reviewNotes: "Auto-imported from verified advocate Google account",
              rawPayloadJson,
            },
            select: { id: true },
          });
          submissionId = sub.id;
        },
      });

      if (!creation.ok) {
        return await recordFailure(creation.error);
      }

      return NextResponse.json(
        {
          ok: true,
          duplicate: false,
          processingStatus: "IMPORTED",
          submissionId,
          courtCaseId: creation.record.id,
          paymentStatus: creation.record.paymentStatus,
        },
        { status: 201 }
      );
    }

    // 8B. Pending Review Queue: unverified respondent identity OR matches an existing active court case
    const reasons: string[] = [];
    if (!matchedAdvocate) {
      if (identityVerified && respondentEmail) {
        reasons.push(
          `Verified email (${respondentEmail}) does not match an active advocate account. Verify and assign an advocate to import.`
        );
      } else {
        reasons.push(
          "No verified advocate identity supplied by Google Form. Review details, assign an advocate, and approve to import."
        );
      }
    }
    if (conflictCase) {
      reasons.push(
        `Matches existing active case ${conflictCase.caseNumber} (${conflictCase.courtNumber}, status: ${conflictCase.status}). Review before importing.`
      );
    }
    const reviewReason = reasons.join(" ");

    const stagedPath = await saveDocumentBuffer(
      "intake-documents",
      docCheck.file.extension,
      fileBuffer
    );
    stagedPathToRollback = stagedPath;

    const pending = await prisma.externalSubmission.upsert({
      where: uniqueWhere,
      create: {
        channel: "google_forms",
        externalFormId: formId,
        externalResponseId: responseId,
        submittedAt,
        respondentEmail: respondentEmail || null,
        identityVerified,
        processingStatus: "PENDING_REVIEW",
        reviewReason,
        courtNumber: validatedFields.data.courtNumber,
        caseNumber: validatedFields.data.caseNumber,
        contemptNumber: validatedFields.data.contemptNumber,
        ritNumber: validatedFields.data.ritNumber,
        token: validatedFields.data.token,
        status: validatedFields.data.status,
        hearingDateRaw: validatedFields.data.hearingDateStr,
        complianceAmount: validatedFields.data.complianceAmount,
        docOriginalName: docCheck.file.originalName,
        docStoredPath: stagedPath,
        docMimeType: docCheck.file.mimeType,
        docSizeBytes: docCheck.file.sizeBytes,
        docSha256: documentSha256,
        docContent: toPrismaBytes(fileBuffer),
        conflictCaseId: conflictCase?.id ?? null,
        assignedAdvocateId: matchedAdvocate?.id ?? null,
        rawPayloadJson,
      },
      update: {
        submittedAt,
        respondentEmail: respondentEmail || null,
        identityVerified,
        processingStatus: "PENDING_REVIEW",
        reviewReason,
        courtNumber: validatedFields.data.courtNumber,
        caseNumber: validatedFields.data.caseNumber,
        contemptNumber: validatedFields.data.contemptNumber,
        ritNumber: validatedFields.data.ritNumber,
        token: validatedFields.data.token,
        status: validatedFields.data.status,
        hearingDateRaw: validatedFields.data.hearingDateStr,
        complianceAmount: validatedFields.data.complianceAmount,
        docOriginalName: docCheck.file.originalName,
        docStoredPath: stagedPath,
        docMimeType: docCheck.file.mimeType,
        docSizeBytes: docCheck.file.sizeBytes,
        docSha256: documentSha256,
        docContent: toPrismaBytes(fileBuffer),
        conflictCaseId: conflictCase?.id ?? null,
        assignedAdvocateId: matchedAdvocate?.id ?? null,
        rawPayloadJson,
      },
      select: { id: true, processingStatus: true, reviewReason: true },
    });
    stagedPathToRollback = null;

    return NextResponse.json(
      {
        ok: true,
        duplicate: false,
        processingStatus: pending.processingStatus,
        submissionId: pending.id,
        courtCaseId: null,
        conflictCaseId: conflictCase?.id ?? null,
        reviewReason: pending.reviewReason,
      },
      { status: 202 }
    );
  } catch (error) {
    if (stagedPathToRollback) {
      await removeStoredFileQuietly(stagedPathToRollback);
    }

    // Handle concurrent duplicate delivery racing past initial findUnique via DB unique constraint
    if (isUniqueConstraintError(error)) {
      return NextResponse.json(
        {
          ok: true,
          duplicate: true,
          message: "Submission already received and recorded.",
        },
        { status: 200 }
      );
    }

    console.error("[POST /api/integrations/google-forms]", error);
    return NextResponse.json(
      { error: "Failed to process Google Forms submission" },
      { status: 500 }
    );
  }
}
