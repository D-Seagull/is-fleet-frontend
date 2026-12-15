"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { fullName, initials } from "@/lib/format";
import {
  ArrowLeft,
  Users,
  Plus,
  UserPlus,
  MoreVertical,
  Trash2,
  Search,
  Folder,
  Shield,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { GroupAvatarTrigger } from "@/components/group-avatar-trigger";
import { GroupActionsMenu } from "@/components/group-actions-menu";
import { StatusDot } from "@/components/status-dot";
import { LastSeen } from "@/components/last-seen";
import { UserCardDialog } from "@/components/user-card-dialog";
import { ConversationListSkeleton } from "@/components/chat-skeletons";
import {
  useConversations,
  useChatUser,
  useHideConversation,
  DirectMessage,
  type Conversation,
} from "@/hooks/use-direct-messages";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useChatInit } from "@/hooks/use-chat-init";
import { useAuthStore } from "@/store/auth";
import { getSocket } from "@/lib/socket";
import { isLooking } from "@/lib/is-looking";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { patchInfiniteMessage } from "@/lib/infinite-messages";
import { cn } from "@/lib/utils";
import { useSearchParams } from "next/navigation";
import {
  useGroupsForChat,
  useCreateGroup,
  useAddManagerToGroup,
  useGroup,
  useRemoveManagerFromGroup,
  useDeleteGroup,
  GroupMessage,
  type ManagerGroup,
} from "@/hooks/use-groups";
import { useTeamMembers } from "@/hooks/use-managers";
import { useDrivers } from "@/hooks/use-drivers";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useGroupUnreadSummary } from "@/hooks/use-group-unread";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConversationPane } from "@/components/conversation-pane";
import { useDmCacheSocketSync } from "@/hooks/use-dm-live";

