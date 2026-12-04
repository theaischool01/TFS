import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { WhatsAppSimulatorClient } from "@/components/WhatsAppSimulatorClient";

export const dynamic = "force-dynamic";

export default async function WhatsAppSimulatorPage() {
  const user = await requirePageAuth(["advocate", "admin"]);

  return (
    <AppShell user={user}>
      <WhatsAppSimulatorClient userName={user.name} userEmail={user.email} />
    </AppShell>
  );
}
