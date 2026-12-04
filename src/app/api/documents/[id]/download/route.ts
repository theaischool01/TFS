import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { canRoleViewDocument } from "@/lib/courtCases";
import {
  readDocumentBufferWithFallback,
  sanitizeOriginalFileName,
} from "@/lib/storage";

// Strictly restricted to roles permitted to view court cases: advocate, secretary, admin.
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth([
    "advocate",
    "secretary",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const doc = await prisma.document.findUnique({
    where: { id },
    include: {
      courtCase: {
        select: { id: true, active: true, paymentStatus: true },
      },
    },
  });

  if (!doc || !doc.courtCase.active) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  if (!canRoleViewDocument(user.role, doc, doc.courtCase.paymentStatus)) {
    return NextResponse.json(
      { error: "Forbidden: report has not been sent to advocate yet" },
      { status: 403 }
    );
  }

  try {
    const fileBytes = await readDocumentBufferWithFallback(
      doc.storedPath,
      doc.content
    );
    const safeName = sanitizeOriginalFileName(doc.originalName);

    return new NextResponse(new Uint8Array(fileBytes), {
      status: 200,
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Content-Length": String(fileBytes.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[GET /api/documents/[id]/download]", error);
    return NextResponse.json(
      { error: "Document file could not be read from storage" },
      { status: 404 }
    );
  }
}
