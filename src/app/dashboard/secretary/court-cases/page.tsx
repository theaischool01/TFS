import { Suspense } from "react";
import { requirePageAuth } from "@/lib/auth";
import { SecretaryCourtCasesView } from "@/components/secretary/SecretaryCourtCasesView";

export const dynamic = "force-dynamic";

export default async function SecretaryCourtCasesPage() {
  await requirePageAuth(["secretary", "admin"]);

  return (
    <Suspense
      fallback={
        <p className="text-sm text-gray-500 py-4">Loading court cases...</p>
      }
    >
      <SecretaryCourtCasesView />
    </Suspense>
  );
}
