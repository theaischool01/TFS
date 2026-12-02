import { Suspense } from "react";
import { requirePageAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { SecretaryShell } from "@/components/secretary/SecretaryNavigation";
import { PaymentsViewClient } from "@/components/PaymentsViewClient";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  const user = await requirePageAuth(["secretary", "advocate", "admin"]);

  const content = (
    <Suspense
      fallback={<p className="text-sm text-gray-600">Loading payments...</p>}
    >
      <PaymentsViewClient userRole={user.role} />
    </Suspense>
  );

  if (user.role === "secretary") {
    return (
      <Suspense fallback={null}>
        <SecretaryShell user={user}>{content}</SecretaryShell>
      </Suspense>
    );
  }

  return <AppShell user={user}>{content}</AppShell>;
}
