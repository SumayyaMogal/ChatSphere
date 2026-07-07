import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, LogOut, Paperclip, Plus, Search, Send, UserRound, Users } from 'lucide-react';
import api from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';

function roomIdFor(room) {
  return room?.kind === 'group' ? `group:${room._id}` : `conversation:${room?._id}`;
}

function idOf(value) {
  if (!value) return '';
  return typeof value === 'string' ? value : value._id || String(value);
}

function timeLabel(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function fileIsImage(type) {
  return type?.startsWith('image/');
}

export default function ChatPage() {
  const { user, logout } = useAuth();
  const { socket, onlineUsers } = useSocket();
  const [users, setUsers] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [groups, setGroups] = useState([]);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [typing, setTyping] = useState('');
  const [notice, setNotice] = useState('');
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showGroupBuilder, setShowGroupBuilder] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupMemberIds, setGroupMemberIds] = useState([]);
  const [showProfile, setShowProfile] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [profileMessage, setProfileMessage] = useState('');
  const [profileError, setProfileError] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const bottomRef = useRef(null);
  const typingTimer = useRef(null);

  const rooms = useMemo(() => {
    const privateRooms = conversations.map((conversation) => {
      const peer = conversation.participants.find((participant) => participant._id !== user._id) || conversation.participants[0];
      return { ...conversation, kind: 'conversation', title: peer?.username || 'Direct chat', peer };
    });
    const groupRooms = groups.map((group) => ({ ...group, kind: 'group', title: group.name }));
    return [...privateRooms, ...groupRooms].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  }, [conversations, groups, user._id]);

  const loadBase = async () => {
    const [userRes, conversationRes, groupRes] = await Promise.all([
      api.get('/users', { params: { search: query } }),
      api.get('/conversations'),
      api.get('/groups')
    ]);
    setUsers(userRes.data.users);
    setConversations(conversationRes.data.conversations);
    setGroups(groupRes.data.groups);
  };

  useEffect(() => {
    loadBase().catch(() => setNotice('Could not load chats.'));
  }, [query]);

  useEffect(() => {
    if (!socket || !active) return;
    const id = roomIdFor(active);
    socket.emit('join_room', { roomId: id }, (ack) => {
      if (!ack?.ok) setNotice(ack?.message || 'Unable to join room.');
    });

    const receive = (message) => {
      const matches = active.kind === 'group' ? idOf(message.group) === active._id : idOf(message.conversation) === active._id;
      if (!matches) return;
      setMessages((current) => current.some((item) => item._id === message._id) ? current : [...current, message]);
    };
    const status = ({ messageId, status }) => {
      setMessages((current) => current.map((message) => message._id === messageId ? { ...message, status } : message));
    };
    const read = ({ messageIds, userId }) => {
      const ids = new Set(messageIds || []);
      setMessages((current) => current.map((message) => ids.has(message._id) ? {
        ...message,
        status: active.kind === 'conversation' ? 'read' : message.status,
        readBy: [...new Set([...(message.readBy || []), userId])]
      } : message));
    };
    const onTyping = ({ roomId, username }) => {
      if (roomId === id) setTyping(`${username} is typing...`);
    };
    const onStopTyping = ({ roomId }) => {
      if (roomId === id) setTyping('');
    };

    socket.on('receive_message', receive);
    socket.on('message_status', status);
    socket.on('messages_read', read);
    socket.on('user_typing', onTyping);
    socket.on('user_stop_typing', onStopTyping);

    return () => {
      socket.off('receive_message', receive);
      socket.off('message_status', status);
      socket.off('messages_read', read);
      socket.off('user_typing', onTyping);
      socket.off('user_stop_typing', onStopTyping);
    };
  }, [socket, active]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, active?._id]);

  const openRoom = async (room) => {
    setShowProfile(false);
    const peer = room.kind === 'conversation'
      ? room.peer || room.participants?.find((participant) => participant._id !== user._id) || room.participants?.[0]
      : null;
    const normalized = {
      ...room,
      title: room.title || (room.kind === 'group' ? room.name : peer?.username || 'Direct chat'),
      peer
    };
    setActive(normalized);
    setTyping('');
    setLoadingRoom(true);
    try {
      const endpoint = normalized.kind === 'group' ? `/groups/${normalized._id}/messages` : `/conversations/${normalized._id}/messages`;
      const res = await api.get(endpoint, { params: { limit: 50 } });
      setMessages(res.data.messages);
      await api.post(normalized.kind === 'group' ? `/groups/${normalized._id}/read` : `/conversations/${normalized._id}/read`);
      const ids = res.data.messages.filter((msg) => msg.sender._id !== user._id).map((msg) => msg._id);
      socket?.emit('mark_read', { roomId: roomIdFor(normalized), messageIds: ids });
    } catch {
      setNotice('Could not open that chat.');
    } finally {
      setLoadingRoom(false);
    }
  };

  const startConversation = async (recipientId) => {
    try {
      const res = await api.post('/conversations', { recipientId });
      await loadBase();
      openRoom({ ...res.data.conversation, kind: 'conversation' });
    } catch (err) {
      setNotice(err.response?.data?.message || 'Could not start conversation.');
    }
  };

  const createGroup = async () => {
    if (!groupName.trim() || groupMemberIds.length < 2) {
      setNotice('Name the group and select at least two people.');
      return;
    }
    try {
      const res = await api.post('/groups', { name: groupName.trim(), members: groupMemberIds });
      setGroupName('');
      setGroupMemberIds([]);
      setShowGroupBuilder(false);
      await loadBase();
      openRoom({ ...res.data.group, kind: 'group' });
    } catch (err) {
      setNotice(err.response?.data?.message || 'Could not create group.');
    }
  };

  const sendPayload = (payload) => {
    if (!socket || !active) return;
    socket.emit('send_message', { ...payload, roomId: roomIdFor(active) }, (ack) => {
      if (!ack?.ok) setNotice(ack?.message || 'Message failed.');
    });
  };

  const sendMessage = (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    sendPayload({ text });
    setText('');
    socket?.emit('stop_typing', { roomId: roomIdFor(active) });
  };

  const onType = (value) => {
    setText(value);
    if (!socket || !active) return;
    socket.emit('typing', { roomId: roomIdFor(active) });
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => socket.emit('stop_typing', { roomId: roomIdFor(active) }), 1200);
  };

  const uploadFile = async (file) => {
    if (!file || !active) return;
    const form = new FormData();
    form.append('file', file);
    setUploading(true);
    try {
      const res = await api.post('/messages/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      sendPayload(res.data);
    } catch (err) {
      setNotice(err.response?.data?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleLogout = async () => {
    socket?.emit('logout');
    await logout();
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setProfileMessage('');
    setProfileError('');

    if (!passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) {
      setProfileError('Fill in every password field.');
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setProfileError('New passwords do not match.');
      return;
    }

    try {
      setChangingPassword(true);
      const res = await api.post('/auth/change-password', {
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setProfileMessage(res.data.message || 'Password changed successfully.');
    } catch (err) {
      setProfileError(err.response?.data?.message || 'Could not change password.');
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <main className="chat-shell">
      <aside className="sidebar">
        <header className="sidebar-top">
          <div className="brand-mini">CS</div>
          <div className="identity">
            <strong>{user.username}</strong>
            <span>{onlineUsers.includes(user._id) ? 'Online' : 'Connecting'}</span>
          </div>
          <button className="icon-btn" onClick={() => setShowProfile(true)} title="Profile"><UserRound size={18} /></button>
          <button className="icon-btn" onClick={handleLogout} title="Logout"><LogOut size={18} /></button>
        </header>

        <div className="search-box">
          <Search size={16} />
          <input placeholder="Search people" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>

        <section className="people-strip">
          {users.map((person) => (
            <button key={person._id} onClick={() => startConversation(person._id)} className="person-pill">
              <span className={onlineUsers.includes(person._id) ? 'dot online' : 'dot'} />
              <span>{person.username}</span>
            </button>
          ))}
        </section>

        <div className="list-title">
          <span>Rooms</span>
          <button className="icon-btn" onClick={() => setShowGroupBuilder((value) => !value)} title="Create group"><Plus size={18} /></button>
        </div>

        {showGroupBuilder && (
          <section className="group-builder">
            <input placeholder="Group name" value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={80} />
            <div className="member-picker">
              {users.length === 0 && <span>Search people to add members.</span>}
              {users.map((person) => (
                <label key={person._id}>
                  <input
                    type="checkbox"
                    checked={groupMemberIds.includes(person._id)}
                    onChange={(e) => {
                      setGroupMemberIds((current) => e.target.checked
                        ? [...current, person._id]
                        : current.filter((id) => id !== person._id));
                    }}
                  />
                  <span>{person.username}</span>
                </label>
              ))}
            </div>
            <button className="primary-btn compact" onClick={createGroup}>Create group</button>
          </section>
        )}

        <section className="room-list">
          {rooms.length === 0 && <div className="empty-small">No conversations yet. Search for someone and say hello.</div>}
          {rooms.map((room) => (
            <button key={`${room.kind}-${room._id}`} className={`room-item ${active?._id === room._id ? 'active' : ''}`} onClick={() => openRoom(room)}>
              <span className="avatar">{room.kind === 'group' ? <Users size={18} /> : room.title.slice(0, 2).toUpperCase()}</span>
              <span className="room-copy">
                <strong>{room.title}</strong>
                <small>{room.kind === 'group' ? `${room.members?.length || 0} members` : onlineUsers.includes(room.peer?._id) ? 'Online now' : `Last seen ${timeLabel(room.peer?.lastSeen)}`}</small>
              </span>
            </button>
          ))}
        </section>
      </aside>

      <section className="conversation">
        {notice && <button className="notice" onClick={() => setNotice('')}>{notice}</button>}
        {showProfile ? (
          <ProfilePanel
            user={user}
            passwordForm={passwordForm}
            setPasswordForm={setPasswordForm}
            profileMessage={profileMessage}
            profileError={profileError}
            changingPassword={changingPassword}
            onChangePassword={changePassword}
            onClose={() => setShowProfile(false)}
          />
        ) : !active ? (
          <div className="empty-state">
            <MessageIntro />
          </div>
        ) : (
          <>
            <header className="conversation-top">
              <div>
                <h2>{active.title}</h2>
                <p>{typing || (active.kind === 'group' ? 'Group conversation' : 'Private conversation')}</p>
              </div>
            </header>

            <div className="message-feed">
              {loadingRoom && <div className="empty-small">Loading messages...</div>}
              {!loadingRoom && messages.length === 0 && <div className="empty-small">No messages yet. Send the first one.</div>}
              {messages.map((message) => {
                const mine = message.sender?._id === user._id || message.sender === user._id;
                return (
                  <article key={message._id} className={`message ${mine ? 'mine' : ''}`}>
                    <div className="bubble">
                      {!mine && <strong>{message.sender?.username || 'Member'}</strong>}
                      {message.text && <p>{message.text}</p>}
                      {message.fileUrl && (
                        fileIsImage(message.fileType) ? (
                          <ImageMessage src={message.fileUrl} alt={message.fileName || 'Uploaded file'} />
                        ) : (
                          <a href={message.fileUrl} target="_blank" rel="noreferrer" className="file-card">{message.fileName || 'Download file'}</a>
                        )
                      )}
                      <span>{timeLabel(message.createdAt)} {mine ? `- ${message.status}` : ''}</span>
                    </div>
                  </article>
                );
              })}
              <div ref={bottomRef} />
            </div>

            <form className="composer" onSubmit={sendMessage}>
              <label className="icon-btn file-btn" title="Attach file">
                <Paperclip size={18} />
                <input type="file" onChange={(e) => uploadFile(e.target.files?.[0])} disabled={uploading} />
              </label>
              <input value={text} onChange={(e) => onType(e.target.value)} placeholder={uploading ? 'Uploading...' : 'Write a message'} maxLength={5000} />
              <button className="send-btn" disabled={!text.trim()} title="Send"><Send size={18} /></button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}

function MessageIntro() {
  return (
    <div>
      <h2>Pick a room to begin</h2>
      <p>Search people, reopen a private chat, or create a small group. Messages stay scoped to their room and update live.</p>
    </div>
  );
}

function ImageMessage({ src, alt }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="broken-file">Image unavailable</span>;
  return <img src={src} alt={alt} onError={() => setBroken(true)} />;
}

function ProfilePanel({
  user,
  passwordForm,
  setPasswordForm,
  profileMessage,
  profileError,
  changingPassword,
  onChangePassword,
  onClose
}) {
  return (
    <div className="profile-panel">
      <header className="conversation-top profile-top">
        <div>
          <h2>Profile</h2>
          <p>Your account identity and password settings</p>
        </div>
        <button className="text-btn" type="button" onClick={onClose}>Back to chats</button>
      </header>

      <div className="profile-body">
        <section className="profile-section">
          <span className="profile-icon"><UserRound size={22} /></span>
          <div>
            <h3>Account</h3>
            <dl className="profile-details">
              <div>
                <dt>Username</dt>
                <dd>{user.username}</dd>
              </div>
              <div>
                <dt>Email address</dt>
                <dd>{user.email}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="profile-section">
          <span className="profile-icon"><KeyRound size={22} /></span>
          <form className="profile-form" onSubmit={onChangePassword}>
            <h3>Change password</h3>
            <label>
              Current password
              <input
                type="password"
                value={passwordForm.currentPassword}
                onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })}
              />
            </label>
            <label>
              New password
              <input
                type="password"
                value={passwordForm.newPassword}
                onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })}
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                value={passwordForm.confirmPassword}
                onChange={(event) => setPasswordForm({ ...passwordForm, confirmPassword: event.target.value })}
              />
            </label>
            {profileMessage && <p className="form-info">{profileMessage}</p>}
            {profileError && <p className="form-error">{profileError}</p>}
            <button className="primary-btn compact" disabled={changingPassword}>
              {changingPassword ? 'Changing...' : 'Change password'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
