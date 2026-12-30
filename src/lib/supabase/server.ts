import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseEnv } from "./env";

export const createClient = cache(async () => {
  const { url, anonKey, isConfigured } = getSupabaseEnv();

  if (!isConfigured) {
    return null;
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component where mutating cookies is not allowed.
          // Middleware handles session cookie refresh.
        }
      },
    },
  });
});

export const getServerUser = cache(async () => {
  const supabase = await createClient();
  if (!supabase) {
    return { supabase: null, user: null, error: null };
  }
  const { data, error } = await supabase.auth.getUser();
  return { supabase, user: data.user, error };
});

export const getServerProfile = cache(async (userId: string) => {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();
  return data;
});
