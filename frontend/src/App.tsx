import { useEffect, useState } from 'react';
import { socket } from './socket/socket';

type Message = {
  chatId: string;
  senderId: string;
  content: string;
  createdAt: string;
};

function App() {
  const [connected, setConnected] = useState(false);
  const [chatId, setChatId] = useState('chat-1');
  const [senderId, setSenderId] = useState('user-1');
  const [content, setContent] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);

  useEffect(() => {
    socket.connect();

    socket.on('connect', () => {
      setConnected(true);
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('new_message', (message: Message) => {
      setMessages((prev) => [...prev, message]);
    });

    socket.on('joined_chat', (data) => {
      console.log('Joined chat:', data);
    });

    return () => {
      socket.off('connect');
      socket.off('disconnect');
      socket.off('new_message');
      socket.off('joined_chat');
      socket.disconnect();
    };
  }, []);

  const joinChat = () => {
    socket.emit('join_chat', { chatId });
    console.log('Joining chat:', chatId);
  };

  const sendMessage = () => {
    if (!content.trim()) return;

    socket.emit('send_message', {
      chatId,
      senderId,
      content,
    });

    setContent('');
  };

  return (
    <div style={{ padding: '2rem', fontFamily: 'Arial' }}>
      <h1>Real-Time Distributed Messaging System</h1>
      <p>Socket status: {connected ? 'Connected' : 'Disconnected'}</p>

      <div style={{ marginBottom: '1rem' }}>
        <label>Chat ID: </label>
        <input
          value={chatId}
          onChange={(e) => setChatId(e.target.value)}
          style={{ marginRight: '1rem' }}
        />

        <label>Sender ID: </label>
        <input
          value={senderId}
          onChange={(e) => setSenderId(e.target.value)}
        />
      </div>

      <div style={{ marginBottom: '1rem' }}>
        <button onClick={joinChat}>Join Chat Room</button>
      </div>

      <div style={{ marginBottom: '1rem' }}>
        <input
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Type message..."
          style={{ width: '300px', marginRight: '1rem' }}
        />
        <button onClick={sendMessage}>Send Message</button>
      </div>

      <div>
        <h2>Messages</h2>
        {messages.map((msg, index) => (
          <div
            key={`${msg.createdAt}-${index}`}
            style={{
              border: '1px solid #ccc',
              padding: '0.5rem',
              marginBottom: '0.5rem',
            }}
          >
            <div><strong>Chat:</strong> {msg.chatId}</div>
            <div><strong>Sender:</strong> {msg.senderId}</div>
            <div><strong>Message:</strong> {msg.content}</div>
            <div><strong>Time:</strong> {msg.createdAt}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;