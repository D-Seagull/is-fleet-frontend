/**
 * Route visibility, shared by the two guards that enforce it: `src/proxy.ts`
 * (server-side redirect) and `src/components/auth-provider.tsx` (client-side).
 * They used to keep separate copies of the same list — one module so they
 * cannot drift apart.
 */

/**
 * Sign-in flow. Reachable while signed out; a signed-in visitor is bounced
 * into the app, since there is nothing for them to do here.
 */
export const AUTH_ROUTES = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
];

/**
 * Password recovery. Part of AUTH_ROUTES (no session needed), but unlike
 * /login and /register a signed-in visitor is NOT bounced into the app: a
 * person who clicks "Forgot password" or opens the reset e-mail while signed
 * in must be able to finish the reset. The pages end the session themselves
 * (forgot: sign out everywhere; reset: sign out this browser).
 */
export const RECOVERY_ROUTES = ["/forgot-password", "/reset-password"];

export function isRecoveryRoute(pathname: string): boolean {
  return RECOVERY_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

/**
 * Legal and store-compliance pages. Reachable by *everyone*, always — signed
 * in or not. Google Play and the App Store require the privacy policy and the
 * account-deletion instructions to be readable by a reviewer who never signs
 * in (and never installs the app), so these must never redirect: not to
 * /login when signed out, and not into the app when signed in.
 */
export const OPEN_ROUTES = [
  "/privacy",
  "/terms",
  "/delete-account",
  // Consent page from the driver-transfer SMS: a driver opens it on their
  // phone, usually with no web session — and a signed-in visitor (say, a
  // manager testing on their own phone) must not be bounced into the app.
  "/driver-transfer",
];

/**
 * Routes that exist for machines rather than people, and must never be
 * redirected. `/monitoring` is the Sentry tunnel: the browser posts error
 * events there so ad blockers cannot drop them. A signed-out visitor generates
 * exactly the errors worth having — a broken /login page means nobody can use
 * the app at all — and without this exemption the guard would answer those
 * posts with a 302 to /login and the events would be lost silently.
 */
export const INFRA_ROUTES = ["/monitoring"];

/**
 * Where each role lands after signing in (login, register, or opening an
 * auth page while already signed in). One map so the three entry points
 * cannot drift apart.
 */
const HOME_BY_ROLE: Record<string, string> = {
  ADMIN: "/admin",
  MANAGER: "/my-trucks",
  TEAMLEAD: "/managers",
};

export function homeRouteFor(role: string | null | undefined): string {
  return (role && HOME_BY_ROLE[role]) || "/trucks";
}

/** True for a path that must be served without any authentication check. */
export function isOpenRoute(pathname: string): boolean {
  return [...OPEN_ROUTES, ...INFRA_ROUTES].some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}
