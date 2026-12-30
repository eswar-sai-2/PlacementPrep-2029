import React from "react";
import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { getServerProfile, getServerUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const configured = isSupabaseConfigured();
  let userEmail: string | null = null;
  let userName: string | null = null;

  if (configured) {
    const { user, error: userError } = await getServerUser();

    if (user && !isInvalidRefreshTokenError(userError)) {
      userEmail = user.email ?? null;
      const profile = await getServerProfile(user.id);
      userName =
        profile?.full_name || (user.user_metadata?.full_name as string) || null;
    }
  }

  return (
    <AppShell
      isSupabaseConfigured={configured}
      userEmail={userEmail}
      userName={userName}
    >
      {!configured && <SetupBanner />}
      {children}
    </AppShell>
  );
}
