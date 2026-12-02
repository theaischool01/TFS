import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { AdvocateDashboardClient } from "@/components/AdvocateDashboardClient";

export const dynamic = "force-dynamic";

export default async function CourtCasesPage() {
  const user = await requirePageAuth(["advocate", "admin"]);

  return (
    <AppShell user={user}>
      <AdvocateDashboardClient />
    </AppShell>
  );
}
