export function isInvalidRefreshTokenError(
  error: { code?: string; message?: string; status?: number } | null | undefined
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toLowerCase();
  const msg = (error.message ?? "").toLowerCase();

  return (
    code === "refresh_token_not_found" ||
    code === "refresh_token_already_used" ||
    msg.includes("invalid refresh token") ||
    msg.includes("refresh token not found") ||
    msg.includes("refresh token already used")
  );
}

export function isSupabaseAuthCookieName(name: string): boolean {
  // Matches @supabase/ssr auth cookie naming: sb-<project-ref>-auth-token(.0, .1, ...)
  return name.startsWith("sb-") && name.includes("-auth-token");
}

export function formatSupabaseError(
  error: { code?: string; message?: string; details?: string } | null | undefined
): string {
  if (!error) return "An unexpected database error occurred. Please retry.";

  const code = error.code ?? "";
  const message = error.message ?? "Unknown database error.";
  const lower = message.toLowerCase();

  if (code === "42501") {
    if (lower.includes("permission denied for table") || lower.includes("permission denied for schema")) {
      return `PostgreSQL privilege error (42501): ${message}. Run supabase/migrations/002_grant_authenticated_privileges.sql in your Supabase SQL Editor to grant SELECT/INSERT/UPDATE/DELETE to the authenticated role.`;
    }
    if (lower.includes("row-level security")) {
      return `Row Level Security policy rejected this action (42501): ${message}. Verify you are signed in to the account that owns this record.`;
    }
    return `Permission denied (42501): ${message}`;
  }

  if (code === "23503") {
    return `Invalid reference / foreign key (23503): ${message}`;
  }

  if (code === "23514") {
    return `Validation constraint failed (23514): ${message}`;
  }

  if (code === "23505") {
    return `Duplicate record (23505): ${message}`;
  }

  if (code === "22P02") {
    return `Invalid input format (22P02): ${message}`;
  }

  return code ? `Database error (${code}): ${message}` : message;
}
