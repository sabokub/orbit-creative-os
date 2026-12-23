import { NextRequest, NextResponse } from "next/server";

/**
 * Orbit access guard: HTTP Basic Auth on every page and API route.
 *
 * Password: ORBIT_ACCESS_PASSWORD (Vercel env). Any username is accepted.
 * The browser asks once and then sends the credentials on every same-origin
 * request, so client-side fetch("/api/...") calls keep working unchanged.
 *
 * Fail closed on Vercel: without a configured password, the app answers 503
 * instead of exposing studio data. Local dev (no VERCEL env) stays open.
 *
 * Exempt: endpoints that already carry their own server-to-server secret
 * (ORBIT_INGEST_SECRET), so external integrations are not broken.
 */

const EXEMPT_PREFIXES = ["/api/integrations/claude-code/progress"];

export function timingSafeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function passwordFromAuthHeader(header: string | null): string | null {
  if (!header || !header.startsWith("Basic ")) return null;
  try {
    const decoded = atob(header.slice(6).trim());
    const sep = decoded.indexOf(":");
    return sep === -1 ? null : decoded.slice(sep + 1);
  } catch {
    return null;
  }
}

export function checkAccess(
  pathname: string,
  authHeader: string | null,
  env: { ORBIT_ACCESS_PASSWORD?: string; VERCEL?: string }
): "allow" | "challenge" | "unconfigured" {
  if (EXEMPT_PREFIXES.some((p) => pathname.startsWith(p))) return "allow";
  const expected = env.ORBIT_ACCESS_PASSWORD;
  if (!expected) return env.VERCEL ? "unconfigured" : "allow";
  const provided = passwordFromAuthHeader(authHeader);
  return provided !== null && timingSafeEqual(provided, expected) ? "allow" : "challenge";
}

export function middleware(req: NextRequest) {
  const result = checkAccess(req.nextUrl.pathname, req.headers.get("authorization"), {
    ORBIT_ACCESS_PASSWORD: process.env.ORBIT_ACCESS_PASSWORD,
    VERCEL: process.env.VERCEL,
  });
  if (result === "allow") return NextResponse.next();
  if (result === "unconfigured") {
    return new NextResponse("Orbit verrouillé : ORBIT_ACCESS_PASSWORD n'est pas configuré sur Vercel.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new NextResponse("Accès Orbit protégé.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Orbit", charset="UTF-8"', "Content-Type": "text/plain; charset=utf-8" },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
