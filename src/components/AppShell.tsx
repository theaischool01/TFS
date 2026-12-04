"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { SessionUser } from "@/lib/auth";
import { ROLE_LABELS, type UserRole } from "@/lib/constants";

interface NavItem {
  label: string;
  href: string;
  roles: UserRole[];
  group: "main" | "admin";
  icon?: "whatsapp";
}

const NAV_ITEMS: NavItem[] = [
  {
    label: "Finance Secretary's Dashboard",
    href: "/dashboard/secretary",
    roles: ["secretary", "admin"],
    group: "main",
  },
  {
    label: "Court Cases",
    href: "/dashboard/court-cases",
    roles: ["advocate", "admin"],
    group: "main",
  },
  {
    label: "Payments",
    href: "/dashboard/payments",
    roles: ["advocate", "admin"],
    group: "main",
  },
  {
    label: "WhatsApp Simulator",
    href: "/dashboard/whatsapp-simulator",
    roles: ["advocate", "admin"],
    group: "main",
    icon: "whatsapp",
  },
  {
    label: "Meetings",
    href: "/dashboard/meetings",
    roles: ["assistant", "admin"],
    group: "main",
  },
  {
    label: "Files & Work Tracking",
    href: "/dashboard/files",
    roles: ["department_user", "admin"],
    group: "main",
  },
  {
    label: "Users",
    href: "/admin/users",
    roles: ["admin"],
    group: "admin",
  },
  {
    label: "Integrations",
    href: "/admin/integrations",
    roles: ["admin"],
    group: "admin",
  },
];

interface Props {
  user: SessionUser;
  children: ReactNode;
}

export function AppShell({ user, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const mainLinks = NAV_ITEMS.filter(
    (item) => item.group === "main" && item.roles.includes(user.role)
  );
  const adminLinks = NAV_ITEMS.filter(
    (item) => item.group === "admin" && item.roles.includes(user.role)
  );

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-gray-800">
      <header className="bg-navy text-white border-b border-gray-300">
        <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="md:hidden border border-gray-400 px-2 py-1 text-xs rounded-sm bg-navyHover"
            >
              {menuOpen ? "Close" : "Menu"}
            </button>
            <div>
              <p className="text-xs text-gray-200">
                Finance Department, Government of Telangana
              </p>
              <h1 className="text-base font-semibold leading-tight">
                Finance Secretary&apos;s Integrated Management System
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="text-right">
              <p className="font-semibold">{user.name}</p>
              <p className="text-gray-200">
                {ROLE_LABELS[user.role]}
                {user.departmentName ? ` (${user.departmentName})` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              className="border border-gray-300 px-2.5 py-1 rounded-sm hover:bg-navyHover"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row">
        <aside
          className={`${
            menuOpen ? "block" : "hidden"
          } md:block w-full md:w-52 shrink-0 bg-gray-100 border-b md:border-b-0 md:border-r border-gray-300 p-3`}
        >
          <nav className="space-y-4">
            <div>
              <p className="text-xs font-semibold text-gray-600 uppercase px-2 mb-1">
                Modules
              </p>
              <ul className="space-y-0.5">
                {mainLinks.map((item) => {
                  const active =
                    item.href === "/dashboard/secretary"
                      ? pathname === item.href ||
                        pathname.startsWith("/dashboard/secretary/")
                      : pathname === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setMenuOpen(false)}
                        className={`flex items-center gap-2 px-2.5 py-1.5 text-sm rounded-sm ${
                          active
                            ? "bg-navy text-white font-medium"
                            : "text-gray-800 hover:bg-gray-200"
                        }`}
                      >
                        {item.icon === "whatsapp" && (
                          <svg
                            viewBox="0 0 20 20"
                            fill="none"
                            aria-hidden="true"
                            className={`w-4 h-4 shrink-0 ${
                              active ? "text-emerald-200" : "text-emerald-700"
                            }`}
                          >
                            <path
                              d="M10 2.25a7.5 7.5 0 0 0-6.48 11.27L2.5 17.5l4.12-1.01A7.5 7.5 0 1 0 10 2.25Z"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M6.8 8.8h6.4M6.8 11.4h4.2"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                            />
                          </svg>
                        )}
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>

            {adminLinks.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-gray-600 uppercase px-2 mb-1">
                  Administration
                </p>
                <ul className="space-y-0.5">
                  {adminLinks.map((item) => {
                    const active = pathname === item.href;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={() => setMenuOpen(false)}
                          className={`block px-2.5 py-1.5 text-sm rounded-sm ${
                            active
                              ? "bg-navy text-white font-medium"
                              : "text-gray-800 hover:bg-gray-200"
                          }`}
                        >
                          {item.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="border-t border-gray-300 pt-2 px-2 text-xs text-gray-600">
              <p>Time zone: IST (Asia/Kolkata)</p>
              {user.role === "secretary" && (
                <p className="mt-1 font-medium text-gray-700">
                  Access: Read-only
                </p>
              )}
            </div>
          </nav>
        </aside>

        <main className="flex-1 min-w-0 p-4 md:p-5 bg-white">{children}</main>
      </div>
    </div>
  );
}
