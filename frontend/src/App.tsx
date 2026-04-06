import { useEffect, useMemo, useRef, useState } from "react";
import {
  connectSocketWithToken,
  disconnectSocket,
  socket,
} from "./socket/socket";

type MessageStatus = "PENDING" | "SENT" | "FAILED";
type Message = {
  id?: string;
  chatId: string;
  senderId: string;
  content: string;
  createdAt: string;
  clientMessageId?: string;
  status?: MessageStatus;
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

type ChatMember = {
  id: string;
  userId: string;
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

const STORAGE_TOKEN_KEY = "rtms_token";
const STORAGE_USER_KEY = "rtms_user";

function App() {
  const [connected, setConnected] = useState(false);
  const [joined, setJoined] = useState(false);

  const [token, setToken] = useState<string>(() => {
    return localStorage.getItem(STORAGE_TOKEN_KEY) ?? "";
  });

  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(() => {
    const raw = localStorage.getItem(STORAGE_USER_KEY);
    return raw ? (JSON.parse(raw) as CurrentUser) : null;
  });

  const [email, setEmail] = useState("user1@example.com");
  const [password, setPassword] = useState("password123");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const [chatId, setChatId] = useState("");
  const [newDirectUserId, setNewDirectUserId] = useState("");
  const [creatingChat, setCreatingChat] = useState(false);
  const [createChatError, setCreateChatError] = useState("");

  const [chats, setChats] = useState<Chat[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [chatsError, setChatsError] = useState("");

  const [content, setContent] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const [typingUsers, setTypingUsers] = useState<TypingEvent[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const typingTimeoutRef = useRef<number | null>(null);

  const isAuthenticated = useMemo(
    () => !!token && !!currentUser,
    [token, currentUser],
  );

  const selectedChat = useMemo(
    () => chats.find((chat) => chat.id === chatId) ?? null,
    [chats, chatId],
  );

  const getChatDisplayName = (chat: Chat) => {
    if (chat.type === "GROUP") {
      return chat.name || "Unnamed Group";
    }

    const otherMember = chat.members.find(
      (member) => member.user.id !== currentUser?.id,
    );

    return otherMember?.user.name || "Direct Chat";
  };

  useEffect(() => {
    if (!token) {
      disconnectSocket();
      setConnected(false);
      setJoined(false);
      return;
    }

    const handleConnect = () => {
      console.log("Connected:", socket.id);
      setConnected(true);

      // initial sync from Redis
      socket.emit("get_online_users");
    };

    const handleDisconnect = () => {
      console.log("Disconnected");
      setConnected(false);
      setJoined(false);
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);

    if (!socket.connected) {
      connectSocketWithToken(token);
    }

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      disconnectSocket();
    };
  }, [token]);
  useEffect(() => {
    // const handleNewMessage = (message: Message) => {
    //   setMessages((prev) => {
    //     const exists = prev.some(
    //       (msg) =>
    //         msg.id === message.id ||
    //         (msg.createdAt === message.createdAt &&
    //           msg.senderId === message.senderId &&
    //           msg.content === message.content),
    //     );

    //     if (exists) return prev;
    //     return [...prev, message];
    //   });

    //   setChats((prev) =>
    //     prev.map((chat) =>
    //       chat.id === message.chatId
    //         ? {
    //             ...chat,
    //             messages: [message],
    //             updatedAt: message.createdAt,
    //           }
    //         : chat,
    //     ),
    //   );
    // };

    const handleNewMessage = (message: Message) => {
      setMessages((prev) => {
        const optimisticIndex = prev.findIndex(
          (msg) =>
            !!message.clientMessageId &&
            msg.clientMessageId === message.clientMessageId,
        );

        if (optimisticIndex !== -1) {
          const updated = [...prev];
          updated[optimisticIndex] = {
            ...message,
            status: "SENT",
          };
          return updated;
        }

        const exists = prev.some(
          (msg) =>
            (msg.id && message.id && msg.id === message.id) ||
            (!!msg.clientMessageId &&
              !!message.clientMessageId &&
              msg.clientMessageId === message.clientMessageId),
        );

        if (exists) return prev;

        return [...prev, { ...message, status: message.status ?? "SENT" }];
      });

      setChats((prev) =>
        prev.map((chat) =>
          chat.id === message.chatId
            ? {
                ...chat,
                messages: [message],
                updatedAt: message.createdAt,
              }
            : chat,
        ),
      );
    };
    const handleJoinedChat = () => {
      setJoined(true);
    };

    const handleUserTyping = (event: TypingEvent) => {
      if (event.chatId !== chatId) return;
      if (event.userId === currentUser?.id) return;

      setTypingUsers((prev) => {
        const others = prev.filter((user) => user.userId !== event.userId);
        if (!event.isTyping) return others;
        return [...others, event];
      });
    };

    const handlePresenceUpdate = (event: PresenceEvent) => {
      setOnlineUserIds((prev) => {
        const filtered = prev.filter((id) => id !== event.userId);
        if (!event.isOnline) return filtered;
        return [...filtered, event.userId];
      });
    };

    const handleOnlineUsersList = (users: string[]) => {
      setOnlineUserIds(users);
    };

    socket.on("new_message", handleNewMessage);
    socket.on("joined_chat", handleJoinedChat);
    socket.on("user_typing", handleUserTyping);
    socket.on("presence_update", handlePresenceUpdate);
    socket.on("online_users_list", handleOnlineUsersList);

    return () => {
      socket.off("new_message", handleNewMessage);
      socket.off("joined_chat", handleJoinedChat);
      socket.off("user_typing", handleUserTyping);
      socket.off("presence_update", handlePresenceUpdate);
      socket.off("online_users_list", handleOnlineUsersList);
    };
  }, [chatId, currentUser?.id]);
  useEffect(() => {
    const loadChats = async () => {
      if (!token) return;

      try {
        setLoadingChats(true);
        setChatsError("");

        const response = await fetch("http://localhost:3000/chats", {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error(`Failed to load chats: ${response.status}`);
        }

        const data: Chat[] = await response.json();
        setChats(data);

        if (!chatId && data.length > 0) {
          setChatId(data[0].id);
        }
      } catch (error) {
        console.error("Failed to load chats", error);
        setChatsError("Failed to load chats");
      } finally {
        setLoadingChats(false);
      }
    };

    void loadChats();
  }, [token]);

  useEffect(() => {
    const loadMessages = async () => {
      if (!chatId.trim() || !token) return;

      try {
        setLoadingHistory(true);
        setHistoryError("");
        setJoined(false);
        setTypingUsers([]);

        const response = await fetch(
          `http://localhost:3000/messages/${chatId}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        );

        if (!response.ok) {
          throw new Error(`Failed to load messages: ${response.status}`);
        }

        const data: Message[] = await response.json();
        setMessages(data);

        // if (socket.connected) {
        //   socket.emit("join_chat", { chatId });
        // }
      } catch (error) {
        console.error("Failed to load messages", error);
        setHistoryError("Failed to load message history");
        setMessages([]);
      } finally {
        setLoadingHistory(false);
      }
    };

    void loadMessages();
  }, [chatId, token]);

  useEffect(() => {
    if (!socket.connected || !chatId.trim()) return;

    socket.emit("join_chat", { chatId });
  }, [chatId, connected]);
  const handleLogin = async () => {
    try {
      setLoggingIn(true);
      setLoginError("");

      const response = await fetch("http://localhost:3000/auth/login", {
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
    } catch (error) {
      console.error("Login failed", error);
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
    setTypingUsers([]);
    setOnlineUserIds([]);
    setJoined(false);
    setConnected(false);
    disconnectSocket();
  };

  const handleCreateDirectChat = async () => {
    if (!newDirectUserId.trim() || !token) return;

    try {
      setCreatingChat(true);
      setCreateChatError("");

      const response = await fetch("http://localhost:3000/chats", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "DIRECT",
          memberIds: [newDirectUserId],
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to create chat: ${response.status}`);
      }

      const newChat: Chat = await response.json();

      setChats((prev) => [newChat, ...prev]);
      setChatId(newChat.id);
      setNewDirectUserId("");
    } catch (error) {
      console.error("Failed to create chat", error);
      setCreateChatError("Failed to create chat");
    } finally {
      setCreatingChat(false);
    }
  };

  const joinChat = () => {
    if (!socket.connected || !chatId.trim()) {
      return;
    }

    socket.emit("join_chat", { chatId });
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

  // const sendMessage = () => {
  //   if (!content.trim() || !chatId.trim()) return;
  //   if (!socket.connected) return;

  //   socket.emit("send_message", {
  //     chatId,
  //     content,
  //   });

  //   if (typingTimeoutRef.current) {
  //     window.clearTimeout(typingTimeoutRef.current);
  //   }

  //   socket.emit("typing_stop", { chatId });
  //   setContent("");
  // };
  const createClientMessageId = () =>
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const sendMessage = () => {
    if (!content.trim() || !chatId.trim()) return;
    if (!socket.connected) return;
    if (!currentUser) return;

    const trimmedContent = content.trim();
    const clientMessageId = createClientMessageId();

    const optimisticMessage: Message = {
      clientMessageId,
      chatId,
      senderId: currentUser.id,
      content: trimmedContent,
      createdAt: new Date().toISOString(),
      status: "PENDING",
      sender: {
        id: currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
      },
    };

    setMessages((prev) => [...prev, optimisticMessage]);

    socket.emit("send_message", {
      chatId,
      content: trimmedContent,
      clientMessageId,
    });

    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
    }

    socket.emit("typing_stop", { chatId });
    setContent("");

    window.setTimeout(() => {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.clientMessageId === clientMessageId && msg.status === "PENDING"
            ? { ...msg, status: "FAILED" }
            : msg,
        ),
      );
    }, 8000);
  };

  return (
    <div style={{ padding: "2rem", fontFamily: "Arial" }}>
      <h1>Real-Time Distributed Messaging System</h1>

      {!isAuthenticated ? (
        <div
          style={{
            marginBottom: "2rem",
            border: "1px solid #ccc",
            padding: "1rem",
          }}
        >
          <h2>Login</h2>

          <div style={{ marginBottom: "1rem" }}>
            <label>Email: </label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ width: "280px" }}
            />
          </div>

          <div style={{ marginBottom: "1rem" }}>
            <label>Password: </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ width: "280px" }}
            />
          </div>

          <button onClick={handleLogin} disabled={loggingIn}>
            {loggingIn ? "Logging in..." : "Login"}
          </button>

          {loginError && (
            <p style={{ color: "red", marginTop: "1rem" }}>{loginError}</p>
          )}
        </div>
      ) : (
        <>
          <div
            style={{
              marginBottom: "1rem",
              border: "1px solid #ccc",
              padding: "1rem",
            }}
          >
            <h2>Current User</h2>
            <p>
              <strong>Name:</strong> {currentUser?.name}
            </p>
            <p>
              <strong>Email:</strong> {currentUser?.email}
            </p>
            <p>
              <strong>User ID:</strong> {currentUser?.id}
            </p>
            <button onClick={handleLogout}>Logout</button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "320px 1fr",
              gap: "1rem",
              alignItems: "start",
            }}
          >
            <div style={{ border: "1px solid #ccc", padding: "1rem" }}>
              <h2>Chats</h2>

              <div style={{ marginBottom: "1rem" }}>
                <strong>Status:</strong>{" "}
                {loadingChats ? "Loading..." : chatsError || "Loaded"}
              </div>

              <div style={{ marginBottom: "1rem" }}>
                <input
                  value={newDirectUserId}
                  onChange={(e) => setNewDirectUserId(e.target.value)}
                  placeholder="Enter user ID for direct chat"
                  style={{ width: "100%", marginBottom: "0.5rem" }}
                />
                <button
                  onClick={handleCreateDirectChat}
                  disabled={creatingChat}
                >
                  {creatingChat ? "Creating..." : "Create Direct Chat"}
                </button>
                {createChatError && (
                  <p style={{ color: "red", marginTop: "0.5rem" }}>
                    {createChatError}
                  </p>
                )}
              </div>

              <div>
                {chats.length === 0 && <p>No chats yet.</p>}

                {chats.map((chat) => (
                  <div
                    key={chat.id}
                    onClick={() => setChatId(chat.id)}
                    style={{
                      border: "1px solid #ccc",
                      padding: "0.75rem",
                      marginBottom: "0.5rem",
                      cursor: "pointer",
                      backgroundColor: chat.id === chatId ? "#f0f0f0" : "white",
                    }}
                  >
                    <div>
                      <strong>{getChatDisplayName(chat)}</strong>
                    </div>
                    <div>
                      <strong>Type:</strong> {chat.type}
                    </div>
                    <div>
                      <strong>Chat ID:</strong> {chat.id}
                    </div>
                    {chat.messages?.[0] && (
                      <div style={{ marginTop: "0.5rem" }}>
                        <strong>Last message:</strong>{" "}
                        {chat.messages[0].content}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div style={{ border: "1px solid #ccc", padding: "1rem" }}>
              <p>Socket status: {connected ? "Connected" : "Disconnected"}</p>
              <p>Room status: {joined ? `Joined ${chatId}` : "Not joined"}</p>

              {selectedChat && (
                <div
                  style={{
                    marginBottom: "1rem",
                    padding: "0.75rem",
                    border: "1px solid #ddd",
                  }}
                >
                  <h3>Members</h3>
                  {selectedChat.members.map((member) => {
                    const isOnline = onlineUserIds.includes(member.user.id);

                    return (
                      <div key={member.id} style={{ marginBottom: "0.35rem" }}>
                        <strong>{member.user.name}</strong> ({member.user.email}
                        ) —{" "}
                        <span style={{ color: isOnline ? "green" : "gray" }}>
                          {isOnline ? "Online" : "Offline"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div style={{ marginBottom: "1rem" }}>
                <label>Selected Chat ID: </label>
                <input
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  style={{ marginRight: "1rem", width: "320px" }}
                />
              </div>

              <div style={{ marginBottom: "1rem" }}>
                <button onClick={joinChat}>Join Chat Room</button>
              </div>

              <div style={{ marginBottom: "1rem" }}>
                <input
                  value={content}
                  onChange={(e) => handleTyping(e.target.value)}
                  placeholder="Type message..."
                  style={{ width: "300px", marginRight: "1rem" }}
                />
                <button onClick={sendMessage}>Send Message</button>
              </div>

              {typingUsers.length > 0 && (
                <div style={{ marginBottom: "1rem", fontStyle: "italic" }}>
                  {typingUsers.map((user) => user.email).join(", ")} typing...
                </div>
              )}

              <div style={{ marginBottom: "1rem" }}>
                <strong>History status:</strong>{" "}
                {loadingHistory ? "Loading..." : historyError || "Loaded"}
              </div>

              <div>
                <h2>Messages</h2>
                {messages.length === 0 && <p>No messages yet.</p>}

                {/* {messages.map((msg, index) => (
                  <div
                    key={msg.id ?? `${msg.createdAt}-${index}`}
                    style={{
                      border: "1px solid #ccc",
                      padding: "0.5rem",
                      marginBottom: "0.5rem",
                    }}
                  >
                    <div>
                      <strong>Chat:</strong> {msg.chatId}
                    </div>
                    <div>
                      <strong>Sender ID:</strong> {msg.senderId}
                    </div>
                    <div>
                      <strong>Sender Name:</strong>{" "}
                      {msg.sender?.name ?? "Unknown"}
                    </div>
                    <div>
                      <strong>Message:</strong> {msg.content}
                    </div>
                    <div>
                      <strong>Time:</strong> {msg.createdAt}
                    </div>
                  </div>
                ))} */}
                {messages.map((msg, index) => (
                  <div
                    key={
                      msg.id ??
                      msg.clientMessageId ??
                      `${msg.createdAt}-${index}`
                    }
                    style={{
                      border: "1px solid #ccc",
                      padding: "0.5rem",
                      marginBottom: "0.5rem",
                    }}
                  >
                    <div>
                      <strong>Chat:</strong> {msg.chatId}
                    </div>
                    <div>
                      <strong>Sender ID:</strong> {msg.senderId}
                    </div>
                    <div>
                      <strong>Sender Name:</strong>{" "}
                      {msg.sender?.name ?? "Unknown"}
                    </div>
                    <div>
                      <strong>Message:</strong> {msg.content}
                    </div>
                    <div>
                      <strong>Time:</strong> {msg.createdAt}
                    </div>
                    <div>
                      <strong>Status:</strong>{" "}
                      {msg.status === "PENDING"
                        ? "Sending..."
                        : msg.status === "FAILED"
                          ? "Failed"
                          : "Sent"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default App;
