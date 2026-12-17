"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { bumpMyTruck } from "@/hooks/use-trucks";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import {
  ChevronDown,
  FolderOpen,
  History,
  Loader2,
  MessageSquare,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { enqueueMessage } from "@/lib/message-outbox";
import { fullName } from "@/lib/format";
import {
  appendInfiniteMessage,
  filterInfinitePages,
  mapInfinitePages,
  patchInfiniteMessage,
} from "@/lib/infinite-messages";
import { getSocket } from "@/lib/socket";
import { isLooking } from "@/lib/is-looking";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { LoadOlderMessages } from "@/components/load-older-messages";
import { ChatArchiveDialog } from "@/components/chat-archive-dialog";
import { useAuthStore, useIsCompanyActive } from "@/store/auth";
import { FileDropZone } from "@/components/file-drop-zone";
import { toast } from "sonner";
import { addToQueue } from "@/lib/chat-files";
import {
  distanceFromLatest,
  revealInChat,
  scrollToLatest,
} from "@/lib/chat-scroll";
import {
  addToDocList,
  claimJob,
  createJob,
  dropJob,
  mergeOutbox,
  replyFields,
  stableKey,
  type OutboxJob,
} from "@/lib/outbox";
import { UNREAD_QUERY_KEY } from "@/hooks/use-unread";
import {
  useTripMessages,
  useDeleteMessage,
  useEditTripMessage,
  useTripChatArchive,
  type Trip,
  type TripMessage,
} from "@/hooks/use-trips";
import {
  useDocumentsByTrip,
  useUploadDocuments,
  useDeleteDocument,
  useDeleteDocumentAlbum,
  type TripDocumentFull,
} from "@/hooks/use-documents";
import { useReactionsSocketSync } from "@/hooks/use-message-reactions";
import { TripInfoCard } from "./trip-info-card";
import { TripAttachmentsContent } from "./trip-attachments-content";
import { ChatComposer, type ReplyTarget } from "./chat-composer";
import { PhotoGallery } from "@/components/photo-gallery";
import { albumSizes, groupAlbums } from "@/lib/albums";
import { downloadDoc } from "@/lib/doc-helpers";
import { UserCardDialog } from "@/components/user-card-dialog";
import {
  ChatTimelineItem,
  type TimelineItem,
} from "./chat-timeline-item";
import { uploadErrorText } from "@/lib/upload-error";

