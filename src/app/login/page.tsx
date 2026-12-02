import { redirect } from "next/navigation";
import { getCurrentUser, getHomeRouteForRole } from "@/lib/auth";
import { LoginForm } from "@/components/LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect(getHomeRouteForRole(user.role));
  }

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <header className="bg-navy text-white border-b border-gray-300 px-4 py-3">
        <div className="max-w-5xl mx-auto">
          <p className="text-xs text-gray-200">
            Finance Department, Government of Telangana
          </p>
          <h1 className="text-base font-semibold">
            Finance Secretary&apos;s Integrated Management System
          </h1>
        </div>
      </header>

      <main className="flex-1 px-4 py-12">
        <div className="max-w-sm mx-auto border border-gray-300 rounded-sm bg-white">
          <div className="bg-gray-100 border-b border-gray-300 px-4 py-2.5">
            <h2 className="text-sm font-semibold text-gray-800">Sign in</h2>
          </div>
          <div className="p-4">
            <LoginForm />
          </div>
        </div>
      </main>
    </div>
  );
}
