import { Suspense } from "react";
import { requirePageAuth } from "@/lib/auth";
import { SecretaryMeetingsView } from "@/components/secretary/SecretaryMeetingsView";

export const dynamic = "force-dynamic";

export default async function SecretaryMeetingsPage() {
  await requirePageAuth(["secretary", "admin"]);

  return (
    <Suspense
      fallback={
        <p className="text-sm text-gray-500 py-4">Loading meetings...</p>
      }
    >
      <SecretaryMeetingsView />
    </Suspense>
  );
}
