const Group = require('../models/Group');
const Message = require('../models/Message');
const asyncHandler = require('../utils/asyncHandler');
const { assertGroupMember } = require('../services/access');

function uniqueIds(ids) {
  return [...new Set(ids.map(String).filter(Boolean))];
}

function assertAdmin(group, userId) {
  if (group.admin.toString() !== userId) {
    const err = new Error('Forbidden');
    err.status = 403;
    err.publicMessage = 'Only group admins can do that';
    throw err;
  }
}

exports.listGroups = asyncHandler(async (req, res) => {
  const groups = await Group.find({ members: req.userId })
    .populate('members', 'username avatar isOnline lastSeen')
    .populate('admin', 'username avatar')
    .sort({ updatedAt: -1 });
  res.json({ groups });
});

exports.createGroup = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const members = uniqueIds([req.userId, ...(req.body.members || [])]);
  if (name.length < 2) return res.status(400).json({ message: 'Group name is required' });
  if (members.length < 3) return res.status(400).json({ message: 'Pick at least 3 members including yourself' });

  const group = await Group.create({ name, members, admin: req.userId, avatar: req.body.avatar || '' });
  await group.populate('members', 'username avatar isOnline lastSeen');
  res.status(201).json({ group });
});

exports.addMember = asyncHandler(async (req, res) => {
  const group = await assertGroupMember(req.params.id, req.userId);
  assertAdmin(group, req.userId);
  const memberId = String(req.body.memberId || '');
  await Group.findByIdAndUpdate(group._id, { $addToSet: { members: memberId } });
  const updated = await Group.findById(group._id).populate('members', 'username avatar isOnline lastSeen');
  res.json({ group: updated });
});

exports.removeMember = asyncHandler(async (req, res) => {
  const group = await assertGroupMember(req.params.id, req.userId);
  assertAdmin(group, req.userId);
  const memberId = String(req.body.memberId || '');
  if (memberId === group.admin.toString()) return res.status(400).json({ message: 'Admin cannot be removed' });
  await Group.findByIdAndUpdate(group._id, { $pull: { members: memberId } });
  res.json({ message: 'Member removed' });
});

exports.leaveGroup = asyncHandler(async (req, res) => {
  const group = await assertGroupMember(req.params.id, req.userId);
  if (group.admin.toString() === req.userId) {
    return res.status(400).json({ message: 'Transfer admin before leaving' });
  }
  await Group.findByIdAndUpdate(group._id, { $pull: { members: req.userId } });
  res.json({ message: 'Left group' });
});

exports.getMessages = asyncHandler(async (req, res) => {
  await assertGroupMember(req.params.id, req.userId);
  const limit = Math.min(Number(req.query.limit || 30), 100);
  const before = req.query.before ? new Date(req.query.before) : null;
  const query = { group: req.params.id };
  if (before && !Number.isNaN(before.valueOf())) query.createdAt = { $lt: before };

  const messages = await Message.find(query)
    .populate('sender', 'username avatar')
    .sort({ createdAt: -1 })
    .limit(limit);
  res.json({ messages: messages.reverse() });
});

exports.markRead = asyncHandler(async (req, res) => {
  await assertGroupMember(req.params.id, req.userId);
  const result = await Message.updateMany(
    { group: req.params.id, sender: { $ne: req.userId }, readBy: { $ne: req.userId } },
    { $addToSet: { readBy: req.userId } }
  );
  res.json({ modifiedCount: result.modifiedCount });
});
