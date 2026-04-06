import { io } from "socket.io-client";

export const socket = io("http://localhost:3000", {
  autoConnect: false,
  transports: ["websocket"],
});

export const connectSocketWithToken = (token: string) => {
  if (!token) return;

  socket.auth = { token };

  if (!socket.connected) {
    socket.connect();
  }
};

export const disconnectSocket = () => {
  if (socket.connected) {
    socket.disconnect();
  }
};