const User = require('../models/User');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const Group = require('../models/Group');
const { verifyToken } = require('../utils/tokens');
const { getConversationForUser, getGroupForUser } = require('../services/access');

const onlineUsers = new Map();

function addSocket(userId, socketId) {
  const id = userId.toString();
  const sockets = onlineUsers.get(id) || new Set();
  sockets.add(socketId);
  onlineUsers.set(id, sockets);
}

function removeSocket(userId, socketId) {
  const id = userId.toString();
  const sockets = onlineUsers.get(id);
  if (!sockets) return false;
  sockets.delete(socketId);
  if (!sockets.size) {
    onlineUsers.delete(id);
    return true;
  }
  return false;
}

function emitPresence(io) {
  io.emit('online_users', Array.from(onlineUsers.keys()));
}

function emitToUserIds(io, userIds, event, payload, exceptSocketId = '') {
  const sentSockets = new Set();
  userIds.map(String).forEach((userId) => {
    const sockets = onlineUsers.get(userId);
    if (!sockets) return;
    sockets.forEach((socketId) => {
      if (socketId === exceptSocketId || sentSockets.has(socketId)) return;
      sentSockets.add(socketId);
      io.to(socketId).emit(event, payload);
    });
  });
}

async function populateMessage(message) {
  return message.populate('sender', 'username avatar');
}

async function canAccessRoom(roomId, userId) {
  if (!roomId || typeof roomId !== 'string') return null;
  const [type, id] = roomId.split(':');
  if (type === 'conversation') {
    const conversation = await getConversationForUser(id, userId);
    return conversation ? { type, doc: conversation } : null;
  }
  if (type === 'group') {
    const group = await getGroupForUser(id, userId);
    return group ? { type, doc: group } : null;
  }
  return null;
}

module.exports = (io) => {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Unauthorized'));
      const decoded = verifyToken(token);
      const user = await User.findById(decoded.id);
      if (!user) return next(new Error('Unauthorized'));
      socket.userId = user._id.toString();
      socket.username = user.username;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', async (socket) => {
    addSocket(socket.userId, socket.id);
    await User.findByIdAndUpdate(socket.userId, { isOnline: true });
    emitPresence(io);

    socket.on('join_room', async ({ roomId }, ack) => {
      try {
        const access = await canAccessRoom(roomId, socket.userId);
        if (!access) throw new Error('Forbidden');
        socket.join(roomId);
        ack?.({ ok: true });
      } catch {
        ack?.({ ok: false, message: 'You do not have access to this room' });
      }
    });

    socket.on('send_message', async (data, ack) => {
      try {
        const access = await canAccessRoom(data.roomId, socket.userId);
        if (!access) throw new Error('Forbidden');

        const text = typeof data.text === 'string' ? data.text.trim() : '';
        const fileUrl = typeof data.fileUrl === 'string' ? data.fileUrl.trim() : '';
        if (!text && !fileUrl) throw new Error('Message cannot be empty');

        const payload = {
          sender: socket.userId,
          text,
          fileUrl,
          fileType: data.fileType || '',
          fileName: data.fileName || '',
          readBy: [socket.userId],
          status: 'sent'
        };

        if (access.type === 'conversation') payload.conversation = access.doc._id;
        if (access.type === 'group') payload.group = access.doc._id;

        const message = await Message.create(payload);
        const populated = await populateMessage(message);

        if (access.type === 'conversation') {
          access.doc.lastMessage = message._id;
          await access.doc.save();
          const recipientIds = access.doc.participants.map(String).filter((id) => id !== socket.userId);
          if (recipientIds.some((id) => onlineUsers.has(id))) {
            message.status = 'delivered';
            await message.save();
            populated.status = 'delivered';
          }
        }

        if (access.type === 'group') {
          await Group.findByIdAndUpdate(access.doc._id, { updatedAt: new Date() });
        }

        if (access.type === 'group') {
          emitToUserIds(io, access.doc.members, 'receive_message', populated);
          emitToUserIds(io, access.doc.members, 'message_status', { messageId: message._id, status: message.status });
        } else {
          io.to(data.roomId).emit('receive_message', populated);
          io.to(data.roomId).emit('message_status', { messageId: message._id, status: message.status });
        }
        ack?.({ ok: true, message: populated });
      } catch (error) {
        ack?.({ ok: false, message: error.message || 'Message failed' });
      }
    });

    socket.on('mark_read', async ({ roomId, messageIds }, ack) => {
      try {
        const access = await canAccessRoom(roomId, socket.userId);
        if (!access) throw new Error('Forbidden');
        const query = {
          _id: { $in: Array.isArray(messageIds) ? messageIds : [] },
          sender: { $ne: socket.userId }
        };
        if (access.type === 'conversation') query.conversation = access.doc._id;
        if (access.type === 'group') query.group = access.doc._id;

        await Message.updateMany(query, {
          $addToSet: { readBy: socket.userId },
          ...(access.type === 'conversation' ? { status: 'read' } : {})
        });
        if (access.type === 'group') {
          emitToUserIds(io, access.doc.members, 'messages_read', { messageIds, userId: socket.userId });
        } else {
          io.to(roomId).emit('messages_read', { messageIds, userId: socket.userId });
        }
        ack?.({ ok: true });
      } catch {
        ack?.({ ok: false, message: 'Unable to mark messages read' });
      }
    });

    socket.on('typing', async ({ roomId }) => {
      const access = await canAccessRoom(roomId, socket.userId);
      if (!access) return;
      const payload = { roomId, userId: socket.userId, username: socket.username };
      if (access.type === 'group') emitToUserIds(io, access.doc.members, 'user_typing', payload, socket.id);
      else socket.to(roomId).emit('user_typing', payload);
    });

    socket.on('stop_typing', async ({ roomId }) => {
      const access = await canAccessRoom(roomId, socket.userId);
      if (!access) return;
      const payload = { roomId, userId: socket.userId };
      if (access.type === 'group') emitToUserIds(io, access.doc.members, 'user_stop_typing', payload, socket.id);
      else socket.to(roomId).emit('user_stop_typing', payload);
    });

    socket.on('logout', async () => {
      socket.disconnect(true);
    });

    socket.on('disconnect', async () => {
      const fullyOffline = removeSocket(socket.userId, socket.id);
      if (fullyOffline) {
        await User.findByIdAndUpdate(socket.userId, { isOnline: false, lastSeen: new Date() });
      }
      emitPresence(io);
    });
  });

  return { onlineUsers };
};
