import { Suspense, type ReactNode } from "react";
import { requirePageAuth } from "@/lib/auth";
import { SecretaryShell } from "@/components/secretary/SecretaryNavigation";

export const dynamic = "force-dynamic";

export default async function SecretaryLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requirePageAuth(["secretary", "admin"]);

  return (
    <Suspense fallback={null}>
      <SecretaryShell user={user}>{children}</SecretaryShell>
    </Suspense>
  );
}
