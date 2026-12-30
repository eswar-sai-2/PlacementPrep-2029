import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "./env";
import {
  isInvalidRefreshTokenError,
  isSupabaseAuthCookieName,
} from "./errors";

const AUTH_ROUTES = ["/login", "/signup", "/forgot-password", "/reset-password"];
const PUBLIC_PREFIXES = ["/auth/", "/_next/", "/favicon.ico"];

function clearSupabaseAuthCookies(request: NextRequest, response: NextResponse) {
  for (const cookie of request.cookies.getAll()) {
    if (isSupabaseAuthCookieName(cookie.name)) {
      request.cookies.delete(cookie.name);
      response.cookies.set(cookie.name, "", {
        path: "/",
        maxAge: 0,
        expires: new Date(0),
      });
    }
  }
}

export async function updateSession(request: NextRequest) {
  const { url, anonKey, isConfigured } = getSupabaseEnv();
  const { pathname } = request.nextUrl;

  // When Supabase credentials are not configured yet, allow inspecting the
  // application shell and setup instructions without blocking or faking auth.
  if (!isConfigured) {
    return NextResponse.next({ request });
  }

  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const isAuthRoute = AUTH_ROUTES.some((route) => pathname.startsWith(route));
  const isApiRoute = pathname.startsWith("/api/");
  const hasAuthCookies = request.cookies
    .getAll()
    .some((c) => isSupabaseAuthCookieName(c.name));

  let user = null;
  let invalidRefreshToken = false;

  // Only hit Supabase Auth if auth cookies are present; avoids spurious
  // refresh attempts when an anonymous visitor hits /login.
  if (hasAuthCookies) {
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      if (isInvalidRefreshTokenError(error)) {
        invalidRefreshToken = true;
      }
      user = null;
    } else {
      user = data.user;
    }
  }

  if (!user && isApiRoute) {
    if (invalidRefreshToken) {
      clearSupabaseAuthCookies(request, supabaseResponse);
    }
    return supabaseResponse;
  }

  if (!user && !isAuthRoute) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("redirectedFrom", pathname);
    if (invalidRefreshToken) {
      loginUrl.searchParams.set("error", "session_expired");
    }
    const redirectResponse = NextResponse.redirect(loginUrl);
    if (invalidRefreshToken) {
      clearSupabaseAuthCookies(request, redirectResponse);
    }
    return redirectResponse;
  }

  // If a stale/invalid refresh token cookie exists on an auth route (e.g. /login),
  // strip it immediately so subsequent requests do not repeat AuthApiError.
  if (!user && isAuthRoute && invalidRefreshToken) {
    clearSupabaseAuthCookies(request, supabaseResponse);
    return supabaseResponse;
  }

  if (user && isAuthRoute && !pathname.startsWith("/reset-password")) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    const redirectResponse = NextResponse.redirect(homeUrl);
    // Preserve any refreshed session cookies produced during getUser()
    for (const cookie of supabaseResponse.cookies.getAll()) {
      redirectResponse.cookies.set(cookie);
    }
    return redirectResponse;
  }

  return supabaseResponse;
}
