import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";

export function SetupBanner() {
  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-100 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div>
          <p className="font-medium text-amber-200">
            Supabase is not connected yet — read-only Stage 1 preview
          </p>
          <p className="mt-0.5 text-xs text-amber-100/80">
            Authentication and cloud persistence are disabled until you add{" "}
            <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[11px] text-amber-200">
              NEXT_PUBLIC_SUPABASE_URL
            </code>{" "}
            and{" "}
            <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[11px] text-amber-200">
              NEXT_PUBLIC_SUPABASE_ANON_KEY
            </code>{" "}
            to <code className="font-mono text-[11px]">.env.local</code> and run the SQL migration.
          </p>
        </div>
      </div>
      <Link
        href="/settings#supabase-setup"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/30"
      >
        Setup Guide
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
