import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getIntegrationsStatusList } from "@/lib/integrations";
import { getConfig } from "@/lib/config";

export async function GET() {
  const { errorResponse } = await requireApiAuth(["admin"]);
  if (errorResponse) return errorResponse;

  const config = getConfig();
  const integrations = await getIntegrationsStatusList();

  return NextResponse.json({
    useMockApis: config.useMockApis,
    integrations,
  });
}
