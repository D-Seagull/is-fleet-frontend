"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { PendingMark } from "@/components/pending-mark";
import { enqueueMessage } from "@/lib/message-outbox";
import { fullName, initials } from "@/lib/format";
import { systemMessageText } from "@/lib/system-message";
import {
  Send,
  Paperclip,
  Pencil,
  Check,
  X,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChatInput } from "@/components/chat-input";
import { FileDropZone } from "@/components/file-drop-zone";
import { PendingFiles } from "@/components/pending-files";
import { UploadingTick, UploadProgress } from "@/components/upload-progress";
import {
  addToDocList,
  claimJob,
  createJob,
  dropJob,
  isPending,
  mergeOutbox,
  replyFields,
  stableKey,
  uploadProgress,
  type OutboxJob,
} from "@/lib/outbox";
import { addToQueue, CHAT_FILE_ACCEPT } from "@/lib/chat-files";
import {
  distanceFromLatest,
  revealInChat,
  scrollToLatest,
} from "@/lib/chat-scroll";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusDot } from "@/components/status-dot";
import { MessageListSkeleton } from "@/components/chat-skeletons";
import {
  useMessages,
  useChatUser,
  useDeleteDirectMessage,
  useEditDirectMessage,
  DirectMessage,
} from "@/hooks/use-direct-messages";
import { useAuthStore } from "@/store/auth";
import { getSocket } from "@/lib/socket";
import { isLooking } from "@/lib/is-looking";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { appendInfiniteMessage } from "@/lib/infinite-messages";
import { LoadOlderMessages } from "@/components/load-older-messages";
import { cn } from "@/lib/utils";
import { EDIT_WINDOW_MS } from "@/lib/constants";
import { downloadChatDoc, openUrlInViewer } from "@/lib/doc-helpers";
import { PhotoGallery } from "@/components/photo-gallery";
import { AlbumGrid } from "@/components/album-grid";
import { albumSizes, groupAlbums } from "@/lib/albums";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import { useTheme } from "next-themes";
import { Smile } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  useGroup,
  useGroupMessages,
  useDeleteGroupMessage,
  useEditGroupMessage,
  GroupMessage,
} from "@/hooks/use-groups";
import { MessageAttachmentsSheet } from "@/components/message-attachments-sheet";
import {
  MessageReactionsBar,
  MessageReactionsCluster,
} from "@/components/message-reactions";
import { VoiceRecorder } from "@/components/voice-controls";
import { VoiceMessagePlayer } from "@/components/voice-message-player";
import { MessageActionsContext } from "@/components/message-actions-menu";
import { MessageQuote } from "@/components/message-quote";
import { LinkifiedText } from "@/components/linkified-text";
import {
  useReactionsSocketSync,
  type MessageReactionRow,
} from "@/hooks/use-message-reactions";
import {
  useConversationDocuments,
  useUploadConversationDocs,
  useDeleteConversationDoc,
  useDeleteConversationDocAlbum,
  useConversationDocsSocketSync,
  type ConversationDocumentFull,
} from "@/hooks/use-conversation-documents";
import {
  useGroupDocuments,
  useUploadGroupDocs,
  useDeleteGroupDoc,
  useDeleteGroupDocAlbum,
  useGroupDocsSocketSync,
  type GroupDocumentFull,
} from "@/hooks/use-group-documents";
import { useMarkGroupRead } from "@/hooks/use-group-unread";
import { FileText, Download } from "lucide-react";
import { uploadErrorText } from "@/lib/upload-error";
import { useMarkDmRead } from "@/hooks/use-dm-live";

/** Which conversation the pane shows. */
export type ConversationTarget =
  | { kind: "dm"; userId: string }
  | { kind: "group"; groupId: string };

type PanePeer = NonNullable<ReturnType<typeof useChatUser>["data"]>;

/**
 * One open DM or group conversation: history, composer, attachments, voice,
 * reactions, typing and read receipts. Used by the Chats page and by the
 * truck panel's Chat tab (a DM with the driver when the truck has no trip).
 *
 * Mount it with `key` set to the conversation so drafts, replies and
 * staged files never carry over to another chat.
 */
