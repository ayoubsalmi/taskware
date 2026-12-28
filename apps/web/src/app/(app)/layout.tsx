"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { NavIcon, type NavIconName } from "@/components/ui/NavIcons";
import { useTheme } from "@/context/ThemeContext";

interface NavItem {
  href: string;
  label: string;
  icon: NavIconName;
  title?: string;
}

const NAV_SECTIONS: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
      { href: "/workflows", label: "Workflows", icon: "workflows" },
      { href: "/batches", label: "Batches", icon: "batches", title: "Batches (Multi-Task)" },
      { href: "/tasks", label: "Tasks", icon: "tasks" },
      { href: "/schedules", label: "Schedules", icon: "schedules" },
    ],
  },
  {
    label: "Platform",
    items: [
      { href: "/integrations", label: "Integrations", icon: "integrations" },
      { href: "/docs", label: "Docs & API", icon: "docs" },
      { href: "/settings", label: "Settings & MCP", icon: "settings" },
      { href: "/profile", label: "Profile", icon: "profile" },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap((section) => section.items);

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const handleLogout = async () => {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900 md:flex">
        <div className="flex h-16 items-center justify-between border-b border-gray-200 px-5 dark:border-gray-800">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500 text-white shadow-xs">
              <NavIcon name="brand" className="h-4 w-4 text-white" />
            </div>
            <span className="text-base font-bold tracking-tight">Taskware</span>
          </Link>
          <span className="rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gray-500 dark:border-gray-700 dark:bg-white/5 dark:text-gray-400">
            v1
          </span>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto p-3" aria-label="Main navigation">
          {NAV_SECTIONS.map((section) => (
            <div key={section.label} className="space-y-1">
              <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                {section.label}
              </div>
              {section.items.map((item) => {
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={item.title}
                    aria-current={active ? "page" : undefined}
                    className={`group relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
                      active
                        ? "bg-brand-500/10 font-semibold text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"
                        : "font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white"
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-brand-500"
                      />
                    )}
                    <NavIcon
                      name={item.icon}
                      className={`h-[18px] w-[18px] transition-colors ${
                        active
                          ? "text-brand-600 dark:text-brand-400"
                          : "text-gray-400 group-hover:text-gray-600 dark:text-gray-500 dark:group-hover:text-gray-200"
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="flex items-center justify-between gap-2 border-t border-gray-200 p-3 dark:border-gray-800">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="flex flex-1 items-center justify-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
          >
            <NavIcon name={theme === "light" ? "moon" : "sun"} className="h-4 w-4" />
            <span>Theme</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-gray-600 transition hover:bg-rose-500/10 hover:text-rose-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-gray-400 cursor-pointer"
          >
            <NavIcon name="logout" className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b border-gray-200 bg-white px-4 dark:border-gray-800 dark:bg-gray-900 md:hidden">
          <Link
            href="/dashboard"
            className="flex shrink-0 items-center gap-2"
            aria-label="Taskware Home"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-500 text-white">
              <NavIcon name="brand" className="h-3.5 w-3.5 text-white" />
            </div>
            <span className="text-sm font-bold tracking-tight">Taskware</span>
          </Link>
          <nav
            aria-label="Mobile navigation"
            className="flex flex-1 items-center gap-1.5 overflow-x-auto py-1"
          >
            {ALL_NAV_ITEMS.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.title}
                  aria-current={active ? "page" : undefined}
                  className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
                    active
                      ? "bg-brand-500/10 font-semibold text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"
                      : "text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/5"
                  }`}
                >
                  <NavIcon name={item.icon} className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-5 md:p-8">{children}</main>
      </div>
    </div>
  );
}
