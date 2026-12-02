import { requirePageAuth } from "@/lib/auth";
import { SecretaryDashboardClient } from "@/components/secretary/SecretaryDashboardClient";

export const dynamic = "force-dynamic";

export default async function SecretaryDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ asOf?: string | string[] }>;
}) {
  await requirePageAuth(["secretary", "admin"]);
  const params = await searchParams;
  const rawAsOf = Array.isArray(params.asOf) ? params.asOf[0] : params.asOf;

  return <SecretaryDashboardClient asOfParam={rawAsOf ?? null} />;
}
