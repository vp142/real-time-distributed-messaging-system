import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  connectSocketWithToken,
  disconnectSocket,
  socket,
} from "./socket/socket";
import "./App.css";

type MessageStatus = "PENDING" | "SENT" | "FAILED";

type MessageAttachment = {
  id?: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  createdAt?: string;
};

type MessageReaction = {
  id?: string;
  emoji: string;
  userId: string;
  createdAt?: string;
  user?: {
    id: string;
    name: string;
    email: string;
  };
};

type MessageReceipt = {
  id?: string;
  userId: string;
  deliveredAt?: string | null;
  readAt?: string | null;
};

type MessageReplyPreview = {
  id: string;
  chatId: string;
  senderId: string;
  content: string;
  createdAt: string;
  editedAt?: string | null;
  deletedAt?: string | null;
  attachments?: MessageAttachment[];
  sender?: {
    id: string;
    name: string;
    email: string;
  };
};

type Message = {
  id?: string;
  chatId: string;
  senderId: string;
  content: string;
  createdAt: string;
  updatedAt?: string;
  editedAt?: string | null;
  deletedAt?: string | null;
  clientMessageId?: string | null;
  status?: MessageStatus;
  attachments?: MessageAttachment[];
  reactions?: MessageReaction[];
  receipts?: MessageReceipt[];
  replyTo?: MessageReplyPreview | null;
  sender?: {
    id: string;
    name: string;
    email: string;
  };
};

type LoginResponse = {
  message: string;
  accessToken: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
};

type CurrentUser = {
  id: string;
  name: string;
  email: string;
};

type SearchUser = {
  id: string;
  name: string;
  email: string;
};

type ChatMember = {
  id: string;
  userId: string;
  role?: "OWNER" | "MEMBER";
  user: {
    id: string;
    name: string;
    email: string;
  };
};

type Chat = {
  id: string;
  name: string | null;
  type: "DIRECT" | "GROUP";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  members: ChatMember[];
  messages?: Message[];
  _count?: {
    messages: number;
  };
};

type TypingEvent = {
  chatId: string;
  userId: string;
  email: string;
  isTyping: boolean;
};

type PresenceEvent = {
  userId: string;
  email: string;
  isOnline: boolean;
};

type MessagesReadEvent = {
  chatId: string;
  readByUserId: string;
  messageIds: string[];
  readAt: string | null;
};

type MessagePageResponse = {
  items: Message[];
  nextCursor: string | null;
};

type MessageContextResponse = {
  items: Message[];
  focusMessageId: string;
  hasOlderMessages: boolean;
  hasNewerMessages: boolean;
};

type UploadAttachmentResponse = MessageAttachment;

const STORAGE_TOKEN_KEY = "rtms_token";
const STORAGE_USER_KEY = "rtms_user";
const API_BASE_URL = "http://localhost:3000";
const FALLBACK_CHAT_PANEL_TITLE = "Select a chat";
const AVAILABLE_REACTIONS = ["👍", "❤️", "😂", "🔥", "🎉", "👀"];

const formatMessageTime = (timestamp: string) =>
  new Date(timestamp).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const formatDateDivider = (timestamp: string) =>
  new Date(timestamp).toLocaleDateString([], {
    weekday: "short",
    month: "long",
    day: "numeric",
  });

const getInitials = (name: string) =>
  name
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

const isSameDay = (left: string, right: string) =>
  new Date(left).toDateString() === new Date(right).toDateString();

const isSameMinuteWindow = (left: string, right: string, maxMinutes = 5) =>
  Math.abs(new Date(left).getTime() - new Date(right).getTime()) <
  maxMinutes * 60 * 1000;

const isImageAttachment = (attachment: MessageAttachment) =>
  attachment.mimeType.startsWith("image/");

const safeReadUser = () => {
  const raw = localStorage.getItem(STORAGE_USER_KEY);

  if (!raw) return null;

  try {
    return JSON.parse(raw) as CurrentUser;
  } catch {
    localStorage.removeItem(STORAGE_USER_KEY);
    return null;
  }
};

const sortChats = (items: Chat[]) =>
  [...items].sort(
    (left, right) =>
      new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime(),
  );

const getMessagePreview = (message?: Message) => {
  if (!message) return "No messages yet";
  if (message.deletedAt) return "Message deleted";
  if (message.content.trim()) return message.content;
  if ((message.attachments?.length ?? 0) > 0) {
    return `${message.attachments?.length} attachment${message.attachments?.length === 1 ? "" : "s"}`;
  }
  return "No messages yet";
};

const getReplyPreviewText = (
  message?: MessageReplyPreview | Message | null,
) => {
  if (!message) return "";
  if (message.deletedAt) return "Message deleted";
  if (message.content.trim()) return message.content;
  if ((message.attachments?.length ?? 0) > 0) {
    return `${message.attachments?.length} attachment${message.attachments?.length === 1 ? "" : "s"}`;
  }
  return "Reply";
};

const summarizeMessageReactions = (
  message: Message,
  currentUserId: string | undefined,
) => {
  const grouped = new Map<
    string,
    { emoji: string; count: number; reactedByCurrentUser: boolean }
  >();

  for (const reaction of message.reactions ?? []) {
    const existing = grouped.get(reaction.emoji);

    if (existing) {
      existing.count += 1;
      existing.reactedByCurrentUser =
        existing.reactedByCurrentUser || reaction.userId === currentUserId;
      continue;
    }

    grouped.set(reaction.emoji, {
      emoji: reaction.emoji,
      count: 1,
      reactedByCurrentUser: reaction.userId === currentUserId,
    });
  }

  return [...grouped.values()];
};

const applyReadReceiptToMessages = (
  previous: Message[],
  event: MessagesReadEvent,
) =>
  previous.map((message) => {
    if (!message.id || !event.messageIds.includes(message.id)) {
      return message;
    }

    const nextReceipts = (message.receipts ?? []).map((receipt) =>
      receipt.userId === event.readByUserId
        ? { ...receipt, readAt: event.readAt }
        : receipt,
    );

    return {
      ...message,
      receipts: nextReceipts,
    };
  });

const getSenderDeliveryLabel = (
  message: Message,
  currentUserId: string | undefined,
  selectedChat: Chat | null,
) => {
  if (message.status === "PENDING") return "Sending";
  if (message.status === "FAILED") return "Failed";
  if (!currentUserId || message.senderId !== currentUserId) return "";

  const recipientIds =
    selectedChat?.members
      .map((member) => member.user.id)
      .filter((userId) => userId !== currentUserId) ?? [];

  if (recipientIds.length === 0) return "Sent";

  const receipts = message.receipts ?? [];
  const deliveredCount = receipts.filter((receipt) => receipt.deliveredAt).length;
  const readCount = receipts.filter((receipt) => receipt.readAt).length;

  if (readCount >= recipientIds.length) return "Read";
  if (deliveredCount >= recipientIds.length) return "Delivered";
  return "Sent";
};

