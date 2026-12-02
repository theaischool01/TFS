import Link from "next/link";
import { getCurrentUser, getHomeRouteForRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function UnauthorizedPage() {
  const user = await getCurrentUser();
  const homeHref = user ? getHomeRouteForRole(user.role) : "/login";

  return (
    <main className="min-h-screen bg-white px-4 py-12">
      <div className="max-w-md mx-auto border border-gray-300 rounded-sm bg-white">
        <div className="bg-gray-100 border-b border-gray-300 px-4 py-2.5">
          <h1 className="text-base font-semibold text-gray-800">
            Access Denied
          </h1>
        </div>
        <div className="p-4 space-y-4">
          <p className="text-sm text-gray-700">
            You do not have permission to view this page.
          </p>
          <Link
            href={homeHref}
            className="inline-block bg-navy hover:bg-navyHover text-white text-sm px-3.5 py-1.5 rounded-sm"
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
