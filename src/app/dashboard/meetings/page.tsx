import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { MeetingsDashboardClient } from "@/components/MeetingsDashboardClient";

export const dynamic = "force-dynamic";

export default async function MeetingsPage() {
  const user = await requirePageAuth(["assistant", "admin"]);

  return (
    <AppShell user={user}>
      <MeetingsDashboardClient />
    </AppShell>
  );
}
