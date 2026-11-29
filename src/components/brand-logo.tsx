"use client";

import { cn } from "@/lib/utils";
import { useLogoTheme, type LogoTheme } from "@/hooks/use-app-settings";

/** [for light surfaces, for dark surfaces] per logo theme. */
const LOGOS: Record<LogoTheme, { dark: string; light: string }> = {
  standard: { dark: "/logo-dark.svg", light: "/logo-light.svg" },
  christmas: { dark: "/NY/logo-ny.webp", light: "/NY/logo-ny-on-dark.webp" },
};

/**
 * IS Fleet wordmark. Renders the dark-text lockup in light theme and the
 * white one in dark. Which set (standard / christmas) is a platform setting
 * the ADMIN flips in "App settings" (GET /app-settings). Plain <img> — the
 * files are vector or pre-sized, next/image buys nothing. Pass a height
 * utility (e.g. `h-12`).
 */
export function BrandLogo({
  className,
  onDark = false,
}: {
  className?: string;
  /** Always the white lockup — for dark surfaces like the nav rail. */
  onDark?: boolean;
}) {
  const theme = useLogoTheme();
  const set = LOGOS[theme ?? "standard"];
  // Until the setting is known keep the space but show nothing, so a
  // seasonal logo doesn't flash the standard one first.
  const hidden = theme === null && "invisible";

  if (onDark) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={set.light}
        alt="IS Fleet"
        className={cn("block w-auto max-w-none object-contain", hidden, className)}
      />
    );
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={set.dark}
        alt="IS Fleet"
        className={cn("block w-auto object-contain dark:hidden", hidden, className)}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={set.light}
        alt="IS Fleet"
        className={cn("hidden w-auto object-contain dark:block", hidden, className)}
      />
    </>
  );
}