export function TripChat({
  trip,
  truckId,
  currentUserId,
}: {
  trip: Trip;
  truckId: string;
  currentUserId: string;
  truckManagerId?: string | null;
}) {
  const t = useTranslations("chat");
  const tTrips = useTranslations("trips");
  const locale = useLocale();
  const tUpload = useTranslations("common.upload");
  const isCompanyActive = useIsCompanyActive();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  // Only ADMIN sees every session's live messages (full oversight, matching
  // the backend's getVisibleSessionIds). A TEAMLEAD is NOT included: the
  // backend gives team leads no live access (archive only), and a team lead
  // who was managing this truck must stop receiving its chat the moment they
  // are replaced — same as any other former manager.
  const isAdmin = user?.role === "ADMIN";
  useReactionsSocketSync({ tripId: trip.id });
  // Only the trip's current driver / manager may send messages in the
  // active session — backend enforces this too. Other roles see a notice.
  // A deleted trip is read-only for everyone: no composer, no live room.
  const isDeleted = !!trip.deletedAt;
  const isActiveParticipant =
    !isDeleted &&
    (trip.driverId === currentUserId || trip.managerId === currentUserId);
  const {
    data: messages = [],
    isLoading,
    fetchOlder: fetchOlderTrip,
    hasOlder: hasOlderTrip,
    isFetchingOlder: isFetchingOlderTrip,
  } = useTripMessages(trip.id);
  const { data: tripDocs = [] } = useDocumentsByTrip(trip.id);
  const [outbox, setOutbox] = useState<OutboxJob<TripDocumentFull>[]>([]);
  // What the chat shows: stored files + ones still uploading (lib/outbox).
  const chatDocs = mergeOutbox(tripDocs, outbox, currentUserId);
  const { data: archiveSessions = [] } = useTripChatArchive(trip.id);
  const deleteMessage = useDeleteMessage(trip.id);
  const editMessage = useEditTripMessage(trip.id);
  const deleteDocument = useDeleteDocument(truckId);
  const deleteAlbum = useDeleteDocumentAlbum(truckId);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; original: string } | null>(
    null,
  );
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    targetType: "msg" | "doc";
    senderName: string | null;
    content: string;
    isDeleted: boolean;
  } | null>(null);

  // A quoted message older than the loaded pages: load back until it's there.
  // Files are fetched in full, so a quoted file is always rendered.
  const scrollToTripMessage = (messageId: string) => {
    void revealInChat(
      `trip-msg-${messageId}`,
      hasOlderTrip ? fetchOlderTrip : undefined,
    ).then((found) => {
      if (!found) toast.info(t("quotedNotFound"));
    });
  };
  const scrollToTripDoc = (docId: string) => {
    void revealInChat(`trip-doc-${docId}`);
  };
  const [showEmoji, setShowEmoji] = useState(false);
  // Index into `galleryPhotos` of the photo open in the gallery, or null.
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [showTripDocs, setShowTripDocs] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const [cardUserId, setCardUserId] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // true  → user is within ~80px of the bottom (messages are visible)
  // false → user scrolled up to read history
  const nearBottomRef = useRef(true);
  const [newMsgCount, setNewMsgCount] = useState(0);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadDocuments(truckId);
  // Files staged for sending — uploaded together with the text caption on
  // Send so a single reply can carry both a file and text.
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  // Every photo of this chat, oldest first (same order as the timeline) —
  // the gallery flips through all of them, starting at the one clicked.
  const galleryPhotos = useMemo(
    () =>
      tripDocs
        .filter((d) => d.fileType === "PHOTO" && !d.deletedAt && d.signedUrl)
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() -
              new Date(b.createdAt).getTime() || a.id.localeCompare(b.id),
        ),
    [tripDocs],
  );

  // A quoted file that belongs to an album is shown as "Album · N files".
  const albumSize = useMemo(() => albumSizes(tripDocs), [tripDocs]);
  const docLabel = (d: {
    fileName: string;
    batchId?: string | null;
    fileType?: string;
  }) => {
    if (d.fileType === "AUDIO") return `🎤 ${t("voiceMessage")}`;
    const count = d.batchId ? albumSize.get(d.batchId) : undefined;
    return count ? t("albumLabel", { count }) : d.fileName;
  };

  // unified timeline: messages + files sorted by createdAt; files sent in one
  // message (same batchId) become a single album item.
  const timeline: TimelineItem[] = [
    ...messages.map((m) => ({ kind: "msg" as const, data: m })),
    ...groupAlbums(chatDocs).map((g): TimelineItem =>
      g.length > 1
        ? { kind: "album", data: g[0], docs: g }
        : { kind: "file", data: g[0] },
    ),
  ].sort(
    (a, b) =>
      new Date(a.data.createdAt).getTime() -
      new Date(b.data.createdAt).getTime(),
  );

  // Keep currentUserId out of the socket effect's deps — it changes after auth
  // hydrates and would otherwise re-register listeners (the old `connect`
  // listener leaked because off() got the wrong reference).
  const currentUserIdRef = useRef(currentUserId);
  const isAdminRef = useRef(isAdmin);
  useEffect(() => {
    isAdminRef.current = isAdmin;
  }, [isAdmin]);
  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  // Only acknowledge reads while the manager is actually looking (tab visible
  // AND window focused — see isLooking). Name kept: read in handlers below.
  const tabVisibleRef = useRef(isLooking());
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onChange = () => {
      const was = tabVisibleRef.current;
      tabVisibleRef.current = isLooking();
      // Came back to the chat (tab shown / window focused) — catch up.
      if (tabVisibleRef.current && !was) {
        getSocket().emit("markTripRead", { tripId: trip.id });
      }
    };
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("focus", onChange);
    window.addEventListener("blur", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("focus", onChange);
      window.removeEventListener("blur", onChange);
    };
  }, [trip.id]);

  useEffect(() => {
    const socket = getSocket();
    const joinRoom = () => {
      if (!isDeleted) socket.emit("joinTrip", { tripId: trip.id });
    };
    const markRead = () => {
      if (isDeleted || !tabVisibleRef.current) return;
      socket.emit("markTripRead", { tripId: trip.id });
    };
    const onConnect = () => {
      joinRoom();
      markRead();
    };

    joinRoom();
    markRead();
    socket.on("connect", onConnect);

    const handleNew = (msg: TripMessage & { tempId?: string | null }) => {
      if (msg.tripId !== trip.id) return;

      // Privacy: ignore messages from a session the current user wasn't in.
      // Without this, an old manager who happens to still have the trip
      // open would receive the new manager's chat over the wire.
      const meId = currentUserIdRef.current;
      const inSession =
        msg.session?.driverId === meId || msg.session?.managerId === meId;
      if (!isAdminRef.current && !inSession) return;
      // Own sent message (and live ones) lift the truck in My Trucks.
      if (inSession && !msg.isSystem) bumpMyTruck(queryClient, truckId, msg.createdAt);

      queryClient.setQueryData<InfiniteData<TripMessage[]>>(
        ["trip-messages", trip.id],
        (prev) => {
          // Optimistic swap: if the server echoed our tempId, drop the
          // placeholder and append the real row in its place.
          if (msg.tempId) {
            const withoutTemp = filterInfinitePages(
              prev,
              (m) => m.id !== msg.tempId,
            );
            return appendInfiniteMessage(withoutTemp, msg);
          }
          return appendInfiniteMessage(prev, msg);
        },
      );
      // Оновлюємо лічильники непрочитаних у шапці та картках
      void queryClient.invalidateQueries({ queryKey: UNREAD_QUERY_KEY });
      // Only mark as read if the user is actually looking at the bottom.
      // If they scrolled up, the pill will appear and markRead fires on scroll-down.
      if (msg.senderId !== meId && nearBottomRef.current) markRead();

      // Sound: ping for incoming non-system messages from someone else.
      if (!msg.isSystem && msg.senderId !== meId) {
        try {
          const a = new Audio("/sounds/is_message.mp3");
          a.volume = 0.6;
          void a.play();
        } catch {
          /* autoplay can be blocked until first user interaction — silent */
        }
      }
    };
    const handleNewDoc = (doc: TripDocumentFull) => {
      if (doc.tripId !== trip.id) return;
      // Only trucks in my own list move; any other id is a no-op.
      bumpMyTruck(queryClient, truckId, doc.createdAt);
      queryClient.setQueryData<TripDocumentFull[]>(
        ["documents-trip", trip.id],
        (old = []) => (old.some((d) => d.id === doc.id) ? old : [...old, doc]),
      );
      // Also patch the truck-scoped cache so the docs sheet stays fresh.
      queryClient.invalidateQueries({ queryKey: ["documents-truck", truckId] });
      queryClient.invalidateQueries({ queryKey: ["documents-all"] });
      if (doc.uploadedBy !== currentUserIdRef.current && nearBottomRef.current)
        markRead();
    };
    const handleMsgDeleted = (payload: {
      tripId: string;
      messageId: string;
    }) => {
      if (payload.tripId !== trip.id) return;
      // Soft-delete in place so everyone sees a "message deleted" placeholder,
      // instead of the row silently vanishing for other participants.
      queryClient.setQueryData<InfiniteData<TripMessage[]>>(
        ["trip-messages", trip.id],
        (prev) =>
          patchInfiniteMessage(prev, payload.messageId, (m) => ({
            ...m,
            content: "",
            deletedAt: new Date().toISOString(),
          })),
      );
    };
    const handleMsgEdited = (payload: {
      tripId: string;
      message: TripMessage;
    }) => {
      if (payload.tripId !== trip.id) return;
      queryClient.setQueryData<InfiniteData<TripMessage[]>>(
        ["trip-messages", trip.id],
        (prev) =>
          patchInfiniteMessage(prev, payload.message.id, (m) => ({
            ...m,
            ...payload.message,
          })),
      );
    };
    const handleDocDeleted = (payload: {
      tripId: string;
      documentId: string;
    }) => {
      if (payload.tripId !== trip.id) return;
      // Soft delete — patch the row so the chat shows a tombstone. The
      // truck-level / company-level views can still purge via invalidate
      // because they don't render soft-deleted rows.
      queryClient.setQueryData<TripDocumentFull[]>(
        ["documents-trip", trip.id],
        (old = []) =>
          old.map((d) =>
            d.id === payload.documentId
              ? { ...d, deletedAt: new Date().toISOString(), signedUrl: "" }
              : d,
          ),
      );
      queryClient.invalidateQueries({ queryKey: ["documents-truck", truckId] });
      queryClient.invalidateQueries({ queryKey: ["documents-all"] });
    };
    const handleRead = (payload: {
      tripId: string;
      messageIds: string[];
      documentIds: string[];
    }) => {
      if (payload.tripId !== trip.id) return;
      const msgIds = new Set(payload.messageIds ?? []);
      const docIds = new Set(payload.documentIds ?? []);
      if (msgIds.size > 0) {
        queryClient.setQueryData<InfiniteData<TripMessage[]>>(
          ["trip-messages", trip.id],
          (prev) =>
            mapInfinitePages(prev, (m) =>
              msgIds.has(m.id) ? { ...m, isRead: true } : m,
            ),
        );
      }
      if (docIds.size > 0) {
        queryClient.setQueryData<TripDocumentFull[]>(
          ["documents-trip", trip.id],
          (old = []) =>
            old.map((d) => (docIds.has(d.id) ? { ...d, isRead: true } : d)),
        );
      }
    };
    // Driver / manager changed — refetch trip + messages + archive so the
    // current pair sees the new system message and old chat is hidden.
    const handleTripUpdated = (payload: { tripId: string }) => {
      if (payload.tripId !== trip.id) return;
      // The live room only admits the trip's current driver / manager, so
      // someone who just became one must join now to get messages live.
      joinRoom();
      queryClient.invalidateQueries({ queryKey: ["trip-messages", trip.id] });
      queryClient.invalidateQueries({
        queryKey: ["trip-chat-archive", trip.id],
      });
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck", truckId] });
    };

    socket.on("newMessage", handleNew);
    socket.on("newDocument", handleNewDoc);
    socket.on("tripMessagesRead", handleRead);
    socket.on("messageDeleted", handleMsgDeleted);
    socket.on("messageEdited", handleMsgEdited);
    socket.on("documentDeleted", handleDocDeleted);
    socket.on("tripUpdated", handleTripUpdated);
    return () => {
      socket.off("connect", onConnect);
      socket.off("newMessage", handleNew);
      socket.off("newDocument", handleNewDoc);
      socket.off("tripMessagesRead", handleRead);
      socket.off("messageDeleted", handleMsgDeleted);
      socket.off("messageEdited", handleMsgEdited);
      socket.off("documentDeleted", handleDocDeleted);
      socket.off("tripUpdated", handleTripUpdated);
    };
  }, [trip.id, queryClient, truckId, isDeleted]);

  // ── Typing indicator ────────────────────────────────────────────────────
  // Track who's currently typing in this trip. We only ever expect the
  // counterparty (one driver ↔ one manager), but use a Map<userId, name>
  // to handle race conditions and future N-party chats cleanly.
  const [typers, setTypers] = useState<Map<string, string>>(new Map());
  // Per-typer auto-clear: if we never receive `userStopTyping` (e.g. socket
  // drop), the indicator vanishes after 4s on its own.
  const typerTimeoutsRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  useEffect(() => {
    const socket = getSocket();
    const onTyping = (payload: {
      tripId: string;
      user: { id: string; firstName: string; lastName: string | null };
    }) => {
      if (payload.tripId !== trip.id) return;
      if (payload.user.id === currentUserIdRef.current) return;
      setTypers((prev) => {
        const next = new Map(prev);
        next.set(payload.user.id, fullName(payload.user) || t("someone"));
        return next;
      });
      // Reset auto-clear timeout
      const prev = typerTimeoutsRef.current.get(payload.user.id);
      if (prev) clearTimeout(prev);
      const timer = setTimeout(() => {
        setTypers((p) => {
          const n = new Map(p);
          n.delete(payload.user.id);
          return n;
        });
        typerTimeoutsRef.current.delete(payload.user.id);
      }, 4000);
      typerTimeoutsRef.current.set(payload.user.id, timer);
    };
    const onStopTyping = (payload: { tripId: string; userId: string }) => {
      if (payload.tripId !== trip.id) return;
      const t = typerTimeoutsRef.current.get(payload.userId);
      if (t) clearTimeout(t);
      typerTimeoutsRef.current.delete(payload.userId);
      setTypers((prev) => {
        const next = new Map(prev);
        next.delete(payload.userId);
        return next;
      });
    };
    socket.on("userTyping", onTyping);
    socket.on("userStopTyping", onStopTyping);
    const timers = typerTimeoutsRef.current;
    return () => {
      socket.off("userTyping", onTyping);
      socket.off("userStopTyping", onStopTyping);
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
    // Socket subscription is scoped to the trip; `t` (translations) is stable
    // and only used for display, so we deliberately don't re-subscribe on it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);

  // Outbound: throttle "typing" emit to once per debounce window; emit
  // "stopTyping" 2s after last keystroke.
  const isTypingRef = useRef(false);
  const stopTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  function notifyTyping() {
    if (!isActiveParticipant) return;
    const socket = getSocket();
    if (!isTypingRef.current) {
      socket.emit("typing", { tripId: trip.id });
      isTypingRef.current = true;
    }
    if (stopTypingTimeoutRef.current)
      clearTimeout(stopTypingTimeoutRef.current);
    stopTypingTimeoutRef.current = setTimeout(() => {
      socket.emit("stopTyping", { tripId: trip.id });
      isTypingRef.current = false;
    }, 2000);
  }
  function notifyStopTyping() {
    if (stopTypingTimeoutRef.current)
      clearTimeout(stopTypingTimeoutRef.current);
    if (isTypingRef.current) {
      getSocket().emit("stopTyping", { tripId: trip.id });
      isTypingRef.current = false;
    }
  }
  // Cleanup on unmount / trip switch
  useEffect(() => {
    return () => {
      if (stopTypingTimeoutRef.current)
        clearTimeout(stopTypingTimeoutRef.current);
      if (isTypingRef.current) {
        getSocket().emit("stopTyping", { tripId: trip.id });
        isTypingRef.current = false;
      }
    };
  }, [trip.id]);

  // Smart scroll: jump to bottom when near bottom; show "↓ N new" pill when
  // user is scrolled up (Viber/Telegram pattern).
  // The list is bottom-anchored (lib/chat-scroll): it opens on the newest
  // message and, while the reader is there, stays on it as messages arrive —
  // no scrolling needed here.
  // Keyed on the NEWEST item, not the count: an older page loading (or an
  // upload swapping its local files for the stored ones) isn't news.
  const latest = timeline.at(-1);
  const latestKey = latest
    ? latest.kind === "msg"
      ? `m:${latest.data.id}`
      : `d:${stableKey(latest.data.id)}`
    : null;
  const latestMine =
    !!latest &&
    (latest.kind === "msg" ? latest.data.senderId : latest.data.uploadedBy) ===
      currentUserId;
  const seenLatest = useRef<string | null>(null);
  useEffect(() => {
    const prev = seenLatest.current;
    seenLatest.current = latestKey;
    if (prev === null || latestKey === prev) return;
    // Your own message: bring the chat down to it (the bottom anchor alone
    // kept the view only when it sat exactly at the end).
    if (latestMine) {
      requestAnimationFrame(() => {
        const el = scrollContainerRef.current;
        if (el) scrollToLatest(el, "smooth");
      });
      return;
    }
    // Someone else's while scrolled up — show the pill, don't force-scroll.
    if (!nearBottomRef.current) setNewMsgCount((n) => n + 1);
  }, [latestKey, latestMine]);

  // One send at a time. An upload takes seconds and the text / files stay in
  // the composer meanwhile, so a second click or Enter would send them again.
  const sendingRef = useRef(false);
  async function handleSend() {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      await sendNow();
    } finally {
      sendingRef.current = false;
    }
  }

  async function sendNow() {
    const trimmed = text.trim();
    const hasFiles = pendingFiles.length > 0;
    if (!trimmed && !hasFiles && !editing) return;

    // Edit mode — PATCH instead of sending a new message.
    if (editing) {
      if (!trimmed) return;
      if (trimmed === editing.original.trim()) {
        setEditing(null);
        setText("");
        return;
      }
      try {
        await editMessage.mutateAsync({ id: editing.id, content: trimmed });
      } finally {
        setEditing(null);
        setText("");
        notifyStopTyping();
      }
      return;
    }

    // User is sending — snap back to bottom so they see their own message.
    nearBottomRef.current = true;
    setNewMsgCount(0);
    const replyMsgId =
      replyingTo?.targetType === "msg" ? replyingTo.id : null;
    const replyDocId =
      replyingTo?.targetType === "doc" ? replyingTo.id : null;

    // Telegram-style: text + files = ONE file bubble with a caption (NOT a
    // separate text message). Pure text or pure files keep their existing
    // single-channel paths.
    if (hasFiles) {
      // Not awaited: the composer is free at once, the upload runs behind
      // its "sending" bubble.
      void sendFiles(pendingFiles, trimmed || null, replyingTo);
      setPendingFiles([]);
      notifyStopTyping();
      setText("");
      setReplyingTo(null);
      return;
    }

    // Optimistic text message — drop a "pending" bubble in the cache so the
    // user sees their message instantly, then swap it out when the real one
    // arrives over WS. Gateway echoes `tempId` back so we can locate the
    // placeholder.
    if (trimmed) {
      // Offline outbox: shown at once as pending, delivered as soon as there
      // is a connection (and kept across reloads).
      enqueueMessage({
        kind: "trip",
        scopeId: trip.id,
        content: trimmed,
        replyToId: replyMsgId,
        replyToDocumentId: replyDocId,
      });
    }

    notifyStopTyping();
    setText("");
    setReplyingTo(null);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!files.length) return;
    // Send immediately on selection — no staging / extra Send click. Any
    // active reply target still travels with the upload.
    setReplyingTo(null);
    await sendFiles(files, null, replyingTo);
  }

  // Telegram-style: the files show up in the chat at once and upload in the
  // background, then turn into the stored ones in place (lib/outbox). On
  // failure they go back into the composer queue, caption into the input, so
  // nothing typed is lost.
  async function sendFiles(
    files: File[],
    caption: string | null,
    reply: ReplyTarget | null,
    voice?: { durationMs: number; waveform: string | null },
  ) {
    if (!user) return;
    nearBottomRef.current = true;
    setNewMsgCount(0);
    const quote = replyFields(reply);
    const job = createJob<TripDocumentFull>({
      conversation: `trip:${trip.id}`,
      files,
      caption,
      durationMs: voice?.durationMs,
      waveform: voice?.waveform,
      meId: user.id,
      serverDocs: tripDocs,
      extra: {
        tripId: trip.id,
        fileUrl: "",
        publicId: null,
        uploader: {
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          avatar: user.avatar ?? null,
          role: user.role,
        },
        ...quote,
      },
    });
    setOutbox((prev) => [...prev, job]);
    let shown = -1;
    try {
      const real = await upload.mutateAsync({
        tripId: trip.id,
        files,
        replyToMessageId: quote.replyToMessageId,
        replyToDocumentId: quote.replyToDocumentId,
        caption,
        durationMs: voice?.durationMs,
        waveform: voice?.waveform,
        onProgress: (percent) => {
          // Re-render on whole steps only — progress events come in bursts.
          const step = Math.floor(percent / 5) * 5;
          if (step === shown) return;
          shown = step;
          setOutbox((prev) =>
            prev.map((j) => (j.id === job.id ? { ...j, progress: step } : j)),
          );
        },
      });
      // Same tick: cache gets the stored files, the job goes — one render.
      claimJob(job, real);
      queryClient.setQueryData<TripDocumentFull[]>(
        ["documents-trip", trip.id],
        (old) => addToDocList(old, real),
      );
    } catch (err) {
      console.error("[trip-chat] file upload failed", err);
      toast.error(uploadErrorText(err, tUpload));
      dropJob(job);
      setPendingFiles((prev) => addToQueue(files, prev));
      if (caption) setText((prev) => prev || caption);
    } finally {
      setOutbox((prev) => prev.filter((j) => j.id !== job.id));
    }
  }

  // Voice message: recorded in the composer, sent at once as its own bubble
  // (an active reply target travels with it).
  function sendVoice(file: File, durationMs: number, waveform: string | null) {
    const reply = replyingTo;
    setReplyingTo(null);
    void sendFiles([file], null, reply, { durationMs, waveform });
  }

  function removePendingFile(idx: number) {
    setPendingFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  // Pasted / dropped files are staged (thumbnail above the input) and go out
  // with the next Send, text becoming their caption — unlike the paperclip,
  // which sends at once. A paste is easy to do by accident.
  function addPendingFiles(files: File[]) {
    setPendingFiles((prev) => addToQueue(prev, files));
  }

  return (
    <FileDropZone
      onFiles={addPendingFiles}
      label={t("dropToAttach")}
      disabled={!isCompanyActive || !isActiveParticipant}
      className="flex flex-col flex-1 min-h-0"
    >
      <div className="shrink-0">
        <TripInfoCard
          trip={trip}
          truckId={truckId}
          // Live files only — deleted ones aren't listed in the panel either.
          docsCount={tripDocs.filter((d) => !d.deletedAt && d.signedUrl).length}
          onDocsClick={() => setShowTripDocs(true)}
        />
      </div>

      {/* Trip docs sheet */}
      <Sheet open={showTripDocs} onOpenChange={setShowTripDocs}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-md flex flex-col p-0"
        >
          <SheetHeader className="px-4 pt-4 pb-3 border-b">
            <SheetTitle className="flex items-center gap-2">
              <FolderOpen className="h-4 w-4" />
              {t("tripDocumentsTitle")}
            </SheetTitle>
            {trip.orderNumber && (
              <p className="text-xs text-muted-foreground">
                {t("orderLabel", { number: trip.orderNumber })}
              </p>
            )}
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4 py-3">
            <TripAttachmentsContent
              tripId={trip.id}
              truckId={truckId}
              canDelete={!isDeleted}
              canUpload={!isDeleted}
              // The Sheet is modal and would block a gallery over it: close
              // it and open the chat's gallery (same trip photos) instead.
              onOpenPhoto={(id) => {
                const i = galleryPhotos.findIndex((p) => p.id === id);
                if (i < 0) return;
                setShowTripDocs(false);
                setGalleryIndex(i);
              }}
            />
          </div>
        </SheetContent>
      </Sheet>

      <PhotoGallery
        photos={galleryPhotos}
        startIndex={galleryIndex}
        onClose={() => setGalleryIndex(null)}
        onDownload={(photo) => downloadDoc(photo.id)}
      />

      {/* Click a sender's name/avatar → read-only mini profile */}
      <UserCardDialog userId={cardUserId} onClose={() => setCardUserId(null)} />

      {/* Archive banner — visible to every role. Whether the archive
          contains anything for this user is decided by the server (see
          TripChatSessionsService.findArchived). */}
      {archiveSessions.length > 0 && (
        <div className="shrink-0 border-y bg-muted/30 px-3 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
            <History className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {t("previousChats", { count: archiveSessions.length })}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs shrink-0"
            onClick={() => setShowArchive(true)}
          >
            {t("viewArchive")}
          </Button>
        </div>
      )}

      <ChatArchiveDialog
        open={showArchive}
        onOpenChange={setShowArchive}
        tripId={trip.id}
        currentUserId={currentUserId}
      />

      <div
        className={cn(
          "relative flex-1 min-h-0 overflow-hidden rounded-xl bg-chat-bg chat2-bg-image",
          // Nothing is layered over the wallpaper yet — fade it right down so
          // the empty state reads as the subject, not as a caption on a photo.
          !isLoading && timeline.length === 0 && "chat2-bg-quiet",
        )}
      >
        <div
          ref={scrollContainerRef}
          className="absolute inset-0 z-10 overflow-y-auto flex flex-col-reverse"
          onScroll={(e) => {
            const dist = distanceFromLatest(e.currentTarget);
            const wasNear = nearBottomRef.current;
            nearBottomRef.current = dist < 80;
            setShowScrollDown(dist > 240);
            if (!wasNear && nearBottomRef.current) {
              // User scrolled back to bottom — dismiss pill and mark visible msgs read
              setNewMsgCount(0);
              if (tabVisibleRef.current)
                getSocket().emit("markTripRead", { tripId: trip.id });
            }
          }}
        >
          {/* One block: the reversed scroller only anchors to the bottom. */}
          <div className="flex flex-col grow gap-2 px-3 py-2">
          {isLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : timeline.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 py-10">
              <MessageSquare className="h-6 w-6 text-muted-foreground/60" />
              <p className="text-sm text-muted-foreground">{t("emptyChat")}</p>
              <p className="text-xs text-muted-foreground/70">
                {t("emptyChatHint")}
              </p>
            </div>
          ) : (
            <>
              <LoadOlderMessages
                hasOlder={hasOlderTrip}
                isFetchingOlder={isFetchingOlderTrip}
                onLoadOlder={() => void fetchOlderTrip()}
              />
              {timeline.map((item) => (
                <ChatTimelineItem
                  key={
                    item.kind === "msg"
                      ? `msg-${item.data.id}`
                      : `doc-${stableKey(item.data.id)}`
                  }
                  item={item}
                  currentUserId={currentUserId}
                  setReplyingTo={isDeleted ? () => {} : setReplyingTo}
                  scrollToTripMessage={scrollToTripMessage}
                  scrollToTripDoc={scrollToTripDoc}
                  onEditMessage={(id, original) => {
                    if (isDeleted) return;
                    setEditing({ id, original });
                    setText(original);
                    setReplyingTo(null);
                    setPendingFiles([]);
                  }}
                  onDeleteMessage={(id) => !isDeleted && deleteMessage.mutate(id)}
                  onDeleteDoc={(id) => !isDeleted && deleteDocument.mutate(id)}
                  onDeleteAlbum={(id) => !isDeleted && deleteAlbum.mutate(id)}
                  docLabel={docLabel}
                  onImageClick={(id) => {
                    const i = galleryPhotos.findIndex((p) => p.id === id);
                    if (i >= 0) setGalleryIndex(i);
                  }}
                  // Bottom-anchored list: a photo loading doesn't shift it.
                  onImageLoaded={() => {}}
                  onOpenUser={setCardUserId}
                />
              ))}
            </>
          )}
          {/* Typing indicator — no background of its own: sticks to the bottom
              of the message list, over the chat wallpaper. */}
          {typers.size > 0 && (
            <div className="sticky bottom-0 mt-auto shrink-0 px-1 text-xs text-muted-foreground flex items-center gap-1">
              <span>
                {Array.from(typers.values()).join(", ")}{" "}
                {t("typing", { count: typers.size })}
              </span>
              <span className="flex gap-0.5">
                <span className="animate-bounce delay-0">.</span>
                <span className="animate-bounce delay-100">.</span>
                <span className="animate-bounce delay-200">.</span>
              </span>
            </div>
          )}
          </div>
        </div>
        {/* "↓ N new" pill — visible when user scrolled up and new messages arrived */}
        {newMsgCount > 0 && (
          <button
            className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground text-xs font-bold px-4 py-1.5 shadow-lg hover:bg-primary/90 transition-colors z-10"
            onClick={() => {
              nearBottomRef.current = true;
              setNewMsgCount(0);
              const el = scrollContainerRef.current;
              if (el) scrollToLatest(el);
              if (tabVisibleRef.current)
                getSocket().emit("markTripRead", { tripId: trip.id });
            }}
          >
            <ChevronDown className="h-3.5 w-3.5" />
            {t("newMessages", { count: newMsgCount })}
          </button>
        )}
        {showScrollDown && newMsgCount === 0 && (
          <button
            type="button"
            aria-label={t("scrollToLatest")}
            title={t("scrollToLatest")}
            onClick={() => {
              setShowScrollDown(false);
              nearBottomRef.current = true;
              const el = scrollContainerRef.current;
              if (el) scrollToLatest(el);
            }}
            className="absolute bottom-4 right-4 z-20 flex h-10 w-10 items-center justify-center rounded-full border bg-card text-foreground shadow-md transition hover:bg-muted"
          >
            <ChevronDown className="h-[22px] w-[22px]" />
          </button>
        )}
      </div>
      {isDeleted && trip.deletedAt && (
        <div className="shrink-0 mt-2 rounded-md bg-muted px-3 py-2 text-center text-xs text-muted-foreground">
          {trip.deletedBy
            ? tTrips("deletedBannerBy", {
                date: new Date(trip.deletedAt).toLocaleDateString(locale),
                name: fullName(trip.deletedBy),
              })
            : tTrips("deletedBanner", {
                date: new Date(trip.deletedAt).toLocaleDateString(locale),
              })}
        </div>
      )}
      <ChatComposer
        isActiveParticipant={isActiveParticipant}
        text={text}
        setText={setText}
        editing={editing}
        setEditing={setEditing}
        replyingTo={replyingTo}
        setReplyingTo={setReplyingTo}
        showEmoji={showEmoji}
        setShowEmoji={setShowEmoji}
        pendingFiles={pendingFiles}
        removePendingFile={removePendingFile}
        addPendingFiles={addPendingFiles}
        fileInputRef={fileInputRef}
        handleSend={handleSend}
        handleFileUpload={handleFileUpload}
        onSendVoice={sendVoice}
        notifyTyping={notifyTyping}
        notifyStopTyping={notifyStopTyping}
      />
    </FileDropZone>
  );
}
