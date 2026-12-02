import { Suspense } from "react";
import { requirePageAuth } from "@/lib/auth";
import { SecretaryFilesView } from "@/components/secretary/SecretaryFilesView";

export const dynamic = "force-dynamic";

export default async function SecretaryFilesPage() {
  await requirePageAuth(["secretary", "admin"]);

  return (
    <Suspense
      fallback={<p className="text-sm text-gray-500 py-4">Loading files...</p>}
    >
      <SecretaryFilesView />
    </Suspense>
  );
}
