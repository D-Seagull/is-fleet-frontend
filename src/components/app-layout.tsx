"use client";

import { Fragment } from "react";
import { useTranslations, useLocale } from "next-intl";
import {
  SidebarProvider,
  SidebarInset,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { truckHref } from "@/lib/truck-link";
import { usePageVersion } from "@/lib/fresh-page";
import { useQueryClient } from "@tanstack/react-query";
import { BrandLogo } from "@/components/brand-logo";
import { TruckSwappedNotice } from "@/components/truck-swapped-notice";
import { ThemeToggle } from "@/components/theme-toggle";
import { BugReportButton } from "@/components/bug-report-button";
import { GlobalSearch } from "@/components/global-search";
import { fullName } from "@/lib/format";
import {
  Truck,
  BookMarked,
  Users,
  MessageSquare,
  Settings,
  Headset,
  Route,
  SquareKanban,
  Bell,
} from "lucide-react";
import { NavItem } from "@/components/app-sidebar";
import { useAuthStore } from "@/store/auth";
import { useMyTrucks } from "@/hooks/use-trucks";
import { useUnreadSummary, useUnreadSocketSync } from "@/hooks/use-unread";
import { useTaskbarBadge } from "@/lib/desktop-badge";
import { TripStatusNotices } from "@/components/trip-status-notices";
import { DownloadStatus } from "@/components/download-status";
import {
  useDmUnreadSummary,
  useDmUnreadSocketSync,
} from "@/hooks/use-dm-unread";
import {
  useGroupUnreadSummary,
  useGroupUnreadSocketSync,
} from "@/hooks/use-group-unread";
import { useTruckChangedSync } from "@/hooks/use-trucks";
import { useTripUpdatedSync } from "@/hooks/use-trips";
import { useSocketResync } from "@/hooks/use-socket-resync";
import { useTabVisibilityPresence } from "@/hooks/use-tab-visibility-presence";
import { useInAppNotices } from "@/hooks/use-in-app-notices";
import { useBrowserTimezoneSync } from "@/hooks/use-timezone-sync";
import { useUserStatusSync } from "@/hooks/use-user-status-sync";
import { usePresenceSync } from "@/hooks/use-presence";
import { useAutoAway } from "@/hooks/use-auto-away";
import { useChatSoundSync } from "@/hooks/use-chat-sound";
import { AlarmNoticeOverlay } from "@/components/alarm-notice-overlay";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { cn } from "@/lib/utils";

// Base nav — items visible to every signed-in role. Managers + Settings
// land here too but get filtered out below for non-TEAMLEAD users so the
// teamlead doesn't share a deduplicated list with every viewer.
// `navKey` is a stable i18n key (translated at render); href is the stable
// identity used for role-filtering and badge injection.
type NavDef = {
  navKey:
    | "planner"
    | "trucks"
    | "trips"
    | "drivers"
    | "managers"
    | "chat"
    | "settings"
    | "myTrucks";
  href: string;
  icon: NavItem["icon"];
};
const BASE_NAV: NavDef[] = [
  { navKey: "planner", href: "/planner", icon: SquareKanban },
  { navKey: "trucks", href: "/trucks", icon: Truck },
  { navKey: "trips", href: "/trips", icon: Route },
  { navKey: "drivers", href: "/drivers", icon: Users },
  { navKey: "managers", href: "/managers", icon: Headset },
  { navKey: "chat", href: "/chat", icon: MessageSquare },
  { navKey: "settings", href: "/settings", icon: Settings },
];

// Routes that only TEAMLEAD should see in the sidebar. Routes stay live
// for everyone (the backend already gates writes) — this is purely a
// navigation-affordance filter.
const TEAMLEAD_ONLY = new Set(["/managers", "/settings"]);

/** Taskbar counter for roles without the bell (chat unread only). */
function TaskbarBadge({ count }: { count: number }) {
  useTaskbarBadge(count);
  return null;
}

// Each bell row says where the message is: a coloured stripe, a light tint
// and a coloured icon — trip chat / direct / group at a glance. Same colours
// as the driver and manager apps.
const BELL_ROW =
  "w-full text-left px-3 py-2.5 border-l-[3px] transition-colors";
const BELL_KIND = {
  trip: "border-l-blue-500 bg-blue-500/[0.06] hover:bg-blue-500/15",
  dm: "border-l-emerald-500 bg-emerald-500/[0.06] hover:bg-emerald-500/15",
  group: "border-l-violet-500 bg-violet-500/[0.06] hover:bg-violet-500/15",
} as const;

function UnreadBell() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const t = useTranslations("notifications");
  const tRoles = useTranslations("common.roles");
  const dfLocale = dateFnsLocale(useLocale());
  const { data } = useUnreadSummary();
  useUnreadSocketSync();
  useTruckChangedSync();
  const { data: dmData } = useDmUnreadSummary();

  const { data: groupData } = useGroupUnreadSummary();

  const tripTotal = data?.total ?? 0;
  const items = data?.items ?? [];
  const dmTotal = dmData?.total ?? 0;
  const dmItems = dmData?.items ?? [];
  const groupTotal = groupData?.total ?? 0;
  const groupItems = groupData?.items ?? [];
  const total = tripTotal + dmTotal + groupTotal;
  // Desktop shell: same total as a red counter on the taskbar icon.
  useTaskbarBadge(total);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className="relative flex h-9 w-9 items-center justify-center rounded-xl hover:bg-secondary transition-colors"
          aria-label={t("unreadMessages")}
        >
          <Bell className="h-5 w-5 text-muted-foreground" />
          {total > 0 && (
            <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center px-0.5 leading-none">
              {total > 99 ? "99+" : total}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="px-3 py-2.5 border-b">
          <p className="text-sm font-semibold">
            {total > 0 ? t("unreadCount", { count: total }) : t("allCaughtUp")}
          </p>
        </div>
        {total === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            {t("noUnread")}
          </p>
        ) : (
          <ul className="max-h-80 overflow-y-auto divide-y">
            {items.map((item) => (
              <li key={`trip-${item.truckId}`}>
                <button
                  className={cn(BELL_ROW, BELL_KIND.trip)}
                  onClick={() => {
                    const tab = item.activeTripUnread > 0 ? "chat" : "trips";
                    router.push(truckHref(queryClient, item.truckId, tab));
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-sm">
                      <Truck className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                      <span className="truncate">{item.plate}</span>
                    </span>
                    <span
                      className={cn(
                        "text-xs font-bold px-1.5 py-0.5 rounded-full",
                        item.activeTripUnread > 0
                          ? "bg-destructive/10 text-destructive"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {item.totalUnread}
                    </span>
                  </div>
                  {item.latestMessage && (
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">
                      <span className="font-medium text-foreground/70">
                        {item.latestMessage.senderName}:
                      </span>{" "}
                      {item.latestMessage.content}
                    </p>
                  )}
                  {item.latestMessage && (
                    <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                      {formatDistanceToNow(
                        new Date(item.latestMessage.createdAt),
                        { addSuffix: true, locale: dfLocale },
                      )}
                    </p>
                  )}
                </button>
              </li>
            ))}
            {dmItems.map((conv) => (
              <li key={`dm-${conv.user.id}`}>
                <button
                  className={cn(BELL_ROW, BELL_KIND.dm)}
                  onClick={() => router.push(`/chat?userId=${conv.user.id}`)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-sm">
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      <span className="truncate">
                        {fullName(conv.user) || tRoles(conv.user.role)}
                      </span>
                    </span>
                    <span className="text-xs font-bold px-1.5 py-0.5 rounded-full bg-destructive/10 text-destructive">
                      {conv.unreadCount}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">
                    {conv.lastMessage.content}
                  </p>
                  <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                    {formatDistanceToNow(new Date(conv.lastMessage.createdAt), {
                      addSuffix: true,
                      locale: dfLocale,
                    })}
                  </p>
                </button>
              </li>
            ))}
            {groupItems.map((g) => (
              <li key={`group-${g.groupId}`}>
                <button
                  className={cn(BELL_ROW, BELL_KIND.group)}
                  onClick={() => router.push(`/chat?groupId=${g.groupId}`)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-sm">
                      <Users className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                      <span className="truncate">{g.name}</span>
                    </span>
                    <span className="text-xs font-bold px-1.5 py-0.5 rounded-full bg-destructive/10 text-destructive">
                      {g.unreadCount}
                    </span>
                  </div>
                  {g.latestMessage && (
                    <>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        <span className="font-medium text-foreground/70">
                          {g.latestMessage.senderName}:
                        </span>{" "}
                        {g.latestMessage.content}
                      </p>
                      <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                        {formatDistanceToNow(
                          new Date(g.latestMessage.createdAt),
                          { addSuffix: true, locale: dfLocale },
                        )}
                      </p>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

// Logo doubles as a sidebar toggle. Lives in its own component so it can read
// the sidebar context (useSidebar must be called under SidebarProvider).
function HeaderLogo() {
  const { toggleSidebar } = useSidebar();
  return (
    <button
      type="button"
      onClick={toggleSidebar}
      aria-label="Toggle Sidebar"
      className="flex items-center rounded-md transition-opacity hover:opacity-80"
    >
      <BrandLogo className="h-5" />
    </button>
  );
}

function AppLayoutInner({ children }: { children: React.ReactNode }) {
  const tNav = useTranslations("nav");
  const pageVersion = usePageVersion((s) => s.version);
  const user = useAuthStore((s) => s.user);
  const isManagerRole = user?.role === "MANAGER";
  const isTeamlead = user?.role === "TEAMLEAD";
  const isManager = isManagerRole || isTeamlead || user?.role === "ADMIN";

  // While this window is in use the backend holds the person's pushes back
  // (their phone stays quiet) and sends the news here as in-app notices.
  useTabVisibilityPresence();
  useInAppNotices();
  // Push the browser's IANA timezone so backend can interpret alarm
  // wall-clock times on the target user's clock.
  useBrowserTimezoneSync();
  // Global DM/group unread socket sync — always live, regardless of which
  // page the user is on. Trip socket sync stays inside UnreadBell because
  // it already works there.
  useDmUnreadSocketSync();
  useGroupUnreadSocketSync();
  // Audible ping on incoming DM / group message / freshly-created group.
  useChatSoundSync();
  // Live presence dots — patches every cached user payload when a
  // teammate flips Online/Busy/Sleep, so other sessions stop needing
  // a full reload to see the change.
  useUserStatusSync();
  // Maintains the Set of currently-online teammate IDs so StatusDot
  // can render OFFLINE when someone logs out / closes the app.
  usePresenceSync();
  // Auto-AWAY after 15 min of input silence (managers/teamleads/admins
  // only — bails inside the hook for drivers).
  useAutoAway();
  // Live trip-status sync — a trip change (status/info/driver) refreshes the
  // truck lists too, so a truck card's status badge updates without a reload.
  useTripUpdatedSync();
  // Socket never stays dead, and refetches what it missed while it was.
  useSocketResync();

  const { data: myTrucks } = useMyTrucks();
  const hasMyTrucks = (myTrucks?.length ?? 0) > 0;
  const { data: dmData } = useDmUnreadSummary();
  const { data: groupData } = useGroupUnreadSummary();
  const dmTotal = dmData?.total ?? 0;
  const groupTotal = groupData?.total ?? 0;
  const chatBadge = dmTotal + groupTotal;

  const showMyTrucks = isManagerRole || (isTeamlead && hasMyTrucks);

  const baseNav: NavDef[] = showMyTrucks
    ? [
        { navKey: "myTrucks", href: "/my-trucks", icon: BookMarked } as NavDef,
        ...BASE_NAV,
      ]
    : BASE_NAV;
  const navItems: NavItem[] = baseNav
    .filter((item) => isTeamlead || !TEAMLEAD_ONLY.has(item.href))
    .map((item) => ({
      title: tNav(item.navKey),
      href: item.href,
      icon: item.icon,
      ...(item.href === "/chat" ? { badge: chatBadge } : {}),
    }));

  return (
    <SidebarProvider defaultOpen={true}>
      {/* The rail runs the full window height (its wordmark heads it); the
          header spans only the content to its right. */}
      <AppSidebar navItems={navItems} />
      <SidebarInset className="flex h-svh flex-col min-w-0 overflow-hidden">
        <header className="grid h-14 shrink-0 grid-cols-[1fr_auto] md:grid-cols-[1fr_minmax(0,440px)_1fr] items-center gap-4 border-b bg-background px-4">
          <div className="flex items-center gap-2">
            {/* Phones: the rail is a drawer, so the wordmark lives here. */}
            <span className="md:hidden">
              <HeaderLogo />
            </span>
            <SidebarTrigger className="text-muted-foreground" />
          </div>
          {isManager ? (
            <div className="hidden md:flex justify-center">
              <GlobalSearch />
            </div>
          ) : (
            <div className="hidden md:block" />
          )}
          <div className="flex items-center justify-end gap-1">
            <BugReportButton />
            {isManager ? <UnreadBell /> : <TaskbarBadge count={chatBadge} />}
            {/* Colored trip-status banners (driver accepted / on the way …). */}
            {isManager && <TripStatusNotices />}
            {/* "Preparing → Downloading → Saved" toast for file downloads. */}
            <DownloadStatus />
            <ThemeToggle />
          </div>
        </header>
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <Fragment key={pageVersion}>{children}</Fragment>
        </main>
      </SidebarInset>
      {/* Fires when one of the user's alarms is due (cron → socket). */}
      <AlarmNoticeOverlay />
      {/* Хтось інший перецепив рейс цього менеджера на іншу машину. */}
      <TruckSwappedNotice />
    </SidebarProvider>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppLayoutInner>{children}</AppLayoutInner>;
}
