import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { FilesWorkDashboardClient } from "@/components/FilesWorkDashboardClient";

export const dynamic = "force-dynamic";

export default async function FilesWorkPage() {
  const user = await requirePageAuth(["department_user", "admin"]);

  return (
    <AppShell user={user}>
      <FilesWorkDashboardClient
        userRole={user.role}
        userDepartmentId={user.departmentId}
        userDepartmentName={user.departmentName}
      />
    </AppShell>
  );
}
