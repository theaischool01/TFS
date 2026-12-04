import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import {
  readDocumentBufferWithFallback,
  sanitizeOriginalFileName,
} from "@/lib/storage";

// Authorized preview/download of staged Google Form documents prior to review approval.
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const sub = await prisma.externalSubmission.findUnique({
    where: { id },
    select: {
      id: true,
      channel: true,
      docOriginalName: true,
      docStoredPath: true,
      docMimeType: true,
      docContent: true,
      courtCaseId: true,
    },
  });

  if (
    !sub ||
    sub.channel !== "google_forms" ||
    (!sub.docStoredPath && !sub.courtCaseId)
  ) {
    return NextResponse.json(
      { error: "Staged submission document not found" },
      { status: 404 }
    );
  }

  try {
    let targetPath = sub.docStoredPath ?? "";
    let fallbackBytes = sub.docContent;
    // If already imported and cleared from submission staging, fall back to linked Document
    if (sub.courtCaseId && (!targetPath || !fallbackBytes || fallbackBytes.length === 0)) {
      const linkedDoc = await prisma.document.findFirst({
        where: { courtCaseId: sub.courtCaseId, kind: "CASE_DOCUMENT" },
        orderBy: { version: "asc" },
        select: { content: true, storedPath: true },
      });
      if (linkedDoc) {
        targetPath = linkedDoc.storedPath;
        fallbackBytes = linkedDoc.content;
      }
    }

    if (!targetPath && (!fallbackBytes || fallbackBytes.length === 0)) {
      return NextResponse.json(
        { error: "Staged submission document not found" },
        { status: 404 }
      );
    }

    const fileBytes = await readDocumentBufferWithFallback(
      targetPath,
      fallbackBytes
    );
    const safeName = sanitizeOriginalFileName(
      sub.docOriginalName || "submission-document"
    );

    return new NextResponse(new Uint8Array(fileBytes), {
      status: 200,
      headers: {
        "Content-Type": sub.docMimeType || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Content-Length": String(fileBytes.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[GET /api/integrations/google-forms/submissions/[id]/document]", error);
    return NextResponse.json(
      { error: "Staged document could not be read from storage" },
      { status: 404 }
    );
  }
}
