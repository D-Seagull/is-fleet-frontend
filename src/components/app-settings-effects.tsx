"use client";

import { useEffect } from "react";
import {
  useAppSettingsSocketSync,
  useLogoTheme,
  type LogoTheme,
} from "@/hooks/use-app-settings";

const FAVICONS: Partial<Record<LogoTheme, string>> = {
  christmas: "/NY/favicon-ny.ico",
};

/**
 * Next renders the standard icons from app/favicon.ico + app/icon.png (file
 * convention, see app/layout.tsx). For a seasonal theme we point those
 * <link rel="icon"> tags at the theme's favicon and put them back after.
 * Re-applied when Next swaps head tags on navigation.
 */
function applyFavicon(href: string | undefined) {
  document
    .querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')
    .forEach((link) => {
      if (link.dataset.stdHref === undefined) {
        link.dataset.stdHref = link.getAttribute("href") ?? "";
        link.dataset.stdType = link.getAttribute("type") ?? "";
      }
      const nextHref = href ?? link.dataset.stdHref;
      if (link.getAttribute("href") === nextHref) return;
      link.setAttribute("href", nextHref);
      const type = href ? "" : link.dataset.stdType;
      if (type) link.setAttribute("type", type);
      else link.removeAttribute("type");
    });
}

export function AppSettingsEffects() {
  useAppSettingsSocketSync();
  const theme = useLogoTheme();

  useEffect(() => {
    if (!theme) return;
    const href = FAVICONS[theme];
    applyFavicon(href);
    const observer = new MutationObserver(() => applyFavicon(href));
    observer.observe(document.head, { childList: true });
    return () => observer.disconnect();
  }, [theme]);

  return null;
}
