import { Suspense } from "react";
import { requirePageAuth } from "@/lib/auth";
import { SecretaryWorkItemsView } from "@/components/secretary/SecretaryWorkItemsView";

export const dynamic = "force-dynamic";

export default async function SecretaryWorkItemsPage() {
  await requirePageAuth(["secretary", "admin"]);

  return (
    <Suspense
      fallback={
        <p className="text-sm text-gray-500 py-4">Loading work items...</p>
      }
    >
      <SecretaryWorkItemsView />
    </Suspense>
  );
}
