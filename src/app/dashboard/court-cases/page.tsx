import { Suspense } from "react";
import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { AdvocateDashboardClient } from "@/components/AdvocateDashboardClient";

export const dynamic = "force-dynamic";

export default async function CourtCasesPage() {
  const user = await requirePageAuth(["advocate", "admin"]);

  return (
    <AppShell user={user}>
      <Suspense
        fallback={
          <div className="text-sm text-gray-600 py-4">
            Loading court cases...
          </div>
        }
      >
        <AdvocateDashboardClient />
      </Suspense>
    </AppShell>
  );
}
