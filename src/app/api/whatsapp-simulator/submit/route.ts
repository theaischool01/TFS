import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { computeBufferSha256, MAX_DOCUMENT_SIZE_BYTES } from "@/lib/storage";
import {
  submitVerifiedWhatsAppSimulatorCase,
  verifyConfirmationToken,
} from "@/lib/whatsapp/intake";
import { parseConfirmationReply } from "@/lib/whatsapp/parser";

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
      const msg = "Uploaded payload exceeds the 10 MB document size limit.";
      return NextResponse.json(
        { ok: false, errors: [msg], botReply: msg },
        { status: 413 }
      );
    }
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    const msg =
      "Expected multipart/form-data containing the confirmed message, confirmation token, and supporting document.";
    return NextResponse.json(
      { ok: false, errors: [msg], botReply: msg },
      { status: 400 }
    );
  }

  try {
    const formData = await request.formData();
    const rawMessage = String(formData.get("message") ?? "");
    const submissionRef = String(formData.get("submission_ref") ?? "").trim();
    const confirmationReply = String(
      formData.get("confirmation_reply") ?? ""
    ).trim();
    const confirmationToken = String(
      formData.get("confirmation_token") ?? ""
    ).trim();

    if (parseConfirmationReply(confirmationReply) !== "YES") {
      const msg =
        "Explicit YES confirmation is required before submitting a court case.";
      return NextResponse.json(
        {
          ok: false,
          errors: [msg],
          botReply:
            "Submission was not confirmed. Reply YES to submit or NO to edit.",
        },
        { status: 400 }
      );
    }

    if (!SUBMISSION_REF_REGEX.test(submissionRef)) {
      const msg =
        "Invalid or missing submission reference. Please resend your details for preview.";
      return NextResponse.json(
        { ok: false, errors: [msg], botReply: msg },
        { status: 400 }
      );
    }

    const docEntries = formData
      .getAll("document")
      .filter((entry): entry is File => entry instanceof File);

    if (docEntries.length !== 1 || docEntries[0].size === 0) {
      const msg =
        "Exactly one supporting document (PDF, DOC, or DOCX) is required for submission.";
      return NextResponse.json(
        { ok: false, errors: [msg], botReply: msg },
        { status: 400 }
      );
    }

    const file = docEntries[0];
    if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
      const msg =
        "Supporting document exceeds the 10 MB maximum file size limit.";
      return NextResponse.json(
        { ok: false, errors: [msg], botReply: msg },
        { status: 400 }
      );
    }

    const fileBuffer = Buffer.from(await file.arrayBuffer());
    const documentSha256 = computeBufferSha256(fileBuffer);

    const tokenCheck = verifyConfirmationToken({
      token: confirmationToken,
      userId: user.id,
      submissionRef,
      rawMessage,
      documentSha256,
    });

    if (!tokenCheck.ok) {
      return NextResponse.json(
        {
          ok: false,
          errors: [tokenCheck.error],
          botReply: tokenCheck.error,
        },
        { status: 400 }
      );
    }

    const result = await submitVerifiedWhatsAppSimulatorCase({
      submissionRef,
      rawMessage,
      fileBuffer,
      fileName: file.name,
      actorUser: user,
    });

    return NextResponse.json(result, { status: result.httpStatus });
  } catch (error) {
    console.error("[POST /api/whatsapp-simulator/submit]", error);
    return NextResponse.json(
      {
        ok: false,
        errors: ["Failed to submit court case due to a server error."],
        botReply:
          "Submission failed due to a server error. Your court case was not saved. You can retry submitting without creating duplicates.",
      },
      { status: 500 }
    );
  }
}
