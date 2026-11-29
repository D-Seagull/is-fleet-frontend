"use client";

import { cn } from "@/lib/utils";
import { useLogoTheme, type LogoTheme } from "@/hooks/use-app-settings";

/**
 * Files per logo theme (dark = for light surfaces, light = for dark ones).
 * `zoom` keeps every set as wide as the standard lockup at the same height
 * class: the standard SVG is 6.15:1, the Christmas art 4.56:1 (the hat adds
 * height), so unzoomed it came out ~25% smaller (sidebar slot is 111px).
 */
const LOGOS: Record<LogoTheme, { dark: string; light: string; zoom?: number }> = {
  standard: { dark: "/logo-dark.svg", light: "/logo-light.svg" },
  christmas: {
    dark: "/NY/logo-ny.webp",
    light: "/NY/logo-ny-on-dark.webp",
    zoom: 1.35,
  },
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
  // CSS zoom (not transform) so the layout box grows with the image.
  const style = set.zoom ? { zoom: set.zoom } : undefined;

  if (onDark) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={set.light}
        alt="IS Fleet"
        style={style}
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
        style={style}
        className={cn("block w-auto object-contain dark:hidden", hidden, className)}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={set.light}
        alt="IS Fleet"
        style={style}
        className={cn("hidden w-auto object-contain dark:block", hidden, className)}
      />
    </>
  );
}
