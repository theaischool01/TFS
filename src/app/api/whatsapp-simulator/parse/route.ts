import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { MAX_DOCUMENT_SIZE_BYTES } from "@/lib/storage";
import {
  createConfirmationToken,
  generateWhatsAppSubmissionRef,
  parseAndValidateWhatsAppDraft,
} from "@/lib/whatsapp/intake";

export const runtime = "nodejs";

const MAX_MULTIPART_BODY_BYTES = 12 * 1024 * 1024; // 12 MB ceiling for 10 MB file + form fields
const SUBMISSION_REF_REGEX = /^WA-SIM-\d{8}-[A-F0-9]{6}$/;

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_MULTIPART_BODY_BYTES
    ) {
      const msg =
        "Uploaded payload exceeds the 10 MB document size limit. Please attach a smaller PDF, DOC, or DOCX file.";
      return NextResponse.json(
        {
          ok: false,
          duplicateCaseDetected: false,
          errors: [msg],
          botReply: `Some required details could not be validated:\n\n• ${msg}\n\nPlease attach a valid file under 10 MB and send again.`,
        },
        { status: 413 }
      );
    }
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    const msg =
      "Expected multipart/form-data containing the court case message and supporting document.";
    return NextResponse.json(
      { ok: false, duplicateCaseDetected: false, errors: [msg], botReply: msg },
      { status: 400 }
    );
  }

  try {
    const formData = await request.formData();
    const rawMessage = String(formData.get("message") ?? "");
    const rawSubmissionRef = String(
      formData.get("submission_ref") ?? ""
    ).trim();
    const submissionRef = SUBMISSION_REF_REGEX.test(rawSubmissionRef)
      ? rawSubmissionRef
      : generateWhatsAppSubmissionRef();

    const docEntries = formData
      .getAll("document")
      .filter((entry): entry is File => entry instanceof File);

    let fileBuffer: Buffer | null = null;
    let fileName = "";

    if (docEntries.length === 1) {
      const file = docEntries[0];
      fileName = file.name;
      if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
        const msg =
          "Supporting document exceeds the 10 MB maximum file size limit.";
        return NextResponse.json(
          {
            ok: false,
            duplicateCaseDetected: false,
            errors: [msg],
            botReply: `Some required details could not be validated:\n\n• ${msg}\n\nPlease attach a PDF, DOC, or DOCX file up to 10 MB and send again.`,
          },
          { status: 400 }
        );
      }
      if (file.size > 0) {
        fileBuffer = Buffer.from(await file.arrayBuffer());
      }
    }

    const result = await parseAndValidateWhatsAppDraft({
      rawMessage,
      fileBuffer,
      fileName,
      documentCount: docEntries.length,
    });

    if (!result.ok) {
      if (result.kind === "duplicate_case") {
        return NextResponse.json(
          {
            ok: false,
            duplicateCaseDetected: true,
            existingCase: result.existingCase,
            errors: result.errors,
            botReply: result.botReply,
          },
          { status: 409 }
        );
      }

      return NextResponse.json(
        {
          ok: false,
          duplicateCaseDetected: false,
          errors: result.errors,
          botReply: result.botReply,
        },
        { status: 400 }
      );
    }

    const confirmationToken = createConfirmationToken({
      userId: user.id,
      submissionRef,
      rawMessage,
      documentSha256: result.documentSha256,
    });

    return NextResponse.json(
      {
        ok: true,
        submissionRef,
        confirmationToken,
        confirmationMessage: result.confirmationMessage,
        extracted: {
          courtNumber: result.validated.courtNumber,
          caseNumber: result.validated.caseNumber,
          contemptNumber: result.validated.contemptNumber,
          ritNumber: result.validated.ritNumber,
          token: result.validated.token,
          status: result.validated.status,
          complianceAmount: result.validated.complianceAmount,
          hearingDate: result.validated.hearingDateStr,
          documentName: result.document.originalName,
          documentSizeBytes: result.document.sizeBytes,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[POST /api/whatsapp-simulator/parse]", error);
    return NextResponse.json(
      {
        ok: false,
        duplicateCaseDetected: false,
        errors: [
          "Failed to parse and validate the WhatsApp simulator message.",
        ],
        botReply:
          "We could not process your message due to an internal server error. Please try again.",
      },
      { status: 500 }
    );
  }
}
