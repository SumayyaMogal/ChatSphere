const Conversation = require('../models/Conversation');
const Group = require('../models/Group');

async function getConversationForUser(conversationId, userId) {
  return Conversation.findOne({ _id: conversationId, participants: userId });
}

async function getGroupForUser(groupId, userId) {
  return Group.findOne({ _id: groupId, members: userId });
}

async function assertConversationMember(conversationId, userId) {
  const conversation = await getConversationForUser(conversationId, userId);
  if (!conversation) {
    const err = new Error('Forbidden');
    err.status = 403;
    err.publicMessage = 'You do not have access to this conversation';
    throw err;
  }
  return conversation;
}

async function assertGroupMember(groupId, userId) {
  const group = await getGroupForUser(groupId, userId);
  if (!group) {
    const err = new Error('Forbidden');
    err.status = 403;
    err.publicMessage = 'You do not have access to this group';
    throw err;
  }
  return group;
}

module.exports = {
  getConversationForUser,
  getGroupForUser,
  assertConversationMember,
  assertGroupMember
};
