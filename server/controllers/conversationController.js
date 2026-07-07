const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { assertConversationMember } = require('../services/access');

exports.listConversations = asyncHandler(async (req, res) => {
  const conversations = await Conversation.find({ participants: req.userId })
    .populate('participants', 'username email avatar isOnline lastSeen')
    .populate({ path: 'lastMessage', populate: { path: 'sender', select: 'username avatar' } })
    .sort({ updatedAt: -1 });
  res.json({ conversations });
});

exports.startConversation = asyncHandler(async (req, res) => {
  const recipientId = String(req.body.recipientId || '');
  if (!mongoose.isValidObjectId(recipientId) || recipientId === req.userId) {
    return res.status(400).json({ message: 'Valid recipient is required' });
  }

  const recipient = await User.findById(recipientId);
  if (!recipient) return res.status(404).json({ message: 'User not found' });

  const participants = [req.userId, recipientId].sort();
  let conversation = await Conversation.findOne({ participants: { $all: participants, $size: 2 } });
  if (!conversation) conversation = await Conversation.create({ participants });

  await conversation.populate('participants', 'username email avatar isOnline lastSeen');
  res.status(201).json({ conversation });
});

exports.getMessages = asyncHandler(async (req, res) => {
  await assertConversationMember(req.params.id, req.userId);
  const limit = Math.min(Number(req.query.limit || 30), 100);
  const before = req.query.before ? new Date(req.query.before) : null;
  const query = { conversation: req.params.id };
  if (before && !Number.isNaN(before.valueOf())) query.createdAt = { $lt: before };

  const messages = await Message.find(query)
    .populate('sender', 'username avatar')
    .sort({ createdAt: -1 })
    .limit(limit);
  res.json({ messages: messages.reverse() });
});

exports.markRead = asyncHandler(async (req, res) => {
  await assertConversationMember(req.params.id, req.userId);
  const result = await Message.updateMany(
    { conversation: req.params.id, sender: { $ne: req.userId }, readBy: { $ne: req.userId } },
    { $addToSet: { readBy: req.userId }, status: 'read' }
  );
  res.json({ modifiedCount: result.modifiedCount });
});
