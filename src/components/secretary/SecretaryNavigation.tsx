"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { SessionUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/constants";
import { AppShell } from "@/components/AppShell";
import { withAsOf } from "./types";

const SECRETARY_NAV_ITEMS = [
  { label: "Dashboard", href: "/dashboard/secretary", exact: true },
  {
    label: "Court Cases",
    href: "/dashboard/secretary/court-cases",
    exact: false,
  },
  { label: "Meetings", href: "/dashboard/secretary/meetings", exact: false },
  { label: "File Tracking", href: "/dashboard/secretary/files", exact: false },
  {
    label: "Work Items",
    href: "/dashboard/secretary/work-items",
    exact: false,
  },
  {
    label: "Payments",
    href: "/dashboard/payments",
    exact: false,
  },
] as const;

function isActiveRoute(
  pathname: string,
  href: string,
  exact: boolean
): boolean {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SecretaryNavBar({
  compact = false,
  onNavigate,
}: {
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const asOfParam = searchParams.get("asOf");

  return (
    <nav
      aria-label="Finance Secretary navigation"
      className={
        compact
          ? "bg-white border border-gray-200 rounded shadow-sm px-2 py-1.5 mb-4"
          : "bg-white border-b border-gray-200"
      }
    >
      <div
        className={
          compact
            ? "flex flex-wrap items-center justify-between gap-2"
            : "max-w-[1440px] mx-auto px-4 md:px-6 flex items-center justify-between gap-4"
        }
      >
        <ul className="flex flex-wrap items-center gap-1">
          {SECRETARY_NAV_ITEMS.map((item) => {
            const active = isActiveRoute(pathname, item.href, item.exact);
            return (
              <li key={item.href}>
                <Link
                  href={withAsOf(item.href, asOfParam)}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={
                    compact
                      ? `inline-block px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                          active
                            ? "bg-navy text-white"
                            : "text-gray-700 hover:bg-gray-100 hover:text-navy"
                        }`
                      : `inline-block px-3.5 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                          active
                            ? "border-navy text-navy font-semibold"
                            : "border-transparent text-gray-600 hover:text-navy hover:border-gray-300"
                        }`
                  }
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>

        {!compact && (
          <div className="hidden lg:flex items-center gap-3 text-xs text-gray-500">
            <span>IST (Asia/Kolkata)</span>
            <span className="inline-block px-2 py-0.5 border border-gray-200 bg-gray-50 text-gray-600 rounded">
              Read-only Executive View
            </span>
          </div>
        )}
      </div>
    </nav>
  );
}

export function SecretaryShell({
  user,
  children,
}: {
  user: SessionUser;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const asOfParam = searchParams.get("asOf");

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Preserve Admin's existing full sidebar navigation while giving seamless access to all 5 Secretary views
  if (user.role === "admin") {
    return (
      <AppShell user={user}>
        <div className="max-w-[1400px] mx-auto">
          <SecretaryNavBar compact />
          {children}
        </div>
      </AppShell>
    );
  }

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
    <div className="min-h-screen flex flex-col bg-[#f5f7fa] text-gray-800">
      <header className="bg-navy text-white border-b border-navyHover">
        <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="secretary-mobile-nav"
              className="md:hidden border border-white/30 px-2.5 py-1 text-xs rounded bg-navyHover text-white"
            >
              {mobileMenuOpen ? "Close" : "Menu"}
            </button>
            <div className="min-w-0">
              <p className="text-[11px] text-gray-200 truncate">
                Finance Department, Government of Telangana
              </p>
              <h1 className="text-sm sm:text-base font-semibold leading-tight truncate">
                Finance Secretary&apos;s Integrated Management System
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 text-xs shrink-0">
            <div className="hidden sm:block text-right">
              <p className="font-semibold text-white">{user.name}</p>
              <p className="text-gray-200">{ROLE_LABELS[user.role]}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              className="border border-white/30 px-2.5 py-1 rounded hover:bg-navyHover text-white disabled:opacity-60"
            >
              {signingOut ? "Signing out..." : "Sign out"}
            </button>
          </div>
        </div>
      </header>

      {/* Desktop horizontal executive navigation */}
      <div className="hidden md:block">
        <SecretaryNavBar />
      </div>

      {/* Mobile collapsible navigation */}
      {mobileMenuOpen && (
        <nav
          id="secretary-mobile-nav"
          aria-label="Mobile executive navigation"
          className="md:hidden bg-white border-b border-gray-200 px-4 py-3 shadow-sm"
        >
          <div className="pb-2 mb-2 border-b border-gray-100 text-xs text-gray-600 flex items-center justify-between">
            <span className="font-medium text-gray-800">{user.name}</span>
            <span>Read-only · IST</span>
          </div>
          <ul className="space-y-1">
            {SECRETARY_NAV_ITEMS.map((item) => {
              const active = isActiveRoute(pathname, item.href, item.exact);
              return (
                <li key={item.href}>
                  <Link
                    href={withAsOf(item.href, asOfParam)}
                    onClick={() => setMobileMenuOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`block px-3 py-2 text-sm rounded ${
                      active
                        ? "bg-navy text-white font-medium"
                        : "text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 md:px-6 py-4">
        {children}
      </main>
    </div>
  );
}
