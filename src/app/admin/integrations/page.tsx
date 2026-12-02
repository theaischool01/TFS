import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { AdminIntegrationsClient } from "@/components/AdminIntegrationsClient";
import { getIntegrationsStatusList } from "@/lib/integrations";
import { getConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function AdminIntegrationsPage() {
  const user = await requirePageAuth(["admin"]);
  const config = getConfig();
  const integrations = await getIntegrationsStatusList();

  return (
    <AppShell user={user}>
      <AdminIntegrationsClient
        useMockApis={config.useMockApis}
        integrations={integrations}
      />
    </AppShell>
  );
}
