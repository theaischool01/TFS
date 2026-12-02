import { redirect } from "next/navigation";
import { getCurrentUser, getHomeRouteForRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  redirect(getHomeRouteForRole(user.role));
}