// Overlay kebab (⋯) on a conversation / group row. Hidden until row-hover
// on desktop; always visible on touch devices where hover-intent doesn't
// exist. Uses Radix's recommended AlertDialogTrigger-inside-DropdownMenuItem
// pattern so the dropdown closes into the confirmation dialog cleanly and
// AlertDialogAction auto-dismisses the dialog when clicked.
function RowKebab({
  label,
  icon,
  confirmTitle,
  confirmDescription,
  onConfirm,
}: {
  label: string;
  icon: React.ReactNode;
  confirmTitle: string;
  confirmDescription: string;
  onConfirm: () => void;
}) {
  const tActions = useTranslations("common.actions");
  return (
    <AlertDialog>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={label}
            onClick={(e) => e.stopPropagation()}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md hover:bg-muted opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
          >
            <MoreVertical className="h-4 w-4 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          <AlertDialogTrigger asChild>
            <DropdownMenuItem
              onSelect={(e) => e.preventDefault()}
              className="text-destructive focus:text-destructive"
            >
              {icon}
              <span className="ml-2">{label}</span>
            </DropdownMenuItem>
          </AlertDialogTrigger>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {confirmDescription}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tActions("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
              {label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
  );
}

function ChatPageContent() {
  const t = useTranslations("chatPage");
  const tActions = useTranslations("common.actions");
  const tNav = useTranslations("nav");
  const tRoles = useTranslations("common.roles");
  const searchParams = useSearchParams();
  const userIdFromUrl = searchParams.get("userId");
  const groupIdFromUrl = searchParams.get("groupId");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(
    userIdFromUrl ?? null,
  );
  const [showConversations, setShowConversations] = useState(
    !userIdFromUrl && !groupIdFromUrl,
  );
  const selectedUserIdRef = useRef(selectedUserId);
  const selectedGroupIdRef = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const [activeTab, setActiveTab] = useState<"managers" | "drivers">(
    "managers",
  );
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(
    new Set(),
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(
    groupIdFromUrl ?? null,
  );
  // A sender clicked in a group thread → show their read-only mini profile.
  const [cardUserId, setCardUserId] = useState<string | null>(null);
  const [membersSheetOpen, setMembersSheetOpen] = useState(false);
  const [newMemberId, setNewMemberId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Pre-fetches conversations + dm/group/trip unread summaries in a single
  // round-trip and seeds the corresponding query caches, so the dependent
  // hooks below (useConversations, useDmUnreadSummary, etc.) read from
  // cache instantly on mount.
  useChatInit();
  const { data: conversations, isLoading: loadingConversations } =
    useConversations();
  const { data: chatUser } = useChatUser(selectedUserId ?? "");
  const { data: groups } = useGroupsForChat();
  const { data: teamMembers } = useTeamMembers();
  const { data: allDrivers } = useDrivers();
  const createGroup = useCreateGroup();
  const addMember = useAddManagerToGroup();
  const removeMember = useRemoveManagerFromGroup();
  const hideConversation = useHideConversation();
  const deleteGroup = useDeleteGroup();
  const { data: groupUnreadData } = useGroupUnreadSummary();
  const groupUnreadMap = new Map(
    (groupUnreadData?.items ?? []).map((g) => [g.groupId, g.unreadCount]),
  );
  const { data: selectedGroup } = useGroup(selectedGroupId ?? "");

  const selectedUser =
    conversations?.find((c) => c.user.id === selectedUserId)?.user ?? chatUser;

  // Unread first so chats with new messages never get lost in a long list,
  // then most-recent first.
  const byUnreadThenRecency = (a: Conversation, b: Conversation) => {
    const aUnread = a.unreadCount > 0 ? 0 : 1;
    const bUnread = b.unreadCount > 0 ? 0 : 1;
    if (aUnread !== bUnread) return aUnread - bUnread;
    return (
      new Date(b.lastMessage.createdAt).getTime() -
      new Date(a.lastMessage.createdAt).getTime()
    );
  };
  const managerConvs = (conversations ?? [])
    .filter(
      (c) =>
        c.user.isSystem || c.user.role === "MANAGER" || c.user.role === "TEAMLEAD",
    )
    .sort(byUnreadThenRecency);
  const driverConvs = (conversations ?? [])
    .filter((c) => c.user.role === "DRIVER")
    .sort(byUnreadThenRecency);

  // Live DM histories (new / read / deleted / edited) for the open chat.
  useDmCacheSocketSync();

  const searchQ = searchQuery.toLowerCase().trim();
  const filteredGroups = [
    ...(!searchQ
      ? (groups ?? [])
      : (groups ?? []).filter((g) => g.name.toLowerCase().includes(searchQ))),
  ].sort(
    // Groups with unread first, then their existing order.
    (a, b) =>
      ((groupUnreadMap.get(a.id) ?? 0) > 0 ? 0 : 1) -
      ((groupUnreadMap.get(b.id) ?? 0) > 0 ? 0 : 1),
  );
  const filteredManagerConvs = !searchQ
    ? managerConvs
    : managerConvs.filter((c) =>
        (fullName(c.user) || "").toLowerCase().includes(searchQ),
      );
  const filteredDriverConvs = !searchQ
    ? driverConvs
    : driverConvs.filter((c) =>
        (fullName(c.user) || "").toLowerCase().includes(searchQ),
      );

  // Teams-style search: when the user types a query, also surface company
  // members they haven't started a chat with yet — clicking opens a blank DM
  // ready for the first message.
  const matchesQuery = (
    name: string | null | undefined,
    phone: string | null | undefined,
    email: string | null | undefined,
  ) => {
    if (!searchQ) return false;
    return (
      (name ?? "").toLowerCase().includes(searchQ) ||
      (phone ?? "").includes(searchQuery) ||
      (email ?? "").toLowerCase().includes(searchQ)
    );
  };
  const managerConvIds = new Set(managerConvs.map((c) => c.user.id));
  const driverConvIds = new Set(driverConvs.map((c) => c.user.id));
  // Managers-tab mirrors Drivers: permanent "All team" directory under Recent.
  // Search narrows to matches; otherwise the full team minus users already in
  // Recent. ADMIN is a system role — managers don't chat with them, so drop
  // ADMIN from the directory (useTeamMembers keeps them for other pages).
  const extraTeamMembers = (teamMembers ?? []).filter((m) => {
    if (m.id === user?.id) return false;
    if (m.role === "ADMIN") return false;
    if (managerConvIds.has(m.id)) return false;
    if (!searchQ) return true;
    return matchesQuery(fullName(m), m.phone, m.email);
  });
  // Drivers-tab shows a permanent "All drivers" directory below "Recent".
  // Under a search query, filter to matches; otherwise show the full list
  // minus anyone who already has a conversation (they appear under Recent).
  const extraDrivers = (allDrivers ?? []).filter((d) => {
    if (d.id === user?.id) return false;
    if (driverConvIds.has(d.id)) return false;
    if (!searchQ) return true;
    return matchesQuery(fullName(d), d.phone, d.email);
  });

  type SearchableUser = {
    id: string;
    firstName: string;
    lastName: string | null;
    role: string;
    avatar?: string | null;
  };
  const renderUserButton = (u: SearchableUser) => (
    <button
      key={`find-${u.id}`}
      onClick={() => handleSelectUser(u.id)}
      className="w-full flex items-center gap-3 p-4 text-left hover:bg-muted/50 transition-colors"
    >
      <Avatar className="h-10 w-10 shrink-0">
        <AvatarImage src={u?.avatar ?? undefined} />
        <AvatarFallback className="bg-primary/10 text-primary">
          {initials(u)}
        </AvatarFallback>
      </Avatar>
      <div className="flex-1 min-w-0">
        <p className="font-medium truncate">{fullName(u) || u.role}</p>
        <p className="text-xs text-muted-foreground truncate capitalize">
          {u.role.toLowerCase()}
        </p>
      </div>
    </button>
  );

  type Conv = NonNullable<typeof conversations>[number];
  const renderConvButton = (conv: Conv) => {
    const hasUnread = conv.unreadCount > 0;
    return (
      <div key={conv.user.id} className="group relative">
        <button
          onClick={() => handleSelectUser(conv.user.id)}
          className={cn(
            "w-full flex items-center gap-3 p-4 pr-12 text-left hover:bg-muted/50 transition-colors",
            selectedUserId === conv.user.id && "bg-muted",
            hasUnread &&
              selectedUserId !== conv.user.id &&
              "bg-blue-100 hover:bg-blue-200/80 dark:bg-blue-900/50 dark:hover:bg-blue-900/70 border-l-4 border-l-blue-500 pl-3",
          )}
        >
          <span className="relative shrink-0">
            <Avatar className="h-10 w-10">
              <AvatarImage src={conv.user?.avatar ?? undefined} />
              <AvatarFallback className="bg-primary/10 text-primary">{initials(conv.user)}</AvatarFallback>
            </Avatar>
            <StatusDot
              user={conv.user}
              size="sm"
              className="absolute -bottom-0.5 -right-0.5"
            />
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              {hasUnread && (
                <span className="shrink-0 w-2 h-2 rounded-full bg-blue-500" />
              )}
              <p
                className={cn(
                  "truncate flex-1",
                  hasUnread ? "font-bold" : "font-medium",
                )}
              >
                {fullName(conv.user) || tRoles(conv.user.role)}
              </p>
              {hasUnread && (
                <span className="inline-flex items-center justify-center min-w-[16px] h-4 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold px-1 leading-none shrink-0">
                  {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                </span>
              )}
            </div>
            <p
              className={cn(
                "text-sm truncate",
                hasUnread
                  ? "text-foreground font-medium"
                  : "text-muted-foreground",
              )}
            >
              {conv.lastMessage.content}
            </p>
          </div>
        </button>
        <RowKebab
          label={t("deleteForMe")}
          icon={<Trash2 className="h-4 w-4" />}
          confirmTitle={t("deleteConvTitle")}
          confirmDescription={t("deleteConvDesc", {
            name: fullName(conv.user) || tRoles(conv.user.role),
          })}
          onConfirm={() => hideConversation.mutate(conv.user.id)}
        />
      </div>
    );
  };

  const renderGroupButton = (group: ManagerGroup) => {
    const unread = groupUnreadMap.get(group.id) ?? 0;
    const hasUnread = unread > 0;
    return (
      <div key={`group-${group.id}`} className="group relative">
        <button
          onClick={() => handleSelectGroup(group.id)}
          className={cn(
            "w-full flex items-center gap-3 p-4 pr-12 text-left hover:bg-muted/50 transition-colors",
            selectedGroupId === group.id && "bg-muted",
            hasUnread &&
              selectedGroupId !== group.id &&
              "bg-blue-100 hover:bg-blue-200/80 dark:bg-blue-900/50 dark:hover:bg-blue-900/70 border-l-4 border-l-blue-500 pl-3",
          )}
        >
          <Avatar className="h-10 w-10 shrink-0">
            <AvatarImage src={group.avatar ?? undefined} alt={group.name} />
            <AvatarFallback className="bg-primary/20 text-primary">
              {group.name ? group.name.charAt(0).toUpperCase() : "#"}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              {hasUnread && (
                <span className="shrink-0 w-2 h-2 rounded-full bg-blue-500" />
              )}
              <p
                className={cn(
                  "truncate flex-1",
                  hasUnread ? "font-bold" : "font-medium",
                )}
              >
                {group.name}
              </p>
              {hasUnread && (
                <span className="inline-flex items-center justify-center min-w-[16px] h-4 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold px-1 leading-none shrink-0">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground truncate">
              {t("membersCount", { count: group.managers.length })}
            </p>
          </div>
        </button>
        {group.createdBy === user?.id && (
          <RowKebab
            label={tActions("delete")}
            icon={<Trash2 className="h-4 w-4" />}
            confirmTitle={t("deleteGroupTitle", { name: group.name })}
            confirmDescription={t("deleteGroupDesc")}
            onConfirm={() =>
              deleteGroup.mutate(group.id, {
                onError: (err) => {
                  const msg =
                    (err as { response?: { data?: { message?: string } } })
                      ?.response?.data?.message ?? err.message;
                  toast.error(t("cannotDeleteGroup", { msg }));
                },
              })
            }
          />
        )}
      </div>
    );
  };

  useEffect(() => {
    selectedUserIdRef.current = selectedUserId;
  }, [selectedUserId]);

  useEffect(() => {
    selectedGroupIdRef.current = selectedGroupId;
  }, [selectedGroupId]);

  // Bell-notification clicks push `/chat?userId=X` even when we're already on
  // /chat. useState only reads the query on first mount, so without this
  // sync the URL changes but the sidebar stays put.
  useEffect(() => {
    if (userIdFromUrl && userIdFromUrl !== selectedUserId) {
      handleSelectUser(userIdFromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userIdFromUrl]);

  // When we arrive at /chat?userId=X (deep-link from /drivers or /managers),
  // switch the sidebar tab to match the target user's role so their row is
  // visible in the visible list. Waits for allDrivers/conversations to
  // resolve; falls back to a chatUser lookup for users the current viewer
  // has never messaged and who aren't in the drivers dropdown.
  useEffect(() => {
    if (!userIdFromUrl) return;
    const role =
      (allDrivers ?? []).find((d) => d.id === userIdFromUrl)?.role ??
      (conversations ?? []).find((c) => c.user.id === userIdFromUrl)?.user
        .role ??
      chatUser?.role;
    if (role === "DRIVER") setActiveTab("drivers");
    else if (role === "MANAGER" || role === "TEAMLEAD" || role === "ADMIN")
      setActiveTab("managers");
  }, [userIdFromUrl, allDrivers, conversations, chatUser]);

  useEffect(() => {
    if (groupIdFromUrl && groupIdFromUrl !== selectedGroupId) {
      handleSelectGroup(groupIdFromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupIdFromUrl]);

  // Keep the sidebar tab aligned with whoever is currently selected. Fires
  // on mount (URL-driven initial selection) and after handleSelectUser too,
  // so a bell click that reveals a manager auto-switches away from Drivers.
  // Deps use the raw query results (stable refs) instead of the per-render
  // driverConvs / managerConvs filters — otherwise every render creates a
  // fresh array reference and the effect re-fires, overriding any manual
  // tab click the user just made.
  useEffect(() => {
    if (!selectedUserId) return;
    const conv =
      conversations?.find((c) => c.user.id === selectedUserId)?.user ??
      (allDrivers ?? []).find((d) => d.id === selectedUserId) ??
      (teamMembers ?? []).find((m) => m.id === selectedUserId);
    if (conv) {
      setActiveTab(conv.role === "DRIVER" ? "drivers" : "managers");
    }
  }, [selectedUserId, conversations, allDrivers, teamMembers]);

  useEffect(() => {
    const socket = getSocket();
    const onNewDirect = (message: DirectMessage) => {
      const otherUserId =
        message.senderId === user?.id ? message.receiverId : message.senderId;
      // The open conversation marks it read itself (ConversationPane);
      // only while someone is looking — not a desktop left open aside.
      if (
        message.senderId !== user?.id &&
        selectedUserIdRef.current === message.senderId &&
        isLooking()
      ) {
        return;
      }
      // Bump the peer's row locally so it re-sorts to the top of Recent
      // and its lastMessage/unreadCount update without a network hit.
      // If the peer has no row yet — genuinely first message ever — we
      // fall back to refetching chat-init so a full Conversation object
      // (with user profile) enters the cache. On /chat the plain
      // ["conversations"] key is a no-op because useConversations is
      // disabled while chat-init owns the cache.
      const existing =
        queryClient.getQueryData<Conversation[]>(["conversations"]) ?? [];
      const alreadyKnown = existing.some((c) => c.user.id === otherUserId);

      if (alreadyKnown) {
        queryClient.setQueryData<Conversation[]>(["conversations"], (prev) => {
          if (!prev) return prev;
          const isIncoming = message.senderId !== user?.id;
          const patched = prev.map((c) =>
            c.user.id === otherUserId
              ? {
                  ...c,
                  lastMessage: message,
                  unreadCount: isIncoming
                    ? c.unreadCount + 1
                    : c.unreadCount,
                }
              : c,
          );
          return [...patched].sort(
            (a, b) =>
              new Date(b.lastMessage.createdAt).getTime() -
              new Date(a.lastMessage.createdAt).getTime(),
          );
        });
      } else {
        queryClient.invalidateQueries({ queryKey: ["chat-init"] });
        queryClient.invalidateQueries({ queryKey: ["conversations"] });
      }
    };
    const onGroupDeleted = ({ id, groupId }: { id: string; groupId: string }) => {
      queryClient.setQueryData<InfiniteData<GroupMessage[]>>(
        ["group-messages", groupId],
        (prev) =>
          patchInfiniteMessage(prev, id, (m) => ({
            ...m,
            content: "",
            deletedAt: new Date().toISOString(),
          })),
      );
    };
    const onGroupEdited = (updated: GroupMessage) => {
      queryClient.setQueryData<InfiniteData<GroupMessage[]>>(
        ["group-messages", updated.groupId],
        (prev) =>
          patchInfiniteMessage(prev, updated.id, (m) => ({ ...m, ...updated })),
      );
    };
    // Backend broadcasts group_deleted to `group:{id}` room and to each
    // member's `user:{memberId}` room after a successful delete. Drop the
    // row from the cache and clear selection if the open chat is the one
    // that vanished.
    const onGroupDeletedForAll = (payload: { id: string }) => {
      queryClient.setQueryData<ManagerGroup[]>(["manager-groups"], (prev) =>
        prev ? prev.filter((g) => g.id !== payload.id) : prev,
      );
      if (selectedGroupIdRef.current === payload.id) {
        setSelectedGroupId(null);
      }
    };
    // A new group I've just been added to arrives here; prepend so it
    // shows up at the top of the list. Guard against duplicates in case the
    // adder is also the caller of the mutation (their optimistic invalidate
    // may have already brought it in).
    const onGroupAdded = (group: ManagerGroup) => {
      queryClient.setQueryData<ManagerGroup[]>(["manager-groups"], (prev) => {
        if (!prev) return [group];
        if (prev.some((g) => g.id === group.id)) return prev;
        return [group, ...prev];
      });
    };
    // The group's name / avatar / member list was edited — swap the row
    // in place so every member's sidebar reflects the change instantly.
    const onGroupUpdated = (group: ManagerGroup) => {
      queryClient.setQueryData<ManagerGroup[]>(["manager-groups"], (prev) => {
        if (!prev) return prev;
        return prev.map((g) => (g.id === group.id ? group : g));
      });
    };
    // An existing group I'm already in gained a new member — patch the
    // managers list so the member count / avatars in the sidebar refresh.
    const onGroupMemberAdded = (payload: {
      groupId: string;
      manager: ManagerGroup["managers"][number]["manager"];
    }) => {
      queryClient.setQueryData<ManagerGroup[]>(["manager-groups"], (prev) => {
        if (!prev) return prev;
        return prev.map((g) => {
          if (g.id !== payload.groupId) return g;
          if (g.managers.some((m) => m.manager.id === payload.manager.id)) return g;
          return {
            ...g,
            managers: [
              ...g.managers,
              { id: `${payload.groupId}:${payload.manager.id}`, manager: payload.manager },
            ],
          };
        });
      });
    };
    socket.on("new_direct_message", onNewDirect);
    socket.on("group_message_deleted", onGroupDeleted);
    socket.on("group_message_edited", onGroupEdited);
    socket.on("group_deleted", onGroupDeletedForAll);
    socket.on("group_added", onGroupAdded);
    socket.on("group_updated", onGroupUpdated);
    socket.on("group_member_added", onGroupMemberAdded);
    return () => {
      // Pass specific callback — otherwise socket.off(event) wipes ALL
      // listeners for that event, including the global ones in AppLayoutInner.
      socket.off("new_direct_message", onNewDirect);
      socket.off("group_message_deleted", onGroupDeleted);
      socket.off("group_message_edited", onGroupEdited);
      socket.off("group_deleted", onGroupDeletedForAll);
      socket.off("group_added", onGroupAdded);
      socket.off("group_updated", onGroupUpdated);
      socket.off("group_member_added", onGroupMemberAdded);
    };
  }, [user?.id, queryClient]);

  const handleSelectUser = (userId: string) => {
    setSelectedUserId(userId);
    setSelectedGroupId(null);
    setShowConversations(false);
    setSearchQuery("");
  };

  const handleSelectGroup = (groupId: string) => {
    setSelectedGroupId(groupId);
    setSelectedUserId(null);
    setShowConversations(false);
    setSearchQuery("");
  };


  async function handleCreateGroup() {
    const name = newGroupName.trim();
    if (!name || selectedMemberIds.size === 0) return;
    const group = await createGroup.mutateAsync(name);
    await Promise.all(
      [...selectedMemberIds].map((managerId) =>
        addMember.mutateAsync({ groupId: group.id, managerId }),
      ),
    );
    setNewGroupName("");
    setSelectedMemberIds(new Set());
    setGroupDialogOpen(false);
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Список розмов */}
      <div
        className={cn(
          "border-r flex flex-col overflow-hidden",
          "md:w-80 md:flex",
          showConversations ? "flex w-full" : "hidden md:flex",
        )}
      >
        <div className="p-4 border-b shrink-0 space-y-3">
          <h2 className="font-semibold">{t("messagesTitle")}</h2>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t("searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-8 h-9"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-muted text-muted-foreground"
                aria-label={t("clearSearch")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        {searchQ ? (
          <div className="flex-1 overflow-y-auto">
            {/* ── Groups ───────────────────────────────────────────── */}
            <div className="px-4 pt-3 pb-1 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {t("groups")}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => setGroupDialogOpen(true)}
                title={t("createGroup")}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
            {filteredGroups.length > 0 ? (
              filteredGroups.map((group) => renderGroupButton(group))
            ) : (
              <p className="text-center text-muted-foreground/70 px-4 py-2 text-xs">
                {t("noMatchingGroups")}
              </p>
            )}

            {/* ── Direct messages (managers + drivers combined) ───── */}
            {(() => {
              const combinedConvs = [
                ...filteredManagerConvs,
                ...filteredDriverConvs,
              ].sort(byUnreadThenRecency);
              return (
                <>
                  <div className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider border-t mt-2">
                    {t("directMessages")}
                  </div>
                  {combinedConvs.length === 0 ? (
                    <p className="text-center text-muted-foreground/70 px-4 py-2 text-xs">
                      {t("noMatchingConversations")}
                    </p>
                  ) : (
                    combinedConvs.map((conv) => renderConvButton(conv))
                  )}
                </>
              );
            })()}

            {/* ── Find people (extras from company) ────────────────── */}
            {(extraTeamMembers.length > 0 || extraDrivers.length > 0) && (
              <>
                <div className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider border-t mt-2">
                  {t("findPeople")}
                </div>
                {extraTeamMembers.map((m) => renderUserButton(m))}
                {extraDrivers.map((d) => renderUserButton(d))}
              </>
            )}
          </div>
        ) : (
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "managers" | "drivers")}
          className="flex-1 flex flex-col overflow-hidden"
        >
          <TabsList className="mx-4 mt-2 grid grid-cols-2 shrink-0">
            <TabsTrigger value="managers" className="relative">
              {tNav("managers")}
              {managerConvs.some((c) => c.unreadCount > 0) && (
                <span className="ml-1.5 inline-block w-2 h-2 rounded-full bg-destructive" />
              )}
            </TabsTrigger>
            <TabsTrigger value="drivers" className="relative">
              {tNav("drivers")}
              {driverConvs.some((c) => c.unreadCount > 0) && (
                <span className="ml-1.5 inline-block w-2 h-2 rounded-full bg-destructive" />
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent
            value="managers"
            className="flex-1 overflow-y-auto m-0 data-[state=inactive]:hidden"
          >
            {/* Заголовок Groups з кнопкою "+" для створення нової групи */}
            <div className="px-4 pt-3 pb-1 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {t("groups")}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => setGroupDialogOpen(true)}
                title={t("createGroup")}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
            {filteredGroups.length > 0 ? (
              filteredGroups.map((group) => renderGroupButton(group))
            ) : searchQ ? (
              <p className="text-center text-muted-foreground/70 px-4 py-2 text-xs">
                {t("noMatchingGroups")}
              </p>
            ) : (
              <p className="text-center text-muted-foreground/70 px-4 py-2 text-xs">
                {t("noGroupsYet")}
              </p>
            )}

            {loadingConversations ? (
              <ConversationListSkeleton />
            ) : filteredManagerConvs.length === 0 &&
              extraTeamMembers.length === 0 ? (
              <p className="text-center text-muted-foreground p-4 text-sm">
                {searchQ ? t("noMatches") : t("noTeamMembers")}
              </p>
            ) : (
              <>
                {filteredManagerConvs.length > 0 && (
                  <>
                    <div className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider border-t mt-2">
                      {t("recent")}
                    </div>
                    {filteredManagerConvs.map((conv) => renderConvButton(conv))}
                  </>
                )}
                {extraTeamMembers.length > 0 && (
                  <>
                    <div className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider border-t mt-2">
                      {t("allTeam", { count: extraTeamMembers.length })}
                    </div>
                    {extraTeamMembers.map((m) => renderUserButton(m))}
                  </>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent
            value="drivers"
            className="flex-1 overflow-y-auto m-0 data-[state=inactive]:hidden"
          >
            {loadingConversations ? (
              <ConversationListSkeleton />
            ) : filteredDriverConvs.length === 0 &&
              extraDrivers.length === 0 ? (
              <p className="text-center text-muted-foreground p-4 text-sm">
                {searchQ ? t("noMatches") : t("noDrivers")}
              </p>
            ) : (
              <>
                {filteredDriverConvs.length > 0 && (
                  <>
                    <div className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("recent")}
                    </div>
                    {filteredDriverConvs.map((conv) => renderConvButton(conv))}
                  </>
                )}
                {extraDrivers.length > 0 && (
                  <>
                    <div className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider border-t mt-2">
                      {t("allDrivers", { count: extraDrivers.length })}
                    </div>
                    {extraDrivers.map((d) => renderUserButton(d))}
                  </>
                )}
              </>
            )}
          </TabsContent>
        </Tabs>
        )}
      </div>

      {/* Вікно повідомлень */}
      {selectedUser || selectedGroup ? (
        <ConversationPane
          key={selectedGroupId ? `g:${selectedGroupId}` : `u:${selectedUserId}`}
          target={
            selectedGroupId
              ? { kind: "group", groupId: selectedGroupId }
              : { kind: "dm", userId: selectedUserId ?? "" }
          }
          peer={selectedGroupId ? undefined : selectedUser}
          onOpenUser={handleSelectUser}
          onShowUserCard={setCardUserId}
          className={cn(
            "flex-1",
            !showConversations ? "flex" : "hidden md:flex",
          )}
          header={({ openAttachments, attachmentsCount }) => (
            <div className="p-4 border-b shrink-0 flex items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden shrink-0"
                onClick={() => setShowConversations(true)}
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
              {selectedGroup ? (
                <>
                  {/* Avatar is display-only here — edit actions live in the
                      "..." dropdown below so the header doesn't have two
                      separate edit affordances side by side. */}
                  <GroupAvatarTrigger group={selectedGroup} canEdit={false} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">
                      {selectedGroup.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("membersCount", {
                        count: selectedGroup.managers.length,
                      })}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    className="h-9 px-2 gap-1 text-muted-foreground"
                    title={t("attachments")}
                    onClick={openAttachments}
                  >
                    <Folder className="h-4 w-4" />
                    {attachmentsCount > 0 && (
                      <span className="text-[10px]">{attachmentsCount}</span>
                    )}
                  </Button>
                  <Sheet
                    open={membersSheetOpen}
                    onOpenChange={setMembersSheetOpen}
                  >
                    <SheetTrigger asChild>
                      <Button variant="ghost" size="icon" title={t("members")}>
                        <Users className="h-4 w-4" />
                      </Button>
                    </SheetTrigger>
                    <SheetContent>
                      <SheetHeader>
                        <SheetTitle>{selectedGroup.name}</SheetTitle>
                      </SheetHeader>
                      <div className="px-4 space-y-4 mt-4">
                        <div>
                          <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-2">
                            {t("membersHeading", {
                              count: selectedGroup.managers.length,
                            })}
                          </p>
                          <div className="space-y-1">
                            {selectedGroup.managers.map((gm) => {
                              const isSelf = gm.manager.id === user?.id;
                              return (
                                <div
                                  key={gm.id}
                                  className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/50"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isSelf) return;
                                      handleSelectUser(gm.manager.id);
                                      setMembersSheetOpen(false);
                                    }}
                                    disabled={isSelf}
                                    className="flex items-center gap-2 flex-1 min-w-0 text-left disabled:cursor-default"
                                  >
                                    <Avatar className="h-8 w-8 shrink-0">
                                      <AvatarFallback className="text-xs bg-primary/10 text-primary">
                                        {fullName(gm.manager)
                                          ?.slice(0, 2)
                                          .toUpperCase() ?? "??"}
                                      </AvatarFallback>
                                    </Avatar>
                                    <span className="flex-1 text-sm truncate flex items-center gap-1.5">
                                      {gm.manager.role === "TEAMLEAD" && (
                                        <Shield
                                          className="h-3.5 w-3.5 text-amber-500 shrink-0"
                                          aria-label={tRoles("TEAMLEAD")}
                                        />
                                      )}
                                      <span className="truncate">
                                        {fullName(gm.manager) || gm.manager.email}
                                      </span>
                                      {isSelf && (
                                        <span className="text-xs text-muted-foreground shrink-0">
                                          {t("you")}
                                        </span>
                                      )}
                                    </span>
                                  </button>
                                  {selectedGroup.createdBy === user?.id &&
                                    !isSelf && (
                                      <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7"
                                          >
                                            <MoreVertical className="h-4 w-4" />
                                          </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                          <DropdownMenuItem
                                            className="text-destructive focus:text-destructive"
                                            onClick={() =>
                                              removeMember.mutate({
                                                groupId: selectedGroup.id,
                                                managerId: gm.manager.id,
                                              })
                                            }
                                          >
                                            <Trash2 className="h-4 w-4 mr-2" />
                                            {tActions("remove")}
                                          </DropdownMenuItem>
                                        </DropdownMenuContent>
                                      </DropdownMenu>
                                    )}
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {selectedGroup.createdBy === user?.id && (
                          <div>
                            <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-2">
                              {t("addMember")}
                            </p>
                            <div className="flex gap-2">
                              <select
                                value={newMemberId ?? ""}
                                onChange={(e) =>
                                  setNewMemberId(e.target.value || null)
                                }
                                className="flex-1 h-9 rounded-md border bg-background px-2 text-sm"
                              >
                                <option value="">{t("selectMember")}</option>
                                {(teamMembers ?? [])
                                  .filter(
                                    (m) =>
                                      !selectedGroup.managers.some(
                                        (gm) => gm.manager.id === m.id,
                                      ),
                                  )
                                  .map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {fullName(m) || m.email}
                                    </option>
                                  ))}
                              </select>
                              <Button
                                size="sm"
                                disabled={!newMemberId || addMember.isPending}
                                onClick={async () => {
                                  if (!newMemberId) return;
                                  await addMember.mutateAsync({
                                    groupId: selectedGroup.id,
                                    managerId: newMemberId,
                                  });
                                  setNewMemberId(null);
                                }}
                              >
                                <UserPlus className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </SheetContent>
                  </Sheet>
                  <GroupActionsMenu
                    group={selectedGroup}
                    canEdit={
                      !!user &&
                      (user.role === "ADMIN" ||
                        user.role === "TEAMLEAD" ||
                        selectedGroup.createdBy === user.id ||
                        selectedGroup.managers.some(
                          (m) => m.manager.id === user.id,
                        ))
                    }
                  />
                </>
              ) : selectedUser ? (
                <>
                  {/* Click the peer's avatar/name → read-only mini profile */}
                  <button
                    type="button"
                    onClick={() =>
                      selectedUserId && setCardUserId(selectedUserId)
                    }
                    className="flex flex-1 min-w-0 items-center gap-3 text-left"
                  >
                    <span className="relative shrink-0">
                      <Avatar className="h-9 w-9">
                        <AvatarImage src={selectedUser?.avatar ?? undefined} />
                        <AvatarFallback className="bg-primary/10 text-primary">{initials(selectedUser)}</AvatarFallback>
                      </Avatar>
                      <StatusDot
                        user={selectedUser}
                        size="sm"
                        className="absolute -bottom-0.5 -right-0.5"
                      />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">
                        {fullName(selectedUser) || t("noName")}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {tRoles(selectedUser.role)}
                        <LastSeen
                          user={selectedUser}
                          className="before:content-['-'] before:mx-1.5"
                        />
                      </p>
                    </div>
                  </button>
                  <Button
                    variant="ghost"
                    className="h-9 px-2 gap-1 text-muted-foreground"
                    title={t("attachments")}
                    onClick={openAttachments}
                  >
                    <Folder className="h-4 w-4" />
                    {attachmentsCount > 0 && (
                      <span className="text-[10px]">{attachmentsCount}</span>
                    )}
                  </Button>
                </>
              ) : null}
            </div>
          )}
        />
      ) : (
        <div
          className={cn(
            "flex-1 items-center justify-center text-muted-foreground",
            !showConversations ? "flex" : "hidden md:flex",
          )}
        >
          {t("emptyState")}
        </div>
      )}

      <Dialog open={groupDialogOpen} onOpenChange={setGroupDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("createGroup")}</DialogTitle>
            <DialogDescription>{t("createGroupDesc")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="group-name">{t("groupNameLabel")}</Label>
              <Input
                id="group-name"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder={t("groupNamePlaceholder")}
              />
            </div>
            <div className="space-y-2">
              <Label>
                {t("membersSelected", { count: selectedMemberIds.size })}
              </Label>
              <ScrollArea className="h-60 rounded border">
                <div className="p-2">
                  {(teamMembers ?? [])
                    .filter((m) => m.id !== user?.id)
                    .map((m) => (
                      <label
                        key={m.id}
                        className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/50 cursor-pointer"
                      >
                        <Checkbox
                          checked={selectedMemberIds.has(m.id)}
                          onCheckedChange={(checked) => {
                            setSelectedMemberIds((prev) => {
                              const next = new Set(prev);
                              if (checked) next.add(m.id);
                              else next.delete(m.id);
                              return next;
                            });
                          }}
                        />
                        <span className="text-sm">{fullName(m) || m.email}</span>
                      </label>
                    ))}
                </div>
              </ScrollArea>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setGroupDialogOpen(false)}
            >
              {tActions("cancel")}
            </Button>
            <Button
              onClick={handleCreateGroup}
              disabled={
                !newGroupName.trim() ||
                selectedMemberIds.size === 0 ||
                createGroup.isPending ||
                addMember.isPending
              }
            >
              {createGroup.isPending || addMember.isPending
                ? t("creating")
                : t("create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* Click a group sender's name/avatar → read-only mini profile */}
      <UserCardDialog userId={cardUserId} onClose={() => setCardUserId(null)} />
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense>
      <ChatPageContent />
    </Suspense>
  );
}