export function ConversationPane({
  target,
  peer,
  header,
  className,
  onOpenUser,
  onShowUserCard,
}: {
  target: ConversationTarget;
  /** The DM peer when the caller already has it; fetched otherwise. */
  peer?: PanePeer | null;
  /** Drawn above the messages; gets the attachments sheet opener + count. */
  header?: (ctx: {
    openAttachments: () => void;
    attachmentsCount: number;
  }) => React.ReactNode;
  className?: string;
  /** A group file's sender avatar / name was clicked. */
  onOpenUser?: (userId: string) => void;
  /** A group message's sender avatar / name was clicked. */
  onShowUserCard?: (userId: string) => void;
}) {
  const selectedUserId = target.kind === "dm" ? target.userId : null;
  const selectedGroupId = target.kind === "group" ? target.groupId : null;
  const tChat = useTranslations("chat");
  const t = useTranslations("chatPage");
  const locale = useLocale();
  const tActions = useTranslations("common.actions");
  const tUpload = useTranslations("common.upload");
  const [isTyping, setIsTyping] = useState(false);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [newMessage, setNewMessage] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const prevConvoKeyRef = useRef<string | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const composerFormRef = useRef<HTMLFormElement>(null);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    scrollToLatest(el, behavior);
    atBottomRef.current = true;
    setShowScrollDown(false);
  }, []);

  // Track how far from the bottom the reader is: drives both "follow new
  // messages only when already at the bottom" and the jump-to-latest button.
  const handleMessagesScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const dist = distanceFromLatest(el);
    atBottomRef.current = dist < 80;
    setShowScrollDown(dist > 240);
  }, []);
  const selectedUserIdRef = useRef(selectedUserId);
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const isCompanyActive = user?.company?.isActive !== false;
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const { resolvedTheme } = useTheme();
  const pickerTheme = resolvedTheme === "dark" ? Theme.DARK : Theme.LIGHT;
  const [isGroupTyping, setIsGroupTyping] = useState(false);
  const [groupTypingName, setGroupTypingName] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    /** msg → reply to a text message; doc → reply to a document */
    targetType: "msg" | "doc";
    senderName: string | null;
    /** For msg: text content. For doc: file name. */
    content: string;
    isDeleted: boolean;
  } | null>(null);
  const [editing, setEditing] = useState<{ id: string; original: string } | null>(
    null,
  );
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  // Index into `galleryPhotos` of the photo open in the gallery, or null.
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  // Uploads in flight (lib/outbox), each tagged with its conversation
  // ("g:<id>" / "u:<id>") so switching chats doesn't carry them along.
  const [outbox, setOutbox] = useState<
    OutboxJob<ConversationDocumentFull | GroupDocumentFull>[]
  >([]);
  // Files staged for sending — uploaded together with the text on Send so a
  // single reply can have both a caption AND a file (Telegram-style).
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const openConversation = selectedGroupId
    ? `g:${selectedGroupId}`
    : `u:${selectedUserId}`;
  // Read by an upload that finishes after the user moved to another chat.
  const openConversationRef = useRef(openConversation);
  useEffect(() => {
    openConversationRef.current = openConversation;
  }, [openConversation]);
  const {
    data: messages,
    isLoading: loadingMessages,
    fetchOlder: fetchOlderDm,
    hasOlder: hasOlderDm,
    isFetchingOlder: isFetchingOlderDm,
  } = useMessages(selectedUserId ?? "");
  const { data: fetchedPeer } = useChatUser(peer ? "" : (selectedUserId ?? ""));
  const selectedUser = selectedUserId ? (peer ?? fetchedPeer) : undefined;
  const { data: selectedGroup } = useGroup(selectedGroupId ?? "");
  const deleteDm = useDeleteDirectMessage();
  const deleteGroupMsg = useDeleteGroupMessage();
  const editDm = useEditDirectMessage(selectedUserId ?? "");
  const editGroupMsg = useEditGroupMessage(selectedGroupId ?? "");
  const dmDocUpload = useUploadConversationDocs(selectedUserId ?? "");
  const groupDocUpload = useUploadGroupDocs(selectedGroupId ?? "");
  const deleteDmDoc = useDeleteConversationDoc(selectedUserId ?? "");
  const deleteGroupDoc = useDeleteGroupDoc(selectedGroupId ?? "");
  const deleteDmAlbum = useDeleteConversationDocAlbum(selectedUserId ?? "");
  const deleteGroupAlbum = useDeleteGroupDocAlbum(selectedGroupId ?? "");
  const { data: dmDocs = [] } = useConversationDocuments(selectedUserId ?? "");
  const { data: groupDocs = [] } = useGroupDocuments(selectedGroupId ?? "");
  // Folder-button counters — live files only, as in the trip chat (deleted or
  // vanished ones come back with deletedAt / an empty signedUrl).
  const dmAttachmentsCount = dmDocs.filter(
    (d) => !d.deletedAt && d.signedUrl,
  ).length;
  const groupAttachmentsCount = groupDocs.filter(
    (d) => !d.deletedAt && d.signedUrl,
  ).length;
  // Every photo of the open DM / group, oldest first (timeline order) — the
  // gallery flips through all of them, starting at the one clicked.
  const galleryPhotos = useMemo(
    () =>
      (selectedGroupId ? groupDocs : dmDocs)
        .filter((d) => d.fileType === "PHOTO" && !d.deletedAt && d.signedUrl)
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() -
              new Date(b.createdAt).getTime() || a.id.localeCompare(b.id),
        ),
    [selectedGroupId, groupDocs, dmDocs],
  );
  const openPhoto = (docId: string) => {
    const i = galleryPhotos.findIndex((p) => p.id === docId);
    if (i >= 0) setGalleryIndex(i);
  };
  useConversationDocsSocketSync(selectedUserId);
  useGroupDocsSocketSync(selectedGroupId);
  useReactionsSocketSync({
    dmOtherUserId: selectedUserId,
    groupId: selectedGroupId,
  });
  const markGroupRead = useMarkGroupRead();
  const {
    data: groupMessages,
    fetchOlder: fetchOlderGroup,
    hasOlder: hasOlderGroup,
    isFetchingOlder: isFetchingOlderGroup,
  } = useGroupMessages(selectedGroupId ?? "");

  // Merge messages + documents into a single chronological timeline so
  // attachments appear inline in the chat (same UX as trip chat).
  const currentMessages = selectedGroupId
    ? (groupMessages ?? [])
    : (messages ?? []);
  // Stored files + ones still uploading in this chat (lib/outbox).
  const currentDocs = mergeOutbox<ConversationDocumentFull | GroupDocumentFull>(
    selectedGroupId ? groupDocs : dmDocs,
    outbox.filter((j) => j.conversation === openConversation),
    user?.id,
  );
  type ChatItem =
    | {
        kind: "msg";
        data: DirectMessage | GroupMessage;
        createdAt: string;
      }
    | {
        kind: "doc";
        data: ConversationDocumentFull | GroupDocumentFull;
        createdAt: string;
        // Files sent in one message: all of them, oldest first (`data` is
        // the first). Absent for a single file.
        album?: (ConversationDocumentFull | GroupDocumentFull)[];
      };
  const timeline: ChatItem[] = [
    ...currentMessages.map((m) => ({
      kind: "msg" as const,
      data: m,
      createdAt: m.createdAt,
    })),
    ...groupAlbums<ConversationDocumentFull | GroupDocumentFull>(
      currentDocs,
    ).map((g) => ({
      kind: "doc" as const,
      data: g[0],
      createdAt: g[0].createdAt,
      album: g.length > 1 ? g : undefined,
    })),
  ].sort(
    (a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  // A new newest item: your own brings the chat down to it; someone else's
  // only shows the jump-to-latest button when you aren't at the bottom. The
  // browser's bottom anchor alone kept the view only when it sat exactly at
  // the end — a few px up, your new message landed out of sight.
  const latest = timeline.at(-1);
  const latestKey = latest
    ? `${latest.kind}:${stableKey(latest.data.id)}`
    : null;
  const latestMine =
    !!latest &&
    (latest.kind === "msg"
      ? latest.data.senderId
      : latest.data.uploadedBy) === user?.id;
  const convoKeyNow = selectedGroupId
    ? `g:${selectedGroupId}`
    : selectedUserId
      ? `u:${selectedUserId}`
      : null;
  const seenLatestRef = useRef<{ convo: string | null; key: string | null }>({
    convo: null,
    key: null,
  });
  useEffect(() => {
    const prev = seenLatestRef.current;
    seenLatestRef.current = { convo: convoKeyNow, key: latestKey };
    // Opening a conversation is handled by the effect that starts it at its
    // newest message; only react to a NEW item in the same one.
    if (prev.convo !== convoKeyNow || !prev.key || prev.key === latestKey) return;
    if (latestMine) {
      requestAnimationFrame(() => scrollToBottom("smooth"));
    } else if (!atBottomRef.current) {
      setShowScrollDown(true);
    }
  }, [convoKeyNow, latestKey, latestMine, scrollToBottom]);

  // A quoted file that belongs to an album reads "Album · N files".
  const albumSize = albumSizes(currentDocs);
  const docLabel = (d: {
    fileName: string;
    batchId?: string | null;
    fileType?: string;
  }) => {
    if (d.fileType === "AUDIO") return `🎤 ${tChat("voiceMessage")}`;
    const count = d.batchId ? albumSize.get(d.batchId) : undefined;
    return count ? tChat("albumLabel", { count }) : d.fileName;
  };

  const markMessagesAsRead = useMarkDmRead();

  useEffect(() => {
    selectedUserIdRef.current = selectedUserId;
  }, [selectedUserId]);

  useEffect(() => {
    if (selectedUserId) {
      markMessagesAsRead(selectedUserId);
    }
  }, [selectedUserId, markMessagesAsRead]);

  // Messages that arrived while the window was aside get ✓✓ once the user is
  // back (tab shown / window focused) with that conversation still open.
  useEffect(() => {
    const onBack = () => {
      const peer = selectedUserIdRef.current;
      if (peer && isLooking()) markMessagesAsRead(peer);
    };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
  }, [markMessagesAsRead]);

  useEffect(() => {
    if (selectedGroupId) {
      markGroupRead.mutate(selectedGroupId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroupId]);

  // Incoming message in the open DM, seen by someone looking → ✓✓ at once.
  useEffect(() => {
    if (!selectedUserId) return;
    const socket = getSocket();
    const onNewDirect = (message: DirectMessage) => {
      if (
        message.senderId === selectedUserId &&
        message.senderId !== user?.id &&
        isLooking()
      ) {
        markMessagesAsRead(message.senderId);
      }
    };
    socket.on("new_direct_message", onNewDirect);
    return () => {
      socket.off("new_direct_message", onNewDirect);
    };
  }, [selectedUserId, user?.id, markMessagesAsRead]);

  useEffect(() => {
    const socket = getSocket();
    // Only the person whose conversation is open — typing from any other
    // DM used to light up the indicator here too.
    setIsTyping(false);
    const onTyping = ({ userId }: { userId: string }) => {
      if (userId === selectedUserId) setIsTyping(true);
    };
    const onStopped = ({ userId }: { userId: string }) => {
      if (userId === selectedUserId) setIsTyping(false);
    };
    socket.on("user_typing", onTyping);
    socket.on("user_stopped_typing", onStopped);
    return () => {
      socket.off("user_typing", onTyping);
      socket.off("user_stopped_typing", onStopped);
    };
  }, [selectedUserId]);

  useEffect(() => {
    if (!selectedGroupId) return;
    const socket = getSocket();
    socket.emit("join_group", { groupId: selectedGroupId });

    const onNewGroupMessage = (msg: GroupMessage) => {
      if (msg.groupId !== selectedGroupId) return;
      queryClient.setQueryData<InfiniteData<GroupMessage[]>>(
        ["group-messages", selectedGroupId],
        (prev) => appendInfiniteMessage(prev, msg),
      );
    };
    const onGroupTyping = ({
      groupId,
      userId,
      firstName,
      lastName,
    }: {
      groupId: string;
      userId: string;
      firstName?: string | null;
      lastName?: string | null;
    }) => {
      if (groupId === selectedGroupId && userId !== user?.id) {
        setIsGroupTyping(true);
        setGroupTypingName(fullName({ firstName, lastName }) || null);
      }
    };
    const onGroupStoppedTyping = ({
      groupId,
      userId,
    }: {
      groupId: string;
      userId: string;
    }) => {
      if (groupId === selectedGroupId && userId !== user?.id) {
        setIsGroupTyping(false);
      }
    };

    socket.on("new_group_message", onNewGroupMessage);
    socket.on("group_typing", onGroupTyping);
    socket.on("group_stopped_typing", onGroupStoppedTyping);

    return () => {
      socket.emit("leave_group", { groupId: selectedGroupId });
      socket.off("new_group_message", onNewGroupMessage);
      socket.off("group_typing", onGroupTyping);
      socket.off("group_stopped_typing", onGroupStoppedTyping);
    };
  }, [selectedGroupId, user?.id, queryClient]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const convoKey = selectedGroupId
      ? `g:${selectedGroupId}`
      : selectedUserId
        ? `u:${selectedUserId}`
        : null;
    if (prevConvoKeyRef.current !== convoKey) {
      // Another conversation in the same scroller: start it at its newest
      // message. The list is bottom-anchored (lib/chat-scroll), so that is
      // simply scrollTop 0 — no animation through the history, and late
      // photo loads above can't push it off.
      prevConvoKeyRef.current = convoKey;
      atBottomRef.current = true;
      setShowScrollDown(false);
      scrollToLatest(el, "auto");
      return;
    }
    // New message/doc: a reader at the bottom stays there by itself (the
    // anchor); one scrolled up is left in place (the button shows).
  }, [
    messages,
    groupMessages,
    currentDocs.length,
    selectedGroupId,
    selectedUserId,
  ]);

  /** Scroll a target (message OR doc) into view and briefly highlight it. */
  // A quoted message older than the loaded pages: load back until it's there.
  // Files are fetched in full, so a quoted file is always rendered.
  const scrollToMessage = (messageId: string) => {
    const loadOlder = selectedGroupId
      ? hasOlderGroup
        ? fetchOlderGroup
        : undefined
      : hasOlderDm
        ? fetchOlderDm
        : undefined;
    void revealInChat(`chat-msg-${messageId}`, loadOlder).then((found) => {
      if (!found) toast.info(tChat("quotedNotFound"));
    });
  };
  const scrollToDoc = (docId: string) => {
    void revealInChat(`chat-doc-${docId}`);
  };

  // One send at a time. An upload takes seconds and the text / files stay in
  // the composer meanwhile, so a second click or Enter would send them again.
  const sendingRef = useRef(false);
  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      await sendNow();
    } finally {
      sendingRef.current = false;
    }
  };

  const sendNow = async () => {
    const trimmed = newMessage.trim();
    const hasFiles = pendingFiles.length > 0;
    if (!trimmed && !hasFiles && !editing) return;

    // Edit mode — PATCH the message instead of sending a new one.
    if (editing) {
      if (!trimmed) return;
      if (trimmed === editing.original.trim()) {
        // No change — just exit edit mode silently.
        setEditing(null);
        setNewMessage("");
        return;
      }
      try {
        if (selectedGroupId) {
          await editGroupMsg.mutateAsync({ id: editing.id, content: trimmed });
        } else if (selectedUserId) {
          await editDm.mutateAsync({ id: editing.id, content: trimmed });
        }
      } finally {
        setEditing(null);
        setNewMessage("");
      }
      return;
    }

    // Jump to the newest on send so your own message is never hidden under
    // the composer, even if you had scrolled up to read history.
    atBottomRef.current = true;

    // replyTo can point at a message OR a document — pass exactly one.
    const replyMsgId =
      replyingTo?.targetType === "msg" ? replyingTo.id : null;
    const replyDocId =
      replyingTo?.targetType === "doc" ? replyingTo.id : null;

    // Telegram-style: when files AND text are sent together, the text becomes
    // the caption on the file bubble — NOT a separate message. Pure text or
    // pure files use the existing single-channel paths.
    if (hasFiles) {
      // Not awaited: the composer is free at once, the upload runs behind
      // its "sending" bubble.
      void sendFiles(pendingFiles, trimmed || null, replyingTo);
      setPendingFiles([]);
    } else if (trimmed) {
      if (selectedGroupId) {
        enqueueMessage({
          kind: "group",
          scopeId: selectedGroupId,
          content: trimmed,
          replyToId: replyMsgId,
          replyToDocumentId: replyDocId,
        });
      } else if (selectedUserId) {
        enqueueMessage({
          kind: "dm",
          scopeId: selectedUserId,
          content: trimmed,
          replyToId: replyMsgId,
          replyToDocumentId: replyDocId,
        });
      }
    }

    setNewMessage("");
    setReplyingTo(null);
  };

  const handleInputChange = (value: string) => {
    setNewMessage(value);
    const socket = getSocket();
    if (selectedGroupId) {
      socket.emit("group_typing", {
        groupId: selectedGroupId,
        name: fullName(user),
      });
    } else if (selectedUserId) {
      socket.emit("typing_start", { receiverId: selectedUserId });
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      if (selectedGroupId) {
        getSocket().emit("group_stopped_typing", { groupId: selectedGroupId });
      } else if (selectedUserId) {
        getSocket().emit("typing_stop", { receiverId: selectedUserId });
      }
    }, 2000);
  };

  const handleEmojiClick = (emojiData: EmojiClickData) => {
    setNewMessage((prev) => prev + emojiData.emoji);
    setShowEmojiPicker(false);
  };

  async function handleAttach(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (attachInputRef.current) attachInputRef.current.value = "";
    if (!files.length) return;
    // Send immediately on selection — no staging / extra Send click. Any
    // active reply target still travels with the upload.
    setReplyingTo(null);
    await sendFiles(files, null, replyingTo);
  }

  // Telegram-style: the files show up in the chat at once and upload in the
  // background, then turn into the stored ones in place (lib/outbox). On
  // failure they go back into the composer queue, caption into the input,
  // if that chat is still open.
  async function sendFiles(
    files: File[],
    caption: string | null,
    reply: typeof replyingTo,
    voice?: { durationMs: number; waveform: string | null },
  ) {
    const groupId = selectedGroupId;
    const otherUserId = selectedUserId;
    if (!user || (!groupId && !otherUserId)) return;
    const conversation = openConversation;
    const quote = replyFields(reply);
    const uploader = {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      avatar: user.avatar ?? null,
      role: user.role,
    };
    const common = {
      conversation,
      files,
      caption,
      durationMs: voice?.durationMs,
      waveform: voice?.waveform,
      meId: user.id,
    };
    const job: OutboxJob<ConversationDocumentFull | GroupDocumentFull> = groupId
      ? createJob<GroupDocumentFull>({
          ...common,
          serverDocs: groupDocs,
          extra: { groupId, fileUrl: "", publicId: null, uploader, ...quote },
        })
      : createJob<ConversationDocumentFull>({
          ...common,
          serverDocs: dmDocs,
          extra: {
            otherUserId: otherUserId!,
            fileUrl: "",
            publicId: null,
            uploader,
            ...quote,
          },
        });
    setOutbox((prev) => [...prev, job]);
    let shown = -1;
    const vars = {
      files,
      replyToMessageId: quote.replyToMessageId,
      replyToDocumentId: quote.replyToDocumentId,
      caption,
      durationMs: voice?.durationMs,
      waveform: voice?.waveform,
      onProgress: (percent: number) => {
        // Re-render on whole steps only: progress events come in bursts.
        const step = Math.floor(percent / 5) * 5;
        if (step === shown) return;
        shown = step;
        setOutbox((prev) =>
          prev.map((j) => (j.id === job.id ? { ...j, progress: step } : j)),
        );
      },
    };
    try {
      // Same tick: cache gets the stored files, the job goes. One render.
      if (groupId) {
        const real = await groupDocUpload.mutateAsync(vars);
        claimJob(job, real);
        queryClient.setQueryData<GroupDocumentFull[]>(
          ["group-documents", groupId],
          (old) => addToDocList(old, real),
        );
      } else {
        const real = await dmDocUpload.mutateAsync(vars);
        claimJob(job, real);
        queryClient.setQueryData<ConversationDocumentFull[]>(
          ["conversation-documents", otherUserId],
          (old) => addToDocList(old, real),
        );
      }
    } catch (err) {
      console.error("[chat] file upload failed", err);
      toast.error(uploadErrorText(err, tUpload));
      dropJob(job);
      if (openConversationRef.current === conversation) {
        setPendingFiles((prev) => addToQueue(files, prev));
        if (caption) setNewMessage((prev) => prev || caption);
      }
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
    <>
      <FileDropZone
        onFiles={addPendingFiles}
        label={tChat("dropToAttach")}
        disabled={!isCompanyActive}
        className={cn("flex flex-col overflow-hidden", className)}
      >
        {header?.({
          openAttachments: () => setAttachmentsOpen(true),
          attachmentsCount: selectedGroupId
            ? groupAttachmentsCount
            : dmAttachmentsCount,
        })}

            <div className="flex-1 relative min-h-0">
              <div
                ref={scrollContainerRef}
                onScroll={handleMessagesScroll}
                className="absolute inset-0 overflow-y-auto p-4 chat-bg-scroll flex flex-col-reverse"
              >
              {/* One block: the reversed scroller only anchors to the bottom. */}
              <div className="grow">
              {loadingMessages && !selectedGroupId ? (
                <MessageListSkeleton />
              ) : (
                <div className="flex flex-col gap-3">
                  <LoadOlderMessages
                    hasOlder={
                      selectedGroupId ? hasOlderGroup : hasOlderDm
                    }
                    isFetchingOlder={
                      selectedGroupId
                        ? isFetchingOlderGroup
                        : isFetchingOlderDm
                    }
                    onLoadOlder={() => {
                      if (selectedGroupId) void fetchOlderGroup();
                      else if (selectedUserId) void fetchOlderDm();
                    }}
                  />
                  {timeline.map((item) => {
                    if (item.kind === "msg") {
                      const msg = item.data;
                      // Backend-authored notice ("added X" / "removed X").
                      // Render as a small centred muted line, no bubble.
                      if (
                        selectedGroupId &&
                        (msg as GroupMessage).isSystem
                      ) {
                        return (
                          <div
                            key={`msg-${msg.id}`}
                            className="flex justify-center py-1"
                          >
                            <span className="text-xs text-muted-foreground italic">
                              {systemMessageText(msg.content, tChat)}
                            </span>
                          </div>
                        );
                      }
                      const isOwn = msg.senderId === user?.id;
                      const senderName =
                        !isOwn && selectedGroupId
                          ? fullName((msg as GroupMessage).sender)
                          : null;
                      const isRead = !selectedGroupId
                        ? (msg as DirectMessage).isRead
                        : null;
                      // Group chats show each sender's avatar beside their
                      // bubble (Telegram-style group identity). DM chats
                      // don't — the header already says who you're talking
                      // to, repeating the avatar on every bubble is noise.
                      const showSenderAvatar = !isOwn && !!selectedGroupId;
                      const groupSender = selectedGroupId
                        ? (msg as GroupMessage).sender
                        : null;
                      return (
                        <div
                          key={`msg-${msg.id}`}
                          className={cn(
                            "group flex items-center gap-2",
                            isOwn ? "justify-end" : "justify-start",
                          )}
                        >
                          {/* Sidekick (own→LEFT). Trigger (mine / idle)
                              + other participant's reactions as plain
                              glyphs next to it. */}
                          {isOwn && !msg.deletedAt && !msg.pending && !msg.failed && (
                            <MessageReactionsCluster
                              messageId={msg.id}
                              type={selectedGroupId ? "GROUP" : "DM"}
                              reactions={msg.reactions ?? []}
                              currentUserId={user?.id}
                              hideOthers={!!selectedGroupId}
                            />
                          )}
                          {showSenderAvatar && groupSender && (
                            <button
                              type="button"
                              onClick={() => onShowUserCard?.(msg.senderId)}
                              className="relative shrink-0"
                              title={tChat("messageUser", {
                                name: senderName ?? tChat("userFallback"),
                              })}
                            >
                              <Avatar className="h-8 w-8">
                                <AvatarImage
                                  src={groupSender.avatar ?? undefined}
                                  alt={fullName(groupSender)}
                                />
                                <AvatarFallback className="text-xs bg-primary/10 text-primary">
                                  {initials(groupSender)}
                                </AvatarFallback>
                              </Avatar>
                              <StatusDot
                                user={groupSender}
                                size="xs"
                                className="absolute -bottom-0.5 -right-0.5"
                              />
                            </button>
                          )}
                          <div
                            className={cn(
                              "flex flex-col gap-0.5 max-w-[70%] min-w-0",
                              isOwn && "items-end",
                            )}
                          >
                            {senderName && (
                              <button
                                type="button"
                                onClick={() => onShowUserCard?.(msg.senderId)}
                                className="text-xs font-semibold opacity-80 hover:underline cursor-pointer text-left px-1"
                              >
                                {senderName}
                              </button>
                            )}
                            <MessageActionsContext
                              actions={{
                                onCopy: () =>
                                  navigator.clipboard.writeText(msg.content),
                                onReply: () =>
                                  setReplyingTo({
                                    id: msg.id,
                                    targetType: "msg",
                                    senderName:
                                      fullName(msg.sender) || null,
                                    content: msg.content,
                                    isDeleted: !!msg.deletedAt,
                                  }),
                                onEdit:
                                  isOwn &&
                                  !msg.deletedAt &&
                                  Date.now() -
                                    new Date(msg.createdAt).getTime() <
                                    EDIT_WINDOW_MS
                                    ? () => {
                                        setEditing({
                                          id: msg.id,
                                          original: msg.content,
                                        });
                                        setNewMessage(msg.content);
                                        setReplyingTo(null);
                                        setPendingFiles([]);
                                      }
                                    : undefined,
                                onDelete: isOwn
                                  ? () => {
                                      if (selectedGroupId)
                                        deleteGroupMsg.mutate(msg.id);
                                      else deleteDm.mutate(msg.id);
                                    }
                                  : undefined,
                              }}
                              isOwn={isOwn}
                              isDeleted={!!msg.deletedAt}
                            >
                              <div
                                id={`chat-msg-${msg.id}`}
                                className={cn(
                                  "rounded-2xl max-w-full transition-shadow",
                                  msg.deletedAt
                                    ? "bg-muted/40 text-muted-foreground italic px-3 py-1"
                                    : cn(
                                        "px-3 py-2",
                                        isOwn
                                          ? "bg-primary text-primary-foreground"
                                          : "bg-muted",
                                      ),
                                )}
                              >
                                {msg.replyTo && (
                                  <MessageQuote
                                    senderName={fullName(msg.replyTo.sender)}
                                    content={msg.replyTo.content}
                                    isDeleted={!!msg.replyTo.deletedAt}
                                    onClick={() =>
                                      scrollToMessage(msg.replyTo!.id)
                                    }
                                    variant={isOwn ? "onPrimary" : "default"}
                                  />
                                )}
                                {msg.replyToDocument && (
                                  <MessageQuote
                                    kind="doc"
                                    senderName={
                                      fullName(msg.replyToDocument.uploader)
                                    }
                                    fileName={docLabel(msg.replyToDocument)}
                                    content=""
                                    isDeleted={!!msg.replyToDocument.deletedAt}
                                    onClick={() =>
                                      scrollToDoc(msg.replyToDocument!.id)
                                    }
                                    variant={isOwn ? "onPrimary" : "default"}
                                  />
                                )}
                                <p
                                  className={cn(
                                    msg.deletedAt
                                      ? "text-xs whitespace-nowrap"
                                      : "text-sm whitespace-pre-wrap break-words",
                                  )}
                                >
                                  {msg.deletedAt
                                    ? tChat("messageDeleted")
                                    : <LinkifiedText text={msg.content} onPrimary={isOwn} />}
                                </p>
                              </div>
                            </MessageActionsContext>
                            <div
                              className={cn(
                                "flex items-center gap-2 px-1 min-h-[20px]",
                                isOwn ? "flex-row-reverse" : "flex-row",
                              )}
                            >
                              <span className="text-[10px] text-muted-foreground/60 flex items-center gap-1 shrink-0">
                                {msg.editedAt && !msg.deletedAt && (
                                  <span
                                    title={tChat("editedAtTitle", {
                                      time: new Date(
                                        msg.editedAt,
                                      ).toLocaleTimeString(locale, {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      }),
                                    })}
                                    className="italic"
                                  >
                                    {tChat("editedMark")}
                                  </span>
                                )}
                                {new Date(msg.createdAt).toLocaleTimeString(
                                  locale,
                                  { hour: "2-digit", minute: "2-digit" },
                                )}
                                {isOwn && !msg.deletedAt && (
                                  <PendingMark msg={msg} />
                                )}
                                {isOwn &&
                                  isRead != null &&
                                  !msg.deletedAt &&
                                  !msg.pending &&
                                  !msg.failed && (
                                  <span
                                    className={cn(isRead && "text-primary")}
                                  >
                                    {isRead ? "✓✓" : "✓"}
                                  </span>
                                )}
                              </span>
                              {/* DM: reactions sit in the bubble's sidekick.
                                  Groups: the Bar below (many reactors). */}
                            </div>
                            {selectedGroupId && !msg.deletedAt && (
                              <MessageReactionsBar
                                messageId={msg.id}
                                type="GROUP"
                                reactions={msg.reactions ?? []}
                                currentUserId={user?.id}
                                isOwn={isOwn}
                              />
                            )}
                          </div>
                          {/* Sidekick (other→RIGHT). */}
                          {!isOwn && !msg.deletedAt && (
                            <MessageReactionsCluster
                              messageId={msg.id}
                              type={selectedGroupId ? "GROUP" : "DM"}
                              reactions={msg.reactions ?? []}
                              currentUserId={user?.id}
                              hideOthers={!!selectedGroupId}
                            />
                          )}
                        </div>
                      );
                    }
                    // kind === "doc"
                    const doc = item.data;
                    const isOwn = doc.uploadedBy === user?.id;
                    // Album: files may also be deleted one by one elsewhere —
                    // it counts as deleted only when none is left.
                    const albumLive = item.album?.filter(
                      (d) => !d.deletedAt && d.signedUrl,
                    );
                    const isDeleted = albumLive
                      ? albumLive.length === 0
                      : !!doc.deletedAt;
                    const isPhoto = doc.fileType === "PHOTO";
                    // Still uploading (lib/outbox): no menu / reactions yet.
                    const pending = isPending(doc);
                    const senderName =
                      !isOwn && selectedGroupId
                        ? fullName(doc.uploader)
                        : null;
                    const avatarName = !isOwn
                      ? selectedGroupId
                        ? fullName(doc.uploader)
                        : fullName(selectedUser)
                      : null;
                    const senderInitials = (avatarName ?? "??")
                      .slice(0, 2)
                      .toUpperCase();
                    const ext =
                      doc.fileName.split(".").pop()?.toUpperCase() ?? "FILE";
                    const docReplyToMsg =
                      "replyTo" in doc ? doc.replyTo : null;
                    const docReplyToDoc =
                      "replyToDocument" in doc
                        ? doc.replyToDocument
                        : null;
                    return (
                      <div
                        key={`doc-${stableKey(doc.id)}`}
                        className={cn(
                          // A photo album is a big block — give the reaction
                          // button beside it room, so it doesn't sit on the grid.
                          "group flex items-center",
                          albumLive ? "gap-4" : "gap-2",
                          isOwn ? "justify-end" : "justify-start",
                          pending && "pointer-events-none",
                        )}
                      >
                        {/* Sidekick (own→LEFT) — cluster style. */}
                        {isOwn && !isDeleted && (
                          <MessageReactionsCluster
                            messageId={doc.id}
                            type={selectedGroupId ? "GROUP_DOC" : "DM_DOC"}
                            reactions={
                              (doc as { reactions?: MessageReactionRow[] })
                                .reactions ?? []
                            }
                            currentUserId={user?.id}
                            hideOthers={!!selectedGroupId}
                          />
                        )}
                        {!isOwn &&
                          (selectedGroupId ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenUser?.(doc.uploadedBy)
                              }
                              className="shrink-0"
                            >
                              <Avatar className="h-8 w-8">
                                <AvatarFallback className="text-xs bg-primary/10 text-primary">
                                  {senderInitials}
                                </AvatarFallback>
                              </Avatar>
                            </button>
                          ) : (
                            <Avatar className="h-8 w-8 shrink-0">
                              <AvatarFallback className="text-xs bg-primary/10 text-primary">
                                {senderInitials}
                              </AvatarFallback>
                            </Avatar>
                          ))}
                        <div
                          className={cn(
                            "flex flex-col gap-0.5 max-w-[70%] min-w-0",
                            isOwn && "items-end",
                          )}
                        >
                          {senderName && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenUser?.(doc.uploadedBy)
                              }
                              className="text-xs font-semibold opacity-80 hover:underline cursor-pointer text-left px-1"
                            >
                              {senderName}
                            </button>
                          )}
                          <MessageActionsContext
                            actions={{
                              onCopy: () =>
                                navigator.clipboard.writeText(
                                  item.album
                                    ? doc.caption || docLabel(doc)
                                    : doc.fileName,
                                ),
                              onReply: () =>
                                setReplyingTo({
                                  id: doc.id,
                                  targetType: "doc",
                                  senderName: fullName(doc.uploader) || null,
                                  content: docLabel(doc),
                                  isDeleted,
                                }),
                              // An album is one message — it goes as a whole.
                              onDelete: isOwn
                                ? () => {
                                    if (item.album) {
                                      if (selectedGroupId)
                                        deleteGroupAlbum.mutate(doc.id);
                                      else deleteDmAlbum.mutate(doc.id);
                                    } else if (selectedGroupId)
                                      deleteGroupDoc.mutate(doc.id);
                                    else deleteDmDoc.mutate(doc.id);
                                  }
                                : undefined,
                            }}
                            isOwn={isOwn}
                            isDeleted={isDeleted}
                          >
                            <div
                              id={`chat-doc-${doc.id}`}
                              className="max-w-full transition-shadow"
                            >
                              {(docReplyToMsg || docReplyToDoc) && (
                                <div className={cn(
                                  "rounded-md mb-1",
                                  isOwn ? "" : "",
                                )}>
                                  {docReplyToMsg && (
                                    <MessageQuote
                                      senderName={fullName(docReplyToMsg.sender)}
                                      content={docReplyToMsg.content}
                                      isDeleted={!!docReplyToMsg.deletedAt}
                                      onClick={() =>
                                        scrollToMessage(docReplyToMsg.id)
                                      }
                                      variant="default"
                                    />
                                  )}
                                  {docReplyToDoc && (
                                    <MessageQuote
                                      kind="doc"
                                      senderName={fullName(docReplyToDoc.uploader)}
                                      fileName={docLabel(docReplyToDoc)}
                                      content=""
                                      isDeleted={!!docReplyToDoc.deletedAt}
                                      onClick={() =>
                                        scrollToDoc(docReplyToDoc.id)
                                      }
                                      variant="default"
                                    />
                                  )}
                                </div>
                              )}
                              {isDeleted ? (
                                <div className="rounded-lg bg-muted/40 text-muted-foreground italic px-3 py-1 text-xs whitespace-nowrap">
                                  {tChat("fileDeleted")}
                                </div>
                              ) : albumLive ? (
                                // Album: photo grid (+N), other files, caption once.
                                <div
                                  className={cn(
                                    "rounded-2xl overflow-hidden border w-fit max-w-[260px]",
                                    (doc.caption ||
                                      albumLive.some(
                                        (d) => d.fileType !== "PHOTO",
                                      )) &&
                                      (isOwn
                                        ? "bg-primary text-primary-foreground"
                                        : "bg-muted"),
                                  )}
                                >
                                  <AlbumGrid
                                    photos={albumLive.filter(
                                      (d) => d.fileType === "PHOTO",
                                    )}
                                    onOpen={openPhoto}
                                    anchorId={(id) =>
                                      id === doc.id ? undefined : `chat-doc-${id}`
                                    }
                                  />
                                  {albumLive
                                    .filter((d) => d.fileType !== "PHOTO")
                                    .map((d) => (
                                      <div
                                        key={stableKey(d.id)}
                                        id={`chat-doc-${d.id}`}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() =>
                                          openUrlInViewer(d.signedUrl, d.fileName)
                                        }
                                        onKeyDown={(e) =>
                                          e.key === "Enter" &&
                                          openUrlInViewer(d.signedUrl, d.fileName)
                                        }
                                        className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:opacity-80 transition-opacity"
                                      >
                                        <FileText className="h-5 w-5 shrink-0" />
                                        <div className="flex flex-col min-w-0 flex-1">
                                          <span className="text-sm truncate max-w-[180px] leading-tight">
                                            {d.fileName}
                                          </span>
                                          <span
                                            className={cn(
                                              "text-[10px] leading-tight",
                                              isOwn
                                                ? "text-primary-foreground/70"
                                                : "text-muted-foreground",
                                            )}
                                          >
                                            {d.fileName
                                              .split(".")
                                              .pop()
                                              ?.toUpperCase() ?? "FILE"}
                                          </span>
                                        </div>
                                        <button
                                          title={tActions("download")}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void downloadChatDoc(
                                              selectedGroupId ? "group" : "dm",
                                              d.id,
                                            );
                                          }}
                                          className="shrink-0 opacity-70 hover:opacity-100"
                                        >
                                          <Download className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    ))}
                                  {doc.caption && (
                                    <p className="text-sm whitespace-pre-wrap break-words px-3 py-2">
                                      <LinkifiedText text={doc.caption} onPrimary={isOwn} />
                                    </p>
                                  )}
                                </div>
                              ) : isPhoto ? (
                                <div
                                  className={cn(
                                    "relative rounded-2xl overflow-hidden border max-w-[220px]",
                                    doc.caption &&
                                      (isOwn
                                        ? "bg-primary text-primary-foreground"
                                        : "bg-muted"),
                                  )}
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={doc.thumbUrl || doc.signedUrl}
                                    alt={doc.fileName}
                                    loading="lazy"
                                    onClick={() => openPhoto(doc.id)}
                                    className="block max-w-[220px] max-h-[200px] w-full object-cover cursor-pointer"
                                  />
                                  <UploadProgress progress={uploadProgress(doc)} />
                                  {doc.caption && (
                                    <p className="text-sm whitespace-pre-wrap break-words px-3 py-2">
                                      <LinkifiedText text={doc.caption} onPrimary={isOwn} />
                                    </p>
                                  )}
                                </div>
                              ) : doc.fileType === "AUDIO" ? (
                                <div
                                  className={cn(
                                    "rounded-2xl border overflow-hidden",
                                    isOwn
                                      ? "bg-primary text-primary-foreground"
                                      : "bg-muted",
                                  )}
                                >
                                  <VoiceMessagePlayer
                                    src={doc.signedUrl}
                                    durationMs={
                                      (doc as { durationMs?: number | null })
                                        .durationMs
                                    }
                                    waveform={
                                      (doc as { waveform?: string | null })
                                        .waveform
                                    }
                                    isMine={isOwn}
                                  />
                                  {doc.caption && (
                                    <p className="text-sm whitespace-pre-wrap break-words px-3 pb-2">
                                      <LinkifiedText text={doc.caption} onPrimary={isOwn} />
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <div
                                  className={cn(
                                    "rounded-2xl border overflow-hidden",
                                    isOwn
                                      ? "bg-primary text-primary-foreground"
                                      : "bg-muted",
                                  )}
                                >
                                  <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() =>
                                      openUrlInViewer(doc.signedUrl, doc.fileName)
                                    }
                                    onKeyDown={(e) =>
                                      e.key === "Enter" &&
                                      openUrlInViewer(doc.signedUrl, doc.fileName)
                                    }
                                    className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:opacity-80 transition-opacity"
                                  >
                                    <FileText className="h-5 w-5 shrink-0" />
                                    <div className="flex flex-col min-w-0 flex-1">
                                      <span className="text-sm truncate max-w-[180px] leading-tight">
                                        {doc.fileName}
                                      </span>
                                      <span
                                        className={cn(
                                          "text-[10px] leading-tight",
                                          isOwn
                                            ? "text-primary-foreground/70"
                                            : "text-muted-foreground",
                                        )}
                                      >
                                        {ext}
                                      </span>
                                    </div>
                                    <button
                                      title={tActions("download")}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void downloadChatDoc(
                                          selectedGroupId ? "group" : "dm",
                                          doc.id,
                                        );
                                      }}
                                      className="shrink-0 opacity-70 hover:opacity-100"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                  {doc.caption && (
                                    <p className="text-sm whitespace-pre-wrap break-words px-3 pb-2">
                                      <LinkifiedText text={doc.caption} onPrimary={isOwn} />
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          </MessageActionsContext>
                          <div
                            className={cn(
                              "flex items-center gap-2 px-1 min-h-[20px]",
                              isOwn ? "flex-row-reverse" : "flex-row",
                            )}
                          >
                            <span className="text-[10px] text-muted-foreground/60 flex items-center gap-1 shrink-0">
                              {new Date(doc.createdAt).toLocaleTimeString(
                                locale,
                                { hour: "2-digit", minute: "2-digit" },
                              )}
                              {isOwn && !isDeleted && pending && <UploadingTick />}
                              {isOwn && !selectedGroupId && !isDeleted && !pending && (
                                <span
                                  className={cn(
                                    (doc as ConversationDocumentFull).isRead &&
                                      "text-primary",
                                  )}
                                >
                                  {(doc as ConversationDocumentFull).isRead
                                    ? "✓✓"
                                    : "✓"}
                                </span>
                              )}
                            </span>
                            {/* DM: sidekick cluster. Groups: Bar below. */}
                          </div>
                          {selectedGroupId && !isDeleted && (
                            <MessageReactionsBar
                              messageId={doc.id}
                              type="GROUP_DOC"
                              reactions={
                                (doc as { reactions?: MessageReactionRow[] })
                                  .reactions ?? []
                              }
                              currentUserId={user?.id}
                              isOwn={isOwn}
                            />
                          )}
                        </div>
                        {/* Sidekick (other→RIGHT) — cluster style. */}
                        {!isOwn && !isDeleted && (
                          <MessageReactionsCluster
                            messageId={doc.id}
                            type={selectedGroupId ? "GROUP_DOC" : "DM_DOC"}
                            reactions={
                              (doc as { reactions?: MessageReactionRow[] })
                                .reactions ?? []
                            }
                            currentUserId={user?.id}
                            hideOthers={!!selectedGroupId}
                          />
                        )}
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
              {/* Typing — no background of its own: sticks to the bottom of
                  the message list, over the chat wallpaper. */}
              {!selectedGroupId && isTyping && (
                <div className="sticky bottom-0 pt-1 text-xs text-muted-foreground flex items-center gap-1">
                  <span>
                    {tChat("userTyping", {
                      name: fullName(selectedUser) || tChat("someone"),
                    })}
                  </span>
                  <span className="flex gap-0.5">
                    <span className="animate-bounce delay-0">.</span>
                    <span className="animate-bounce delay-100">.</span>
                    <span className="animate-bounce delay-200">.</span>
                  </span>
                </div>
              )}
              {selectedGroupId && isGroupTyping && (
                <div className="sticky bottom-0 pt-1 text-xs text-muted-foreground flex items-center gap-1">
                  <span>
                    {tChat("userTyping", {
                      name: groupTypingName ?? tChat("someone"),
                    })}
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
              {showScrollDown && (
                <button
                  type="button"
                  onClick={() => scrollToBottom("smooth")}
                  aria-label={tChat("scrollToLatest")}
                  title={tChat("scrollToLatest")}
                  className="absolute bottom-4 right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full border bg-background/90 text-foreground shadow-md backdrop-blur transition hover:bg-muted"
                >
                  <ChevronDown className="h-[22px] w-[22px]" />
                </button>
              )}
            </div>

            {editing && (
              <div className="px-4 pt-2 shrink-0 border-t flex items-start gap-2">
                <div className="flex-1 border-l-2 border-primary pl-2 py-1 bg-primary/5 rounded-r">
                  <p className="text-[11px] font-semibold text-primary leading-tight flex items-center gap-1">
                    <Pencil className="h-3 w-3" />
                    {tChat("editingMessage")}
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-tight truncate">
                    {editing.original}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setNewMessage("");
                  }}
                  title={tChat("cancelEditing")}
                  className="h-6 w-6 rounded hover:bg-muted flex items-center justify-center text-muted-foreground shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {replyingTo && !editing && (
              <div className="px-4 pt-2 shrink-0 border-t flex items-start gap-2">
                <div className="flex-1 border-l-2 border-primary pl-2 py-1 bg-primary/5 rounded-r">
                  <p className="text-[11px] font-semibold text-primary leading-tight">
                    {tChat("replyTo", {
                      name: replyingTo.senderName ?? tChat("unknown"),
                    })}
                  </p>
                  <p
                    className={cn(
                      "text-[11px] text-muted-foreground leading-tight truncate flex items-center gap-1",
                      replyingTo.isDeleted && "italic",
                    )}
                  >
                    {replyingTo.targetType === "doc" &&
                      !replyingTo.isDeleted && (
                        <Paperclip className="h-3 w-3 shrink-0" />
                      )}
                    <span className="truncate">
                      {replyingTo.isDeleted
                        ? replyingTo.targetType === "doc"
                          ? tChat("fileDeleted")
                          : tChat("messageDeleted")
                        : replyingTo.content}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  title={tChat("cancelReply")}
                  className="h-6 w-6 rounded hover:bg-muted flex items-center justify-center text-muted-foreground shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <PendingFiles
              files={pendingFiles}
              onRemove={removePendingFile}
              removeLabel={tChat("removeFile")}
              className="px-4 pt-2 shrink-0"
            />

            {!isCompanyActive ? (
              <div className="p-4 shrink-0 border-t text-center text-xs text-muted-foreground">
                {tChat("companyDeactivatedNotice")}
              </div>
            ) : (
              <form
                ref={composerFormRef}
                onSubmit={handleSend}
                className={cn(
                  "p-4 shrink-0 flex items-end gap-2",
                  !replyingTo &&
                    !editing &&
                    pendingFiles.length === 0 &&
                    "border-t",
                )}
              >
                <VoiceRecorder onSend={sendVoice} disabled={!!editing}>
                  {(mic) => (
                    <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 rounded-full"
                  onClick={() => attachInputRef.current?.click()}
                  title={tChat("attachFile")}
                >
                  <Paperclip className="h-4 w-4" />
                </Button>
                <input
                  ref={attachInputRef}
                  type="file"
                  multiple
                  accept={CHAT_FILE_ACCEPT}
                  className="hidden"
                  onChange={handleAttach}
                />
                <Popover open={showEmojiPicker} onOpenChange={setShowEmojiPicker}>
                  <PopoverTrigger asChild>
                    <Button type="button" variant="ghost" size="icon" className="h-11 w-11 rounded-full">
                      <Smile className="h-4 w-4" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    className="w-auto p-0 border-none"
                    side="top"
                    align="start"
                    onOpenAutoFocus={(e) => e.preventDefault()}
                  >
                    <EmojiPicker
                      onEmojiClick={handleEmojiClick}
                      theme={pickerTheme}
                      skinTonesDisabled
                      searchDisabled={false}
                    />
                  </PopoverContent>
                </Popover>
                <ChatInput
                  value={newMessage}
                  onValueChange={handleInputChange}
                  onEnter={() => composerFormRef.current?.requestSubmit()}
                  onPasteFiles={editing ? undefined : addPendingFiles}
                  onKeyDown={(e) => {
                    if (editing && e.key === "Escape") {
                      e.preventDefault();
                      setEditing(null);
                      setNewMessage("");
                    }
                  }}
                  placeholder={
                    editing
                      ? tChat("editPlaceholder")
                      : tChat("messagePlaceholder")
                  }
                  className="flex-1"
                />
                {/* Empty composer → the mic takes the Send button's place. */}
                {mic && !editing && !newMessage.trim() && pendingFiles.length === 0 ? (
                  mic
                ) : (
                <Button
                  type="submit"
                  size="icon"
                  className="h-11 w-11 rounded-full"
                  title={editing ? tActions("save") : tChat("send")}
                  disabled={
                    editing
                      ? !newMessage.trim()
                      : !newMessage.trim() && pendingFiles.length === 0
                  }
                >
                  {editing ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
                )}
                    </>
                  )}
                </VoiceRecorder>
              </form>
            )}
      </FileDropZone>

      <PhotoGallery
        photos={galleryPhotos}
        startIndex={galleryIndex}
        onClose={() => setGalleryIndex(null)}
        onDownload={(photo) =>
          downloadChatDoc(selectedGroupId ? "group" : "dm", photo.id)
        }
      />

      <MessageAttachmentsSheet
        open={attachmentsOpen}
        onOpenChange={setAttachmentsOpen}
        onOpenPhoto={(id) => {
          setAttachmentsOpen(false);
          openPhoto(id);
        }}
        source={selectedGroupId ? "group" : "dm"}
        targetId={selectedGroupId ?? selectedUserId ?? ""}
        title={
          selectedGroupId
            ? (selectedGroup?.name ?? t("groupTitleFallback"))
            : (fullName(selectedUser) || t("conversationFallback"))
        }
      />
    </>
  );
}
