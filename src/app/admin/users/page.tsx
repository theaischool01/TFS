import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { AdminUsersClient } from "@/components/AdminUsersClient";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const user = await requirePageAuth(["admin"]);

  return (
    <AppShell user={user}>
      <AdminUsersClient currentUserId={user.id} />
    </AppShell>
  );
}
