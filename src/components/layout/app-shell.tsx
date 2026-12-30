"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Compass,
  Database,
  FileText,
  LayoutDashboard,
  LogIn,
  LogOut,
  Map as MapIcon,
  Menu,
  RotateCcw,
  Settings,
  User,
  X,
  PlaySquare,
} from "lucide-react";
import { NAV_ITEMS, NAV_SECTIONS, type NavItem } from "@/lib/constants/navigation";
import { PREPARATION_TIME_ZONE } from "@/lib/constants/defaults";
import { cn } from "@/lib/utils/cn";
import { createClient } from "@/lib/supabase/client";

const iconMap: Record<NavItem["icon"], React.ComponentType<{ className?: string }>> = {
  "layout-dashboard": LayoutDashboard,
  "calendar-check": CalendarCheck,
  map: MapIcon,
  "book-open": BookOpen,
  youtube: PlaySquare,
  "file-text": FileText,
  "clipboard-check": ClipboardCheck,
  "rotate-ccw": RotateCcw,
  brain: Brain,
  "bar-chart-3": BarChart3,
  settings: Settings,
};

interface AppShellProps {
  children: React.ReactNode;
  isSupabaseConfigured: boolean;
  userEmail: string | null;
  userName: string | null;
}

export function AppShell({
  children,
  isSupabaseConfigured,
  userEmail,
  userName,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [todayLabel, setTodayLabel] = useState<string>("");

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTodayLabel(
      new Date().toLocaleDateString("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: PREPARATION_TIME_ZONE,
      })
    );
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setNotificationsOpen(false);
    setProfileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const currentNavItem =
    NAV_ITEMS.find((item) =>
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)
    ) ?? NAV_ITEMS[0];

  const displayName = userName?.trim() || userEmail?.split("@")[0] || "Guest Preview";
  const initials = displayName
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "PP";

  async function handleSignOut() {
    const supabase = createClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setProfileMenuOpen(false);
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen w-full bg-[#07111f] text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          "hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen shrink-0 border-r border-[#1c324f] bg-[#0b1829] transition-[width] duration-200",
          sidebarCollapsed ? "md:w-[76px]" : "md:w-[252px]"
        )}
      >
        {/* Brand */}
        <div
          className={cn(
            "flex h-16 items-center border-b border-[#1c324f] px-4",
            sidebarCollapsed ? "justify-center" : "justify-between"
          )}
        >
          <Link
            href="/"
            className="flex items-center gap-2.5 overflow-hidden"
            title="PlacementPrep 2029"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-teal-400 border border-teal-500/30">
              <Compass className="h-5 w-5" />
            </div>
            {!sidebarCollapsed && (
              <div className="flex flex-col leading-tight">
                <span className="text-sm font-semibold tracking-tight text-white">
                  PlacementPrep
                </span>
                <span className="text-[11px] font-medium text-teal-400">
                  Class of 2029
                </span>
              </div>
            )}
          </Link>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="rounded-lg p-1.5 text-[#8ba2be] hover:bg-[#142944] hover:text-white transition-colors cursor-pointer"
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Main navigation">
          {NAV_SECTIONS.map((section) => {
            const items = NAV_ITEMS.filter((i) => i.section === section);
            return (
              <div key={section} className="space-y-1">
                {!sidebarCollapsed && (
                  <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#647f9f]">
                    {section}
                  </p>
                )}
                {items.map((item) => {
                  const Icon = iconMap[item.icon];
                  const active =
                    item.href === "/"
                      ? pathname === "/"
                      : pathname.startsWith(item.href);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={cn(
                        "group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                        sidebarCollapsed && "justify-center px-2",
                        active
                          ? "bg-teal-500/15 text-teal-300 border border-teal-500/30"
                          : "text-slate-300 border border-transparent hover:bg-[#142944] hover:text-white"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          active
                            ? "text-teal-400"
                            : "text-[#8ba2be] group-hover:text-slate-100"
                        )}
                      />
                      {!sidebarCollapsed && (
                        <span className="flex-1 truncate">{item.label}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Footer / Expand trigger + Supabase status pill */}
        <div className="border-t border-[#1c324f] p-3">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="flex w-full items-center justify-center rounded-lg p-2 text-[#8ba2be] hover:bg-[#142944] hover:text-white transition-colors cursor-pointer"
              aria-label="Expand sidebar"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <Link
              href={isSupabaseConfigured ? "/settings" : "/settings#supabase-setup"}
              className="flex items-center gap-2.5 rounded-lg border border-[#1c324f] bg-[#0f2036] px-3 py-2 text-xs transition-colors hover:border-[#29466b]"
            >
              <Database
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  isSupabaseConfigured ? "text-emerald-400" : "text-amber-400"
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-slate-200">
                  {isSupabaseConfigured ? "Supabase Connected" : "DB Setup Pending"}
                </p>
                <p className="truncate text-[10px] text-[#8ba2be]">
                  {isSupabaseConfigured ? "Cloud sync enabled" : "Add keys in .env.local"}
                </p>
              </div>
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-[#1c324f] bg-[#0b1829] shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-[#1c324f] px-4">
              <Link href="/" className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/15 text-teal-400">
                  <Compass className="h-5 w-5" />
                </div>
                <div className="flex flex-col leading-tight">
                  <span className="text-sm font-semibold text-white">
                    PlacementPrep
                  </span>
                  <span className="text-[11px] font-medium text-teal-400">
                    Class of 2029
                  </span>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-[#8ba2be] hover:bg-[#142944] hover:text-white"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Mobile navigation">
              {NAV_SECTIONS.map((section) => {
                const items = NAV_ITEMS.filter((i) => i.section === section);
                return (
                  <div key={section} className="space-y-1">
                    <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#647f9f]">
                      {section}
                    </p>
                    {items.map((item) => {
                      const Icon = iconMap[item.icon];
                      const active =
                        item.href === "/"
                          ? pathname === "/"
                          : pathname.startsWith(item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                            active
                              ? "border border-teal-500/30 bg-teal-500/15 text-teal-300"
                              : "border border-transparent text-slate-300 hover:bg-[#142944] hover:text-white"
                          )}
                        >
                          <Icon
                            className={cn(
                              "h-4 w-4 shrink-0",
                              active ? "text-teal-400" : "text-[#8ba2be]"
                            )}
                          />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                );
              })}
            </nav>
            <div className="border-t border-[#1c324f] p-3">
              <Link
                href={isSupabaseConfigured ? "/settings" : "/settings#supabase-setup"}
                className="flex items-center gap-2.5 rounded-lg border border-[#1c324f] bg-[#0f2036] px-3 py-2 text-xs"
              >
                <Database
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    isSupabaseConfigured ? "text-emerald-400" : "text-amber-400"
                  )}
                />
                <span className="truncate font-medium text-slate-200">
                  {isSupabaseConfigured ? "Supabase Connected" : "DB Setup Pending"}
                </span>
              </Link>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#1c324f] bg-[#0b1829]/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1c324f] bg-[#0f2036] text-slate-200 hover:bg-[#142944] md:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-white sm:text-lg">
                {currentNavItem.label}
              </h1>
              <p className="hidden text-xs text-[#8ba2be] sm:block">
                {todayLabel || "Loading date..."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Notifications / Status Panel */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotificationsOpen((prev) => !prev)}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1c324f] bg-[#0f2036] text-slate-300 transition-colors hover:bg-[#142944] hover:text-white cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {!isSupabaseConfigured && (
                  <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-400" />
                )}
              </button>
              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-[#1c324f] bg-[#0f2036] p-4 shadow-xl shadow-black/40">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                      Alerts & Status
                    </span>
                  </div>
                  {!isSupabaseConfigured ? (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                      <p className="font-medium text-amber-200">
                        Database setup required
                      </p>
                      <p className="mt-1 text-amber-100/80">
                        Connect Supabase to enable sign-in, overdue task alerts, and revision reminders.
                      </p>
                      <Link
                        href="/settings#supabase-setup"
                        className="mt-2 inline-block font-semibold text-teal-300 hover:underline"
                      >
                        Open setup guide →
                      </Link>
                    </div>
                  ) : (
                    <p className="py-3 text-xs text-[#8ba2be]">
                      No overdue tasks or revision alerts right now. Alerts will populate automatically from your real Supabase records.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Profile Menu */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 rounded-lg border border-[#1c324f] bg-[#0f2036] py-1.5 pl-2 pr-2.5 text-left transition-colors hover:bg-[#142944] cursor-pointer"
                aria-label="Profile menu"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-teal-500/20 text-[11px] font-semibold text-teal-300">
                  {initials}
                </span>
                <span className="hidden max-w-[130px] truncate text-xs font-medium text-slate-200 sm:inline">
                  {displayName}
                </span>
              </button>
              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[#1c324f] bg-[#0f2036] p-2 shadow-xl shadow-black/40">
                  <div className="border-b border-[#1c324f] px-3 py-2.5">
                    <p className="truncate text-sm font-medium text-white">
                      {displayName}
                    </p>
                    <p className="truncate text-xs text-[#8ba2be]">
                      {userEmail ?? "Not signed in"}
                    </p>
                  </div>
                  <div className="mt-1 space-y-0.5">
                    <Link
                      href="/settings"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#142944]"
                    >
                      <User className="h-3.5 w-3.5 text-[#8ba2be]" />
                      Profile & Settings
                    </Link>
                    {userEmail ? (
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </button>
                    ) : (
                      <Link
                        href="/login"
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-teal-300 hover:bg-teal-500/10"
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        Sign In / Create Account
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Container */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