function App() {
  const [connected, setConnected] = useState(false);
  const [joined, setJoined] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const [token, setToken] = useState<string>(() => {
    return localStorage.getItem(STORAGE_TOKEN_KEY) ?? "";
  });

  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(() =>
    safeReadUser(),
  );

  const [email, setEmail] = useState("user1@example.com");
  const [password, setPassword] = useState("password123");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const [chatId, setChatId] = useState("");
  const [chats, setChats] = useState<Chat[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [chatsError, setChatsError] = useState("");

  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [userSearchResults, setUserSearchResults] = useState<SearchUser[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [searchedUsers, setSearchedUsers] = useState(false);
  const [userSearchError, setUserSearchError] = useState("");

  const [selectedGroupMembers, setSelectedGroupMembers] = useState<SearchUser[]>([]);
  const [groupName, setGroupName] = useState("");
  const [creatingChat, setCreatingChat] = useState(false);
  const [createChatError, setCreateChatError] = useState("");

  const [groupDraftName, setGroupDraftName] = useState("");
  const [groupActionError, setGroupActionError] = useState("");
  const [savingGroupName, setSavingGroupName] = useState(false);
  const [groupMemberSearchQuery, setGroupMemberSearchQuery] = useState("");
  const [groupMemberSearchResults, setGroupMemberSearchResults] = useState<
    SearchUser[]
  >([]);
  const [searchingGroupMembers, setSearchingGroupMembers] = useState(false);
  const [savingGroupMembers, setSavingGroupMembers] = useState(false);
  const [leavingGroup, setLeavingGroup] = useState(false);

  const [content, setContent] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextMessagesCursor, setNextMessagesCursor] = useState<string | null>(
    null,
  );
  const [historyError, setHistoryError] = useState("");
  const [composerError, setComposerError] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [updatingReactionKey, setUpdatingReactionKey] = useState<string | null>(
    null,
  );

  const [messageSearchQuery, setMessageSearchQuery] = useState("");
  const [messageSearchResults, setMessageSearchResults] = useState<Message[]>([]);
  const [searchingMessages, setSearchingMessages] = useState(false);
  const [messageSearchError, setMessageSearchError] = useState("");
  const [focusedMessageId, setFocusedMessageId] = useState<string | null>(null);

  const [typingUsers, setTypingUsers] = useState<TypingEvent[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);

  const typingTimeoutRef = useRef<number | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const loadingOlderMessagesRef = useRef(false);
  const shouldRestoreScrollRef = useRef(false);
  const shouldScrollToBottomRef = useRef(false);
  const previousScrollHeightRef = useRef(0);
  const previousScrollTopRef = useRef(0);
  const pendingFocusMessageIdRef = useRef<string | null>(null);

  const isAuthenticated = useMemo(
    () => !!token && !!currentUser,
    [token, currentUser],
  );

  const selectedChat = useMemo(
    () => chats.find((chat) => chat.id === chatId) ?? null,
    [chats, chatId],
  );

  const isGroupOwner =
    !!selectedChat &&
    selectedChat.type === "GROUP" &&
    selectedChat.createdBy === currentUser?.id;

  const getChatDisplayName = useCallback(
    (chat: Chat) => {
      if (chat.type === "GROUP") {
        return chat.name || "Unnamed Group";
      }

      const otherMember = chat.members.find(
        (member) => member.user.id !== currentUser?.id,
      );

      return otherMember?.user.name || "Direct Chat";
    },
    [currentUser?.id],
  );

  const selectedChatTitle = selectedChat
    ? getChatDisplayName(selectedChat)
    : FALLBACK_CHAT_PANEL_TITLE;

  useLayoutEffect(() => {
    const textarea = composerTextareaRef.current;

    if (!textarea) return;

    textarea.style.height = "auto";

    const nextHeight = Math.min(Math.max(textarea.scrollHeight, 40), 80);

    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = textarea.scrollHeight > 80 ? "auto" : "hidden";
  }, [content, chatId]);

  const isNearBottom = () => {
    const container = messagesContainerRef.current;

    if (!container) return true;

    return (
      container.scrollHeight - container.scrollTop - container.clientHeight < 80
    );
  };

  const closeSidebar = () => {
    setIsSidebarOpen(false);
  };

  const handleSelectChat = (nextChatId: string) => {
    setChatId(nextChatId);
    closeSidebar();
  };

  const mergeChatIntoState = useCallback((incomingChat: Chat) => {
    setChats((previous) => {
      const otherChats = previous.filter((chat) => chat.id !== incomingChat.id);
      return sortChats([incomingChat, ...otherChats]);
    });
  }, []);

  const removeChatFromState = useCallback((removedChatId: string) => {
    setChats((previous) => previous.filter((chat) => chat.id !== removedChatId));
    setMessages((previous) =>
      previous.filter((message) => message.chatId !== removedChatId),
    );
    setHasMoreMessages(false);
    setNextMessagesCursor(null);

    if (chatId === removedChatId) {
      setChatId("");
    }
  }, [chatId]);

  useEffect(() => {
    if (!token) {
      disconnectSocket();
      setConnected(false);
      setJoined(false);
      return;
    }

    const handleConnect = () => {
      setConnected(true);
      socket.emit("get_online_users");
    };

    const handleDisconnect = () => {
      setConnected(false);
      setJoined(false);
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);

    if (!socket.connected) {
      connectSocketWithToken(token);
    } else {
      setConnected(true);
      socket.emit("get_online_users");
    }

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
    };
  }, [token]);

  const fetchChats = useCallback(async () => {
    if (!token) return;

    try {
      setLoadingChats(true);
      setChatsError("");

      const response = await fetch(`${API_BASE_URL}/chats`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to load chats: ${response.status}`);
      }

      const data: Chat[] = await response.json();
      const sorted = sortChats(data);
      setChats(sorted);

      if (sorted.length === 0) {
        setChatId("");
        return;
      }

      const stillSelected = sorted.some((chat) => chat.id === chatId);

      if (!stillSelected) {
        setChatId(sorted[0].id);
      }
    } catch (error) {
      console.error("Failed to load chats", error);
      setChatsError("Failed to load chats");
    } finally {
      setLoadingChats(false);
    }
  }, [token, chatId]);

  const markChatAsRead = useCallback(async (targetChatId: string) => {
    if (!token || !targetChatId.trim()) return;

    try {
      const response = await fetch(
        `${API_BASE_URL}/messages/${targetChatId}/read`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to mark chat as read: ${response.status}`);
      }

      const result = (await response.json()) as MessagesReadEvent;

      if (targetChatId === chatId && result.readAt && result.messageIds.length > 0) {
        setMessages((previous) => applyReadReceiptToMessages(previous, result));
      }

      await fetchChats();
    } catch (error) {
      console.error("Failed to mark chat as read", error);
    }
  }, [token, chatId, fetchChats]);

  useEffect(() => {
    const handleNewMessage = (message: Message) => {
      const shouldStickToBottom = message.chatId === chatId && isNearBottom();

      if (message.chatId === chatId) {
        setMessages((previous) => {
          const optimisticIndex = previous.findIndex(
            (candidate) =>
              !!message.clientMessageId &&
              candidate.clientMessageId === message.clientMessageId,
          );

          if (optimisticIndex !== -1) {
            const updated = [...previous];
            updated[optimisticIndex] = {
              ...message,
              status: "SENT",
            };
            return updated;
          }

          const exists = previous.some(
            (candidate) =>
              (candidate.id && message.id && candidate.id === message.id) ||
              (!!candidate.clientMessageId &&
                !!message.clientMessageId &&
                candidate.clientMessageId === message.clientMessageId),
          );

          if (exists) return previous;

          if (shouldStickToBottom) {
            shouldScrollToBottomRef.current = true;
          }

          return [...previous, { ...message, status: message.status ?? "SENT" }];
        });
      }

      setChats((previous) =>
        sortChats(
          previous.map((chat) =>
            chat.id === message.chatId
              ? {
                  ...chat,
                  messages: [message],
                  updatedAt: message.updatedAt ?? message.createdAt,
                }
              : chat,
          ),
        ),
      );

      if (message.chatId === chatId && message.senderId !== currentUser?.id) {
        void markChatAsRead(message.chatId);
      }
    };

    const handleMessageUpdated = (message: Message) => {
      if (message.chatId === chatId) {
        setMessages((previous) =>
          previous.map((candidate) =>
            candidate.id === message.id ? { ...message, status: "SENT" } : candidate,
          ),
        );
      }

      setChats((previous) =>
        previous.map((chat) => {
          const preview = chat.messages?.[0];

          if (chat.id !== message.chatId) return chat;
          if (!preview || preview.id !== message.id) return chat;

          return {
            ...chat,
            messages: [message],
          };
        }),
      );
    };

    const handleMessageDeleted = (message: Message) => {
      handleMessageUpdated(message);
    };

    const handleMessageReactionUpdated = (message: Message) => {
      handleMessageUpdated(message);
    };

    const handleJoinedChat = () => {
      setJoined(true);
    };

    const handleUserTyping = (event: TypingEvent) => {
      if (event.chatId !== chatId) return;
      if (event.userId === currentUser?.id) return;

      setTypingUsers((previous) => {
        const others = previous.filter((user) => user.userId !== event.userId);
        if (!event.isTyping) return others;
        return [...others, event];
      });
    };

    const handlePresenceUpdate = (event: PresenceEvent) => {
      setOnlineUserIds((previous) => {
        const filtered = previous.filter((id) => id !== event.userId);
        if (!event.isOnline) return filtered;
        return [...filtered, event.userId];
      });
    };

    const handleOnlineUsersList = (users: string[]) => {
      setOnlineUserIds(users);
    };

    const handleMessagesRead = (event: MessagesReadEvent) => {
      if (event.chatId !== chatId) return;
      setMessages((previous) => applyReadReceiptToMessages(previous, event));
    };

    const handleChatUpdated = (chat: Chat) => {
      mergeChatIntoState(chat);
    };

    const handleChatMemberRemoved = (event: { chatId: string; userId: string }) => {
      if (event.userId === currentUser?.id) {
        removeChatFromState(event.chatId);
      }

      void fetchChats();
    };

    socket.on("new_message", handleNewMessage);
    socket.on("message_updated", handleMessageUpdated);
    socket.on("message_deleted", handleMessageDeleted);
    socket.on("message_reaction_updated", handleMessageReactionUpdated);
    socket.on("joined_chat", handleJoinedChat);
    socket.on("user_typing", handleUserTyping);
    socket.on("presence_update", handlePresenceUpdate);
    socket.on("online_users_list", handleOnlineUsersList);
    socket.on("messages_read", handleMessagesRead);
    socket.on("chat_updated", handleChatUpdated);
    socket.on("chat_member_removed", handleChatMemberRemoved);

    return () => {
      socket.off("new_message", handleNewMessage);
      socket.off("message_updated", handleMessageUpdated);
      socket.off("message_deleted", handleMessageDeleted);
      socket.off("message_reaction_updated", handleMessageReactionUpdated);
      socket.off("joined_chat", handleJoinedChat);
      socket.off("user_typing", handleUserTyping);
      socket.off("presence_update", handlePresenceUpdate);
      socket.off("online_users_list", handleOnlineUsersList);
      socket.off("messages_read", handleMessagesRead);
      socket.off("chat_updated", handleChatUpdated);
      socket.off("chat_member_removed", handleChatMemberRemoved);
    };
  }, [chatId, currentUser?.id, fetchChats, markChatAsRead, mergeChatIntoState, removeChatFromState]);

  const fetchMessagePage = useCallback(
    async (targetChatId: string, options?: { before?: string; limit?: number }) => {
      if (!token) {
        throw new Error("Missing auth token");
      }

      const params = new URLSearchParams();

      if (options?.before) {
        params.set("before", options.before);
      }

      if (options?.limit) {
        params.set("limit", String(options.limit));
      }

      const query = params.toString();
      const response = await fetch(
        `${API_BASE_URL}/messages/${targetChatId}${query ? `?${query}` : ""}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to load messages: ${response.status}`);
      }

      return (await response.json()) as MessagePageResponse;
    },
    [token],
  );

  const fetchMessageContext = useCallback(
    async (targetChatId: string, targetMessageId: string) => {
      if (!token) {
        throw new Error("Missing auth token");
      }

      const response = await fetch(
        `${API_BASE_URL}/messages/${targetChatId}/context/${targetMessageId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to load message context: ${response.status}`);
      }

      return (await response.json()) as MessageContextResponse;
    },
    [token],
  );

  const runUserSearch = useCallback(
    async (
      query: string,
      options?: { forGroupMembers?: boolean; excludeUserIds?: string[] },
    ) => {
      if (!token) return [];

      const response = await fetch(
        `${API_BASE_URL}/users?q=${encodeURIComponent(query)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to search users: ${response.status}`);
      }

      const data: SearchUser[] = await response.json();
      const excludedIds = new Set(options?.excludeUserIds ?? []);
      return data.filter((user) => !excludedIds.has(user.id));
    },
    [token],
  );

  useEffect(() => {
    void fetchChats();
  }, [fetchChats]);

  useEffect(() => {
    const loadMessages = async () => {
      if (!chatId.trim() || !token) return;

      try {
        setLoadingHistory(true);
        setHistoryError("");
        setJoined(false);
        setTypingUsers([]);
        setReplyTarget(null);
        setEditingMessageId(null);
        setEditingContent("");
        setMessageSearchQuery("");
        setMessageSearchResults([]);
        setMessageSearchError("");
        setFocusedMessageId(null);
        setComposerError("");
        setSelectedFiles([]);

        const data = await fetchMessagePage(chatId);
        shouldScrollToBottomRef.current = true;
        setMessages(data.items);
        setHasMoreMessages(!!data.nextCursor);
        setNextMessagesCursor(data.nextCursor);
        await markChatAsRead(chatId);
      } catch (error) {
        console.error("Failed to load message history", error);
        setHistoryError("Failed to load message history");
        setMessages([]);
        setHasMoreMessages(false);
        setNextMessagesCursor(null);
      } finally {
        setLoadingHistory(false);
      }
    };

    void loadMessages();
  }, [chatId, token, fetchMessagePage, markChatAsRead]);

  useEffect(() => {
    if (!selectedChat || selectedChat.type !== "GROUP") {
      setGroupDraftName("");
      setGroupMemberSearchQuery("");
      setGroupMemberSearchResults([]);
      setGroupActionError("");
      return;
    }

    setGroupDraftName(selectedChat.name ?? "");
    setGroupActionError("");
  }, [selectedChat]);

  useEffect(() => {
    if (!token) return;

    const query = userSearchQuery.trim();

    if (!query) {
      setUserSearchResults([]);
      setSearchedUsers(false);
      setSearchingUsers(false);
      setUserSearchError("");
      return;
    }

    const timeoutId = window.setTimeout(async () => {
      try {
        setSearchingUsers(true);
        setUserSearchError("");
        const data = await runUserSearch(query, {
          excludeUserIds: selectedGroupMembers.map((member) => member.id),
        });
        setUserSearchResults(data);
        setSearchedUsers(true);
      } catch (error) {
        console.error("Failed to search users", error);
        setUserSearchResults([]);
        setUserSearchError("Failed to search users");
        setSearchedUsers(true);
      } finally {
        setSearchingUsers(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [token, userSearchQuery, runUserSearch, selectedGroupMembers]);

  useEffect(() => {
    if (!token || !selectedChat || selectedChat.type !== "GROUP") return;

    const query = groupMemberSearchQuery.trim();

    if (!query) {
      setGroupMemberSearchResults([]);
      setSearchingGroupMembers(false);
      return;
    }

    const timeoutId = window.setTimeout(async () => {
      try {
        setSearchingGroupMembers(true);
        setGroupActionError("");
        const data = await runUserSearch(query, {
          excludeUserIds: selectedChat.members.map((member) => member.user.id),
        });
        setGroupMemberSearchResults(data);
      } catch (error) {
        console.error("Failed to search group members", error);
        setGroupActionError("Failed to search users for this group");
        setGroupMemberSearchResults([]);
      } finally {
        setSearchingGroupMembers(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [token, selectedChat, groupMemberSearchQuery, runUserSearch]);

  useEffect(() => {
    if (!token || !selectedChat || !messageSearchQuery.trim()) {
      setMessageSearchResults([]);
      setSearchingMessages(false);
      setMessageSearchError("");
      return;
    }

    const timeoutId = window.setTimeout(async () => {
      try {
        setSearchingMessages(true);
        setMessageSearchError("");

        const response = await fetch(
          `${API_BASE_URL}/messages/${selectedChat.id}/search?q=${encodeURIComponent(
            messageSearchQuery.trim(),
          )}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );

        if (!response.ok) {
          throw new Error(`Failed to search messages: ${response.status}`);
        }

        const data = (await response.json()) as { items: Message[] };
        setMessageSearchResults(data.items);
      } catch (error) {
        console.error("Failed to search messages", error);
        setMessageSearchResults([]);
        setMessageSearchError("Failed to search this conversation");
      } finally {
        setSearchingMessages(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [token, selectedChat, messageSearchQuery]);

  useLayoutEffect(() => {
    const container = messagesContainerRef.current;

    if (!container) return;

    if (shouldRestoreScrollRef.current) {
      container.scrollTop =
        container.scrollHeight -
        previousScrollHeightRef.current +
        previousScrollTopRef.current;
      shouldRestoreScrollRef.current = false;
    } else if (shouldScrollToBottomRef.current) {
      container.scrollTop = container.scrollHeight;
      shouldScrollToBottomRef.current = false;
    }

    if (pendingFocusMessageIdRef.current) {
      const element = container.querySelector<HTMLElement>(
        `[data-message-id="${pendingFocusMessageIdRef.current}"]`,
      );

      if (element) {
        element.scrollIntoView({ block: "center", behavior: "smooth" });
        setFocusedMessageId(pendingFocusMessageIdRef.current);
      }

      pendingFocusMessageIdRef.current = null;
    }
  }, [messages]);

  useEffect(() => {
    if (!focusedMessageId) return;

    const timeoutId = window.setTimeout(() => {
      setFocusedMessageId((current) =>
        current === focusedMessageId ? null : current,
      );
    }, 2600);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [focusedMessageId]);

  useEffect(() => {
    if (!socket.connected || !chatId.trim()) return;

    socket.emit("join_chat", { chatId });

    return () => {
      socket.emit("leave_chat", { chatId });
      setJoined(false);
    };
  }, [chatId, connected]);

  const handleLogin = async () => {
    try {
      setLoggingIn(true);
      setLoginError("");

      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, password }),
      });

      if (!response.ok) {
        throw new Error(`Login failed: ${response.status}`);
      }

      const data: LoginResponse = await response.json();

      setToken(data.accessToken);
      setCurrentUser(data.user);
      localStorage.setItem(STORAGE_TOKEN_KEY, data.accessToken);
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(data.user));
    } catch {
      setLoginError("Login failed. Check email/password.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_USER_KEY);

    setToken("");
    setCurrentUser(null);
    setChats([]);
    setChatId("");
    setMessages([]);
    setHasMoreMessages(false);
    setNextMessagesCursor(null);
    setTypingUsers([]);
    setOnlineUserIds([]);
    setJoined(false);
    setConnected(false);
    setUserSearchQuery("");
    setUserSearchResults([]);
    setSelectedGroupMembers([]);
    setGroupName("");
    setGroupDraftName("");
    setGroupMemberSearchQuery("");
    setGroupMemberSearchResults([]);
    setReplyTarget(null);
    setEditingMessageId(null);
    setEditingContent("");
    setMessageSearchQuery("");
    setMessageSearchResults([]);
    setSelectedFiles([]);
    setIsSidebarOpen(false);

    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
    }

    disconnectSocket();
  };

  const handleSearchUsers = async () => {
    try {
      setSearchingUsers(true);
      setUserSearchError("");
      const data = await runUserSearch(userSearchQuery.trim(), {
        excludeUserIds: selectedGroupMembers.map((member) => member.id),
      });
      setUserSearchResults(data);
      setSearchedUsers(true);
    } catch (error) {
      console.error("Failed to search users", error);
      setUserSearchResults([]);
      setUserSearchError("Failed to search users");
      setSearchedUsers(true);
    } finally {
      setSearchingUsers(false);
    }
  };

  const toggleGroupCandidate = (user: SearchUser) => {
    setSelectedGroupMembers((previous) => {
      const exists = previous.some((candidate) => candidate.id === user.id);
      if (exists) {
        return previous.filter((candidate) => candidate.id !== user.id);
      }
      return [...previous, user];
    });
  };

  const handleCreateDirectChat = async (memberId: string) => {
    if (!memberId.trim() || !token) return;

    try {
      setCreatingChat(true);
      setCreateChatError("");

      const response = await fetch(`${API_BASE_URL}/chats`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "DIRECT",
          memberIds: [memberId],
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to create chat: ${response.status}`);
      }

      const newChat: Chat = await response.json();
      mergeChatIntoState(newChat);
      setChatId(newChat.id);
      closeSidebar();
      setUserSearchResults([]);
      setUserSearchQuery("");
      setSearchedUsers(false);
    } catch {
      setCreateChatError("Failed to create chat");
    } finally {
      setCreatingChat(false);
    }
  };

  const handleCreateGroup = async () => {
    if (!token || !groupName.trim() || selectedGroupMembers.length === 0) return;

    try {
      setCreatingChat(true);
      setCreateChatError("");

      const response = await fetch(`${API_BASE_URL}/chats`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "GROUP",
          name: groupName.trim(),
          memberIds: selectedGroupMembers.map((member) => member.id),
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to create group: ${response.status}`);
      }

      const newChat: Chat = await response.json();
      mergeChatIntoState(newChat);
      setChatId(newChat.id);
      setGroupName("");
      setSelectedGroupMembers([]);
      setUserSearchQuery("");
      setUserSearchResults([]);
      setSearchedUsers(false);
      closeSidebar();
    } catch (error) {
      console.error("Failed to create group", error);
      setCreateChatError("Failed to create group");
    } finally {
      setCreatingChat(false);
    }
  };

  const handleRenameGroup = async () => {
    if (!token || !selectedChat || selectedChat.type !== "GROUP") return;
    if (!groupDraftName.trim()) return;

    try {
      setSavingGroupName(true);
      setGroupActionError("");

      const response = await fetch(`${API_BASE_URL}/chats/${selectedChat.id}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: groupDraftName.trim(),
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to rename group: ${response.status}`);
      }

      const updatedChat: Chat = await response.json();
      mergeChatIntoState(updatedChat);
    } catch (error) {
      console.error("Failed to rename group", error);
      setGroupActionError("Failed to rename group");
    } finally {
      setSavingGroupName(false);
    }
  };

  const handleAddMemberToGroup = async (memberId: string) => {
    if (!token || !selectedChat || selectedChat.type !== "GROUP") return;

    try {
      setSavingGroupMembers(true);
      setGroupActionError("");

      const response = await fetch(
        `${API_BASE_URL}/chats/${selectedChat.id}/members`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            memberIds: [memberId],
          }),
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to add group member: ${response.status}`);
      }

      const updatedChat: Chat = await response.json();
      mergeChatIntoState(updatedChat);
      setGroupMemberSearchQuery("");
      setGroupMemberSearchResults([]);
    } catch (error) {
      console.error("Failed to add member", error);
      setGroupActionError("Failed to add member");
    } finally {
      setSavingGroupMembers(false);
    }
  };

  const handleRemoveMemberFromGroup = async (memberUserId: string) => {
    if (!token || !selectedChat || selectedChat.type !== "GROUP") return;

    try {
      setSavingGroupMembers(true);
      setGroupActionError("");

      const response = await fetch(
        `${API_BASE_URL}/chats/${selectedChat.id}/members/${memberUserId}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to remove group member: ${response.status}`);
      }

      const updatedChat: Chat = await response.json();
      mergeChatIntoState(updatedChat);
      if (memberUserId === currentUser?.id) {
        removeChatFromState(selectedChat.id);
      }
    } catch (error) {
      console.error("Failed to remove member", error);
      setGroupActionError("Failed to remove member");
    } finally {
      setSavingGroupMembers(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!token || !selectedChat || selectedChat.type !== "GROUP") return;

    try {
      setLeavingGroup(true);
      setGroupActionError("");

      const response = await fetch(
        `${API_BASE_URL}/chats/${selectedChat.id}/leave`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to leave group: ${response.status}`);
      }

      removeChatFromState(selectedChat.id);
      await fetchChats();
    } catch (error) {
      console.error("Failed to leave group", error);
      setGroupActionError("Failed to leave group");
    } finally {
      setLeavingGroup(false);
    }
  };

  const handleTyping = (value: string) => {
    setContent(value);

    if (!socket.connected || !chatId.trim()) return;

    socket.emit("typing_start", { chatId });

    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
    }

    typingTimeoutRef.current = window.setTimeout(() => {
      socket.emit("typing_stop", { chatId });
    }, 1200);
  };

  const loadOlderMessages = async () => {
    if (
      !chatId.trim() ||
      !nextMessagesCursor ||
      !token ||
      loadingOlderMessagesRef.current
    ) {
      return;
    }

    try {
      const container = messagesContainerRef.current;

      if (container) {
        previousScrollHeightRef.current = container.scrollHeight;
        previousScrollTopRef.current = container.scrollTop;
        shouldRestoreScrollRef.current = true;
      }

      loadingOlderMessagesRef.current = true;
      setLoadingOlderMessages(true);
      setHistoryError("");

      const data = await fetchMessagePage(chatId, {
        before: nextMessagesCursor,
      });

      setMessages((previous) => {
        const existingIds = new Set(
          previous.map((message) => message.id ?? message.clientMessageId),
        );
        const olderMessages = data.items.filter(
          (message) => !existingIds.has(message.id ?? message.clientMessageId),
        );

        return [...olderMessages, ...previous];
      });
      setHasMoreMessages(!!data.nextCursor);
      setNextMessagesCursor(data.nextCursor);
    } catch (error) {
      console.error("Failed to load older messages", error);
      setHistoryError("Failed to load older messages");
      shouldRestoreScrollRef.current = false;
    } finally {
      loadingOlderMessagesRef.current = false;
      setLoadingOlderMessages(false);
    }
  };

  const createClientMessageId = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const uploadAttachment = async (file: File) => {
    if (!token) {
      throw new Error("Missing auth token");
    }

    const formData = new FormData();
    formData.append("file", file);

    const response = await fetch(`${API_BASE_URL}/messages/uploads`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Failed to upload attachment: ${response.status}`);
    }

    return (await response.json()) as UploadAttachmentResponse;
  };

  const sendMessage = async () => {
    if (!chatId.trim()) return;
    if (!socket.connected) return;
    if (!currentUser) return;

    const trimmedContent = content.trim();

    if (!trimmedContent && selectedFiles.length === 0) {
      return;
    }

    try {
      setSendingMessage(true);
      setComposerError("");

      let uploadedAttachments: UploadAttachmentResponse[] = [];

      if (selectedFiles.length > 0) {
        setUploadingAttachments(true);
        uploadedAttachments = await Promise.all(
          selectedFiles.map((file) => uploadAttachment(file)),
        );
      }

      const clientMessageId = createClientMessageId();

      const optimisticMessage: Message = {
        clientMessageId,
        chatId,
        senderId: currentUser.id,
        content: trimmedContent,
        createdAt: new Date().toISOString(),
        status: "PENDING",
        attachments: uploadedAttachments,
        replyTo: replyTarget
          ? {
              id: replyTarget.id ?? replyTarget.clientMessageId ?? "",
              chatId: replyTarget.chatId,
              senderId: replyTarget.senderId,
              content: replyTarget.content,
              createdAt: replyTarget.createdAt,
              editedAt: replyTarget.editedAt,
              deletedAt: replyTarget.deletedAt,
              attachments: replyTarget.attachments,
              sender: replyTarget.sender,
            }
          : null,
        sender: {
          id: currentUser.id,
          name: currentUser.name,
          email: currentUser.email,
        },
      };

      shouldScrollToBottomRef.current = true;
      setMessages((previous) => [...previous, optimisticMessage]);

      socket.emit("send_message", {
        chatId,
        content: trimmedContent || undefined,
        clientMessageId,
        replyToId: replyTarget?.id,
        attachments: uploadedAttachments,
      });

      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
      }

      socket.emit("typing_stop", { chatId });
      setContent("");
      setReplyTarget(null);
      setSelectedFiles([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      window.setTimeout(() => {
        setMessages((previous) =>
          previous.map((message) =>
            message.clientMessageId === clientMessageId &&
            message.status === "PENDING"
              ? { ...message, status: "FAILED" }
              : message,
          ),
        );
      }, 8000);
    } catch (error) {
      console.error("Failed to send message", error);
      setComposerError("Failed to send message");
    } finally {
      setUploadingAttachments(false);
      setSendingMessage(false);
    }
  };

  const retryMessage = async (message: Message) => {
    if (!socket.connected) return;
    if (!message.chatId.trim()) return;
    if (!message.clientMessageId) return;

    shouldScrollToBottomRef.current = true;
    setMessages((previous) =>
      previous.map((candidate) =>
        candidate.clientMessageId === message.clientMessageId
          ? {
              ...candidate,
              status: "PENDING",
            }
          : candidate,
      ),
    );

    socket.emit("send_message", {
      chatId: message.chatId,
      content: message.content || undefined,
      clientMessageId: message.clientMessageId,
      replyToId: message.replyTo?.id,
      attachments: message.attachments ?? [],
    });

    window.setTimeout(() => {
      setMessages((previous) =>
        previous.map((candidate) =>
          candidate.clientMessageId === message.clientMessageId &&
          candidate.status === "PENDING"
            ? { ...candidate, status: "FAILED" }
            : candidate,
        ),
      );
    }, 8000);
  };

  const startEditingMessage = (message: Message) => {
    if (!message.id || message.deletedAt) return;
    setEditingMessageId(message.id);
    setEditingContent(message.content);
    setReplyTarget(null);
  };

  const cancelEditingMessage = () => {
    setEditingMessageId(null);
    setEditingContent("");
  };

  const saveEditedMessage = async (messageId: string) => {
    if (!token) return;

    try {
      setSavingEdit(true);
      const response = await fetch(`${API_BASE_URL}/messages/${messageId}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          content: editingContent,
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to edit message: ${response.status}`);
      }

      cancelEditingMessage();
    } catch (error) {
      console.error("Failed to edit message", error);
      setComposerError("Failed to edit message");
    } finally {
      setSavingEdit(false);
    }
  };

  const deleteMessage = async (messageId: string) => {
    if (!token) return;

    try {
      setDeletingMessageId(messageId);
      const response = await fetch(`${API_BASE_URL}/messages/${messageId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to delete message: ${response.status}`);
      }
    } catch (error) {
      console.error("Failed to delete message", error);
      setComposerError("Failed to delete message");
    } finally {
      setDeletingMessageId(null);
    }
  };

  const toggleMessageReaction = async (messageId: string, emoji: string) => {
    if (!token) return;

    const requestKey = `${messageId}:${emoji}`;

    try {
      setUpdatingReactionKey(requestKey);
      const response = await fetch(
        `${API_BASE_URL}/messages/${messageId}/reactions`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ emoji }),
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to toggle reaction: ${response.status}`);
      }
    } catch (error) {
      console.error("Failed to toggle reaction", error);
      setComposerError("Failed to update reaction");
    } finally {
      setUpdatingReactionKey((current) =>
        current === requestKey ? null : current,
      );
    }
  };

  const focusMessage = async (targetMessageId?: string | null) => {
    if (!targetMessageId || !selectedChat) return;

    const alreadyLoaded = messages.some((message) => message.id === targetMessageId);

    if (alreadyLoaded) {
      pendingFocusMessageIdRef.current = targetMessageId;
      setMessages((previous) => [...previous]);
      return;
    }

    try {
      setLoadingHistory(true);
      const context = await fetchMessageContext(selectedChat.id, targetMessageId);
      pendingFocusMessageIdRef.current = context.focusMessageId;
      setMessages(context.items);
      setHasMoreMessages(context.hasOlderMessages);
      setNextMessagesCursor(
        context.hasOlderMessages ? context.items[0]?.id ?? null : null,
      );
    } catch (error) {
      console.error("Failed to load message context", error);
      setMessageSearchError("Failed to open the selected result");
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleFilesSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextFiles = Array.from(event.target.files ?? []);
    setSelectedFiles((previous) => [...previous, ...nextFiles]);
  };

  const removePendingFile = (fileName: string) => {
    setSelectedFiles((previous) =>
      previous.filter((file) => `${file.name}-${file.size}` !== fileName),
    );
  };

  const handleMessagesScroll = (event: React.UIEvent<HTMLDivElement>) => {
    if (
      event.currentTarget.scrollTop <= 40 &&
      hasMoreMessages &&
      !loadingOlderMessagesRef.current
    ) {
      void loadOlderMessages();
    }
  };

  return (
    <div
      className={`app-shell ${isAuthenticated ? "app-shell--workspace" : "app-shell--auth"}`}
    >
      <div className="app-shell__glow app-shell__glow--one" />
      <div className="app-shell__glow app-shell__glow--two" />
      <div className="app-shell__glow app-shell__glow--three" />

      {!isAuthenticated ? (
        <div className="auth-layout">
          <section className="auth-hero">
            <div className="auth-hero__badge">Realtime distributed messaging</div>
            <h1 className="auth-hero__title">
              Real-time chat with durable delivery, room presence, and asynchronous persistence.
            </h1>
            <p className="auth-hero__copy">
              Explore a messaging workspace powered by Socket.IO delivery, Kafka ingestion, PostgreSQL history, and Redis fanout.
            </p>
            <div className="auth-hero__stats">
              <div className="auth-stat">
                <span className="auth-stat__value">Socket.IO</span>
                <span className="auth-stat__label">Live room-based delivery</span>
              </div>
              <div className="auth-stat">
                <span className="auth-stat__value">Kafka</span>
                <span className="auth-stat__label">Asynchronous ingestion</span>
              </div>
              <div className="auth-stat">
                <span className="auth-stat__value">Redis</span>
                <span className="auth-stat__label">Presence and fanout</span>
              </div>
            </div>
            <div className="auth-hero__visual">
              <div className="auth-flow-card">
                <div className="auth-flow-card__header">
                  <strong>Delivery path</strong>
                  <span>Optimistic send to persisted room update</span>
                </div>
                <div className="auth-flow">
                  <div className="auth-flow__node">
                    <span className="auth-flow__dot" />
                    <strong>Client</strong>
                    <span>Socket event</span>
                  </div>
                  <div className="auth-flow__line" />
                  <div className="auth-flow__node">
                    <span className="auth-flow__dot auth-flow__dot--bright" />
                    <strong>Gateway</strong>
                    <span>JWT room auth</span>
                  </div>
                  <div className="auth-flow__line" />
                  <div className="auth-flow__node">
                    <span className="auth-flow__dot auth-flow__dot--amber" />
                    <strong>Kafka</strong>
                    <span>Queued write</span>
                  </div>
                  <div className="auth-flow__line" />
                  <div className="auth-flow__node">
                    <span className="auth-flow__dot auth-flow__dot--soft" />
                    <strong>Redis</strong>
                    <span>Fanout + presence</span>
                  </div>
                </div>
                <div className="auth-flow-card__footer">
                  <span className="auth-flow-badge">Delivery receipts</span>
                  <span className="auth-flow-badge">Typing state</span>
                  <span className="auth-flow-badge">Searchable history</span>
                </div>
              </div>

              <div className="auth-preview-card">
                <div className="auth-preview-card__header">
                  <div>
                    <span className="auth-preview-card__eyebrow">Workspace preview</span>
                    <strong>Message lifecycle</strong>
                  </div>
                  <span className="auth-preview-card__status">Live</span>
                </div>
                <div className="auth-preview-thread">
                  <div className="auth-preview-thread__item">
                    <span className="auth-preview-thread__author">Client</span>
                    <p>Uploading design notes and sending to product-room…</p>
                    <span className="auth-preview-thread__meta">Queued • optimistic</span>
                  </div>
                  <div className="auth-preview-thread__item auth-preview-thread__item--accent">
                    <span className="auth-preview-thread__author">Pipeline</span>
                    <p>Kafka accepted the write. Redis fanout delivered the persisted message.</p>
                    <span className="auth-preview-thread__meta">Persisted • room update</span>
                  </div>
                  <div className="auth-preview-thread__item">
                    <span className="auth-preview-thread__author">Workspace</span>
                    <p>Conversation history, reactions, replies, and read state stay in sync.</p>
                    <span className="auth-preview-thread__meta">Search ready • receipts active</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="auth-card">
            <div className="auth-card__header">
              <span className="auth-card__eyebrow">Demo Access</span>
              <h2>Sign in</h2>
              <p>Use a seeded demo account or a registered user to enter the messaging workspace.</p>
            </div>

            <div className="auth-card__field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                className="input"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="user1@example.com"
              />
            </div>

            <div className="auth-card__field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="password123"
              />
            </div>

            <button
              className="button button--primary button--full"
              onClick={handleLogin}
              disabled={loggingIn}
            >
              {loggingIn ? "Signing in..." : "Sign In"}
            </button>

            {loginError && <p className="feedback feedback--error">{loginError}</p>}
            <p className="auth-card__note">
              Demo workspace includes direct chats, groups, replies, attachments,
              reactions, read receipts, and in-chat search.
            </p>
          </section>
        </div>
      ) : (
        <div className="workspace">
          <button
            className={`sidebar-backdrop ${isSidebarOpen ? "sidebar-backdrop--visible" : ""}`}
            onClick={closeSidebar}
            type="button"
            aria-label="Close sidebar"
          />

          <header className="topbar">
            <div className="topbar__brand">
              <button
                className="button button--ghost mobile-toggle"
                onClick={() => setIsSidebarOpen((current) => !current)}
                type="button"
              >
                {isSidebarOpen ? "Close" : "Chats"}
              </button>
              <div className="brand-mark">RT</div>
              <div>
                <p className="topbar__eyebrow">Realtime messaging workspace</p>
                <h1>Distributed Chat Workspace</h1>
              </div>
            </div>

            <div className="topbar__meta">
              <span className={`status-pill ${connected ? "status-pill--online" : ""}`}>
                {connected ? "Socket live" : "Socket offline"}
              </span>
              <span className={`status-pill ${joined ? "status-pill--room" : ""}`}>
                {joined ? "Room active" : "Room idle"}
              </span>
              <div className="user-chip">
                <div className="user-chip__avatar">
                  {getInitials(currentUser?.name ?? "User")}
                </div>
                <div>
                  <strong>{currentUser?.name}</strong>
                  <p>{currentUser?.email}</p>
                </div>
              </div>
              <button className="button button--ghost" onClick={handleLogout}>
                Logout
              </button>
            </div>
          </header>

          <div className="workspace__grid">
            <aside
              className={`sidebar panel ${isSidebarOpen ? "sidebar--open" : ""}`}
            >
              <div className="sidebar__section">
                <div className="section-heading">
                  <div>
                    <span className="section-heading__eyebrow">People</span>
                    <h2>Find users</h2>
                  </div>
                  <span className="section-heading__meta">
                    {searchingUsers ? "Searching" : "Ready"}
                  </span>
                </div>

                <div className="search-row">
                  <input
                    className="input"
                    value={userSearchQuery}
                    onChange={(event) => {
                      setUserSearchQuery(event.target.value);
                      setUserSearchError("");
                      setCreateChatError("");
                    }}
                    placeholder="Search by name or email"
                  />
                  <button
                    className="button button--primary"
                    onClick={() => void handleSearchUsers()}
                    disabled={searchingUsers || !userSearchQuery.trim()}
                  >
                    {searchingUsers ? "Searching..." : "Search"}
                  </button>
                </div>

                {userSearchError && (
                  <p className="feedback feedback--error">{userSearchError}</p>
                )}
                {createChatError && (
                  <p className="feedback feedback--error">{createChatError}</p>
                )}
                {searchedUsers &&
                  userSearchResults.length === 0 &&
                  !userSearchError && (
                    <p className="feedback">No matching users found.</p>
                  )}

                {selectedGroupMembers.length > 0 && (
                  <div className="group-builder">
                    <div className="group-builder__header">
                      <span className="section-heading__eyebrow">New group</span>
                      <strong>{selectedGroupMembers.length} selected</strong>
                    </div>
                    <input
                      className="input"
                      value={groupName}
                      onChange={(event) => setGroupName(event.target.value)}
                      placeholder="Group name"
                    />
                    <div className="selection-chips">
                      {selectedGroupMembers.map((member) => (
                        <button
                          key={member.id}
                          className="selection-chip"
                          onClick={() => toggleGroupCandidate(member)}
                          type="button"
                        >
                          {member.name} <span>×</span>
                        </button>
                      ))}
                    </div>
                    <button
                      className="button button--secondary button--full"
                      onClick={() => void handleCreateGroup()}
                      disabled={creatingChat || !groupName.trim()}
                    >
                      {creatingChat ? "Creating..." : "Create group"}
                    </button>
                  </div>
                )}

                {userSearchResults.length > 0 && (
                  <div className="search-results">
                    {userSearchResults.map((user) => {
                      const addedToGroup = selectedGroupMembers.some(
                        (candidate) => candidate.id === user.id,
                      );

                      return (
                        <div className="search-card" key={user.id}>
                          <div className="search-card__identity">
                            <div className="search-card__avatar">
                              {getInitials(user.name)}
                            </div>
                            <div>
                              <strong>{user.name}</strong>
                              <p>{user.email}</p>
                            </div>
                          </div>
                          <div className="search-card__actions">
                            <button
                              className="button button--secondary"
                              onClick={() => handleCreateDirectChat(user.id)}
                              disabled={creatingChat}
                            >
                              {creatingChat ? "Creating..." : "Start chat"}
                            </button>
                            <button
                              className={`button ${addedToGroup ? "button--ghost" : "button--secondary"}`}
                              onClick={() => toggleGroupCandidate(user)}
                              type="button"
                            >
                              {addedToGroup ? "Selected" : "Add to group"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="sidebar__section">
                <div className="section-heading">
                  <div>
                    <span className="section-heading__eyebrow">Inbox</span>
                    <h2>Chats</h2>
                  </div>
                  <span className="section-heading__meta">
                    {loadingChats ? "Loading" : chats.length}
                  </span>
                </div>

                {chatsError && <p className="feedback feedback--error">{chatsError}</p>}
                {chats.length === 0 && !loadingChats && (
                  <p className="feedback">No chats yet.</p>
                )}

                <div className="chat-list">
                  {chats.map((chat) => {
                    const title = getChatDisplayName(chat);
                    const unreadCount = chat._count?.messages ?? 0;

                    return (
                      <button
                        key={chat.id}
                        className={`chat-card ${chat.id === chatId ? "chat-card--active" : ""}`}
                        onClick={() => handleSelectChat(chat.id)}
                        type="button"
                      >
                        <div className="chat-card__top">
                          <div className="chat-card__avatar">
                            {getInitials(title)}
                          </div>
                          <div className="chat-card__summary">
                            <div className="chat-card__title-row">
                              <strong>{title}</strong>
                              <span className="chat-card__type">{chat.type}</span>
                            </div>
                            <p>{getMessagePreview(chat.messages?.[0])}</p>
                          </div>
                        </div>
                        <div className="chat-card__footer">
                          <span className="chat-card__id">
                            {new Date(chat.updatedAt).toLocaleDateString([], {
                              month: "short",
                              day: "numeric",
                            })}
                          </span>
                          {unreadCount > 0 && (
                            <span className="chat-card__badge">{unreadCount}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>

            <main className="chat-panel panel">
              <div className="chat-panel__header">
                <div>
                  <span className="section-heading__eyebrow">Conversation</span>
                  <h2>{selectedChatTitle}</h2>
                  {selectedChat && (
                    <div className="chat-panel__facts">
                      <span className="chat-panel__fact">
                        {selectedChat.type === "GROUP"
                          ? `${selectedChat.members.length} members`
                          : "Direct chat"}
                      </span>
                      <span className="chat-panel__fact">
                        {loadingHistory ? "Syncing history" : "Live history ready"}
                      </span>
                    </div>
                  )}
                  <p className="chat-panel__subtext">
                    {selectedChat
                      ? selectedChat.type === "GROUP"
                        ? "Shared conversation with live delivery, replies, search, and receipts."
                        : "One-to-one conversation with realtime delivery, search, and read state."
                      : "Choose a chat from the sidebar to start messaging."}
                  </p>
                </div>

                {selectedChat && (
                  <div className="chat-search">
                    <span className="chat-search__label">Search messages</span>
                    <div className="chat-search__bar">
                      <input
                        className="input"
                        value={messageSearchQuery}
                        onChange={(event) => setMessageSearchQuery(event.target.value)}
                        placeholder="Search this conversation"
                      />
                      <span className="chat-search__meta">
                        {searchingMessages
                          ? "Searching..."
                          : messageSearchQuery.trim()
                            ? `${messageSearchResults.length} results`
                            : "Ready"}
                      </span>
                    </div>
                    <span className="status-pill status-pill--muted">
                      {loadingHistory ? "History syncing" : "History ready"}
                    </span>
                  </div>
                )}
              </div>

              {selectedChat ? (
                <>
                    {messageSearchQuery.trim() && (
                    <div className="search-panel">
                      <div className="search-panel__header">
                        <strong>Search results</strong>
                        <span>
                          {searchingMessages
                            ? "Searching..."
                            : `${messageSearchResults.length} matched`}
                        </span>
                      </div>
                      {messageSearchError && (
                        <p className="feedback feedback--error">{messageSearchError}</p>
                      )}
                      {!messageSearchError && messageSearchResults.length === 0 && !searchingMessages && (
                        <p className="feedback">No matching messages found.</p>
                      )}
                      {messageSearchResults.map((message) => (
                        <button
                          key={message.id ?? message.clientMessageId}
                          className="search-result"
                          onClick={() => void focusMessage(message.id)}
                          type="button"
                        >
                          <div className="search-result__top">
                            <strong>{message.sender?.name ?? "Unknown"}</strong>
                            <span>{formatMessageTime(message.createdAt)}</span>
                          </div>
                          <p>{getMessagePreview(message)}</p>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="members-strip">
                    {selectedChat.members.map((member) => {
                      const isOnline = onlineUserIds.includes(member.user.id);

                      return (
                        <div className="member-pill" key={member.id}>
                          <div className="member-pill__avatar">
                            {getInitials(member.user.name)}
                          </div>
                          <div className="member-pill__meta">
                            <strong>{member.user.name}</strong>
                            <span>{member.user.email}</span>
                          </div>
                          <span
                            className={`member-pill__presence ${isOnline ? "member-pill__presence--online" : ""}`}
                          >
                            {isOnline ? "Online" : "Offline"}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {selectedChat.type === "GROUP" && (
                    <section className="group-panel">
                      <div className="group-panel__header">
                        <div>
                          <span className="section-heading__eyebrow">Group</span>
                          <h3>Manage members</h3>
                        </div>
                        <button
                          className="button button--ghost"
                          onClick={() => void handleLeaveGroup()}
                          disabled={leavingGroup}
                        >
                          {leavingGroup ? "Leaving..." : "Leave group"}
                        </button>
                      </div>

                      {groupActionError && (
                        <p className="feedback feedback--error">{groupActionError}</p>
                      )}

                      <div className="group-panel__controls">
                        <input
                          className="input"
                          value={groupDraftName}
                          onChange={(event) => setGroupDraftName(event.target.value)}
                          placeholder="Group name"
                          disabled={!isGroupOwner}
                        />
                        <button
                          className="button button--secondary"
                          onClick={() => void handleRenameGroup()}
                          disabled={!isGroupOwner || savingGroupName || !groupDraftName.trim()}
                        >
                          {savingGroupName ? "Saving..." : "Rename"}
                        </button>
                      </div>

                      {isGroupOwner && (
                        <div className="group-panel__controls">
                          <input
                            className="input"
                            value={groupMemberSearchQuery}
                            onChange={(event) =>
                              setGroupMemberSearchQuery(event.target.value)
                            }
                            placeholder="Add members by name or email"
                          />
                          <span className="group-panel__hint">
                            {searchingGroupMembers
                              ? "Searching..."
                              : "Owner-only controls"}
                          </span>
                        </div>
                      )}

                      {groupMemberSearchResults.length > 0 && (
                        <div className="group-search-results">
                          {groupMemberSearchResults.map((user) => (
                            <div className="group-search-card" key={user.id}>
                              <div>
                                <strong>{user.name}</strong>
                                <p>{user.email}</p>
                              </div>
                              <button
                                className="button button--secondary"
                                onClick={() => void handleAddMemberToGroup(user.id)}
                                disabled={savingGroupMembers}
                              >
                                Add
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="group-member-list">
                        {selectedChat.members.map((member) => (
                          <div className="group-member-row" key={member.id}>
                            <div>
                              <strong>{member.user.name}</strong>
                              <p>
                                {member.user.email}
                                {member.user.id === selectedChat.createdBy
                                  ? " • Owner"
                                  : ""}
                              </p>
                            </div>
                            {isGroupOwner &&
                              member.user.id !== currentUser?.id &&
                              (
                                <button
                                  className="button button--ghost"
                                  onClick={() =>
                                    void handleRemoveMemberFromGroup(member.user.id)
                                  }
                                  disabled={savingGroupMembers}
                                >
                                  Remove
                                </button>
                              )}
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {typingUsers.length > 0 && (
                    <div className="typing-banner">
                      {typingUsers.map((user) => user.email).join(", ")} typing...
                    </div>
                  )}

                  <div
                    ref={messagesContainerRef}
                    onScroll={handleMessagesScroll}
                    className="messages-feed"
                  >
                    {loadingOlderMessages && (
                      <p className="messages-feed__notice">Loading older messages...</p>
                    )}
                    {hasMoreMessages && !loadingOlderMessages && messages.length > 0 && (
                      <p className="messages-feed__notice">
                        Scroll upward to load earlier messages.
                      </p>
                    )}
                    {messages.length === 0 && (
                      <div className="messages-empty">
                        <h3>No messages yet</h3>
                        <p>Start the conversation and the live feed will appear here.</p>
                      </div>
                    )}

                    {messages.map((message, index) => {
                      const isMine = message.senderId === currentUser?.id;
                      const reactionSummary = summarizeMessageReactions(
                        message,
                        currentUser?.id,
                      );
                      const previousMessage = messages[index - 1];
                      const showDateDivider =
                        !previousMessage ||
                        !isSameDay(previousMessage.createdAt, message.createdAt);
                      const isGroupedWithPrevious =
                        !!previousMessage &&
                        previousMessage.senderId === message.senderId &&
                        isSameDay(previousMessage.createdAt, message.createdAt) &&
                        isSameMinuteWindow(
                          previousMessage.createdAt,
                          message.createdAt,
                        );
                      const isEditing = editingMessageId === message.id;

                      return (
                        <div
                          key={
                            message.id ??
                            message.clientMessageId ??
                            `${message.createdAt}-${index}`
                          }
                          className="message-cluster"
                        >
                          {showDateDivider && (
                            <div className="message-date-divider">
                              <span>{formatDateDivider(message.createdAt)}</span>
                            </div>
                          )}

                          <div
                            data-message-id={message.id}
                            className={`message-row ${isMine ? "message-row--mine" : ""} ${isGroupedWithPrevious ? "message-row--grouped" : ""} ${focusedMessageId === message.id ? "message-row--focused" : ""}`}
                          >
                            {!isMine && (
                              <div
                                className={`message-row__avatar ${isGroupedWithPrevious ? "message-row__avatar--placeholder" : ""}`}
                              >
                                {!isGroupedWithPrevious
                                  ? getInitials(message.sender?.name ?? "Unknown")
                                  : null}
                              </div>
                            )}
                            <div
                              className={`message-bubble ${isMine ? "message-bubble--mine" : ""} ${message.status === "FAILED" ? "message-bubble--failed" : ""}`}
                            >
                              <div className="message-bubble__meta">
                                <strong>
                                  {isGroupedWithPrevious
                                    ? " "
                                    : message.sender?.name ?? "Unknown"}
                                </strong>
                                <span>{formatMessageTime(message.createdAt)}</span>
                              </div>

                              {message.replyTo && (
                                <button
                                  className="reply-preview"
                                  onClick={() => void focusMessage(message.replyTo?.id)}
                                  type="button"
                                >
                                  <strong>
                                    {message.replyTo.sender?.name ?? "Original message"}
                                  </strong>
                                  <span>{getReplyPreviewText(message.replyTo)}</span>
                                </button>
                              )}

                              {isEditing ? (
                                <div className="edit-block">
                                  <textarea
                                    className="input composer__textarea"
                                    value={editingContent}
                                    onChange={(event) =>
                                      setEditingContent(event.target.value)
                                    }
                                  />
                                  <div className="message-actions">
                                    <button
                                      className="button button--secondary button--compact"
                                      onClick={() => void saveEditedMessage(message.id!)}
                                      disabled={savingEdit}
                                    >
                                      {savingEdit ? "Saving..." : "Save"}
                                    </button>
                                    <button
                                      className="button button--ghost button--compact"
                                      onClick={cancelEditingMessage}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : message.deletedAt ? (
                                <p className="message-bubble__deleted">Message deleted</p>
                              ) : (
                                <>
                                  {message.content.trim() && (
                                    <p className="message-bubble__content">
                                      {message.content}
                                    </p>
                                  )}

                                  {(message.attachments?.length ?? 0) > 0 && (
                                    <div className="attachment-grid">
                                      {message.attachments?.map((attachment) => (
                                        <a
                                          key={
                                            attachment.id ??
                                            `${attachment.fileName}-${attachment.url}`
                                          }
                                          className="attachment-card"
                                          href={attachment.url}
                                          target="_blank"
                                          rel="noreferrer"
                                        >
                                          {isImageAttachment(attachment) ? (
                                            <img
                                              className="attachment-card__image"
                                              src={attachment.url}
                                              alt={attachment.originalName}
                                            />
                                          ) : (
                                            <div className="attachment-card__icon">
                                              File
                                            </div>
                                          )}
                                          <div className="attachment-card__meta">
                                            <strong>{attachment.originalName}</strong>
                                            <span>
                                              {(attachment.sizeBytes / 1024).toFixed(1)} KB
                                            </span>
                                          </div>
                                        </a>
                                      ))}
                                    </div>
                                  )}
                                </>
                              )}

                              <div className="message-bubble__footer">
                                {reactionSummary.length > 0 && (
                                  <div className="reaction-summary">
                                    {reactionSummary.map((reaction) => (
                                      <button
                                        key={`${message.id ?? message.clientMessageId}-${reaction.emoji}`}
                                        className={`reaction-chip ${reaction.reactedByCurrentUser ? "reaction-chip--active" : ""}`}
                                        onClick={() =>
                                          message.id
                                            ? void toggleMessageReaction(
                                                message.id,
                                                reaction.emoji,
                                              )
                                            : undefined
                                        }
                                        disabled={
                                          !message.id ||
                                          updatingReactionKey ===
                                            `${message.id}:${reaction.emoji}`
                                        }
                                        type="button"
                                      >
                                        <span>{reaction.emoji}</span>
                                        <strong>{reaction.count}</strong>
                                      </button>
                                    ))}
                                  </div>
                                )}
                                <span
                                  className={`message-status ${message.status === "FAILED" ? "message-status--failed" : message.status === "PENDING" ? "message-status--pending" : ""}`}
                                >
                                  {getSenderDeliveryLabel(
                                    message,
                                    currentUser?.id,
                                    selectedChat,
                                  )}
                                </span>
                                {message.editedAt && !message.deletedAt && (
                                  <span className="message-status">Edited</span>
                                )}
                              </div>

                              {!message.deletedAt && (
                                <div className="message-actions">
                                  {message.id && (
                                    <div className="reaction-picker">
                                      {AVAILABLE_REACTIONS.map((emoji) => (
                                        <button
                                          key={`${message.id}-${emoji}`}
                                          className="reaction-picker__button"
                                          onClick={() =>
                                            void toggleMessageReaction(
                                              message.id!,
                                              emoji,
                                            )
                                          }
                                          disabled={
                                            updatingReactionKey ===
                                            `${message.id}:${emoji}`
                                          }
                                          type="button"
                                        >
                                          {emoji}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                  <button
                                    className="button button--ghost button--compact"
                                    onClick={() => setReplyTarget(message)}
                                    type="button"
                                  >
                                    Reply
                                  </button>
                                  {isMine && message.id && (
                                    <button
                                      className="button button--ghost button--compact"
                                      onClick={() => startEditingMessage(message)}
                                      type="button"
                                    >
                                      Edit
                                    </button>
                                  )}
                                  {isMine && message.id && (
                                    <button
                                      className="button button--ghost button--compact"
                                      onClick={() => void deleteMessage(message.id!)}
                                      disabled={deletingMessageId === message.id}
                                      type="button"
                                    >
                                      {deletingMessageId === message.id
                                        ? "Deleting..."
                                        : "Delete"}
                                    </button>
                                  )}
                                  {message.status === "FAILED" && (
                                    <button
                                      className="button button--secondary button--compact"
                                      onClick={() => void retryMessage(message)}
                                    >
                                      Retry
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="composer">
                    <div className="composer__meta">
                      <span className="status-pill status-pill--muted">
                        {joined ? "Room ready" : "Joining room..."}
                      </span>
                      <button
                        className="button button--ghost button--compact"
                        onClick={() => fileInputRef.current?.click()}
                        type="button"
                      >
                        Add attachment
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        className="composer__file-input"
                        onChange={handleFilesSelected}
                      />
                    </div>

                    {replyTarget && (
                      <div className="composer-banner">
                        <div>
                          <strong>Replying to {replyTarget.sender?.name ?? "message"}</strong>
                          <p>{getReplyPreviewText(replyTarget)}</p>
                        </div>
                        <button
                          className="button button--ghost button--compact"
                          onClick={() => setReplyTarget(null)}
                          type="button"
                        >
                          Clear
                        </button>
                      </div>
                    )}

                    {selectedFiles.length > 0 && (
                      <div className="composer-banner composer-banner--files">
                        {selectedFiles.map((file) => (
                          <button
                            key={`${file.name}-${file.size}`}
                            className="selection-chip"
                            onClick={() =>
                              removePendingFile(`${file.name}-${file.size}`)
                            }
                            type="button"
                          >
                            {file.name} <span>×</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {composerError && (
                      <p className="feedback feedback--error">{composerError}</p>
                    )}
                    {historyError && (
                      <p className="feedback feedback--error">{historyError}</p>
                    )}

                    <div className="composer__controls">
                      <textarea
                        ref={composerTextareaRef}
                        className="input composer__input composer__textarea"
                        value={content}
                        onChange={(event) => handleTyping(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !event.shiftKey) {
                            event.preventDefault();
                            void sendMessage();
                          }
                        }}
                        placeholder="Write a message, reply, or send attachments..."
                      />
                      <button
                        className="button button--primary"
                        onClick={() => void sendMessage()}
                        disabled={sendingMessage || uploadingAttachments}
                        >
                          {uploadingAttachments
                            ? "Uploading..."
                          : sendingMessage
                            ? "Sending..."
                            : "Send"}
                      </button>
                    </div>

                    <div className="composer__footer">
                      <span>Enter sends</span>
                      <span>Shift + Enter adds a line</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="chat-empty">
                  <h3>No chat selected</h3>
                  <p>
                    Search for a user to start a direct conversation, build a
                    group, or choose an existing chat from the sidebar.
                  </p>
                </div>
              )}
            </main>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
