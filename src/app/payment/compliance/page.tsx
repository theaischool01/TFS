import { Suspense } from "react";
import Link from "next/link";
import { requirePageAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  COURT_CASE_WITH_RELATIONS,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";
import { SecretaryShell } from "@/components/secretary/SecretaryNavigation";
import { CompliancePaymentClient } from "@/components/CompliancePaymentClient";

export const dynamic = "force-dynamic";

export default async function CompliancePaymentPage({
  searchParams,
}: {
  searchParams: Promise<{ caseId?: string | string[] }>;
}) {
  const user = await requirePageAuth(["secretary", "admin"]);
  const params = await searchParams;
  const caseId = Array.isArray(params.caseId) ? params.caseId[0] : params.caseId;

  const record = caseId
    ? await prisma.courtCase.findFirst({
        where: { id: caseId, active: true },
        include: COURT_CASE_WITH_RELATIONS,
      })
    : null;

  return (
    <Suspense fallback={null}>
      <SecretaryShell user={user}>
        {!record ? (
          <div className="max-w-lg mx-auto border border-gray-300 rounded-sm bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-gray-800">
              Court Case Not Found
            </h2>
            <p className="text-sm text-gray-600">
              Select a court case with a Pending compliance payment from the
              Finance Secretary Dashboard or Court Cases page.
            </p>
            <Link
              href="/dashboard/secretary"
              className="inline-block bg-navy hover:bg-navyHover text-white text-xs px-3 py-1.5 rounded-sm"
            >
              Back to Dashboard
            </Link>
          </div>
        ) : (
          <CompliancePaymentClient
            initialCase={serializeCourtCaseWithRole(
              record,
              new Date(),
              user.role
            )}
          />
        )}
      </SecretaryShell>
    </Suspense>
  );
}
