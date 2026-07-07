import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { API_URL } from '../api/client.js';
import { useAuth } from './AuthContext.jsx';

const SocketContext = createContext(null);
export const useSocket = () => useContext(SocketContext);

export function SocketProvider({ children }) {
  const { token, user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);

  useEffect(() => {
    if (!token || !user) {
      setOnlineUsers([]);
      return;
    }

    const nextSocket = io(API_URL, {
      auth: { token },
      reconnectionAttempts: Infinity,
      reconnectionDelay: 700,
      reconnectionDelayMax: 4000
    });

    nextSocket.on('online_users', setOnlineUsers);
    setSocket(nextSocket);

    return () => {
      nextSocket.off('online_users');
      nextSocket.disconnect();
      setSocket(null);
    };
  }, [token, user?._id]);

  const value = useMemo(() => ({ socket, onlineUsers }), [socket, onlineUsers]);
  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}
