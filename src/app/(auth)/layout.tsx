import React from "react";
import Link from "next/link";
import { Compass } from "lucide-react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#07111f] px-4 py-10">
      <Link
        href="/"
        className="mb-8 flex items-center gap-3 text-white transition-opacity hover:opacity-90"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/15 text-teal-400">
          <Compass className="h-5 w-5" />
        </div>
        <div className="flex flex-col leading-tight">
          <span className="text-base font-semibold tracking-tight">
            PlacementPrep 2029
          </span>
          <span className="text-xs text-teal-400">
            Personal Learning & Placement Tracker
          </span>
        </div>
      </Link>
      <div className="w-full max-w-md">{children}</div>
      <p className="mt-6 text-center text-xs text-[#647f9f]">
        Secured with Supabase Authentication & PostgreSQL Row Level Security
      </p>
    </div>
  );
}
