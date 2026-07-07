const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { io } = require('socket.io-client');
const User = require('../models/User');
const Conversation = require('../models/Conversation');
const Group = require('../models/Group');
const Message = require('../models/Message');
const SignupOtp = require('../models/SignupOtp');

const API = process.env.TEST_API_URL || 'http://127.0.0.1:5000/api';
const SOCKET_URL = process.env.TEST_SOCKET_URL || 'http://127.0.0.1:5000';
const runId = `auto${Date.now()}`;
const password = 'StrongPass123!';
const newPassword = 'NewStrongPass123!';
const createdUserIds = [];
const createdConversationIds = [];
const createdGroupIds = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let body = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text };
    }
  }
  return { res, body };
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

async function createUser(label) {
  const hash = await bcrypt.hash(password, 12);
  const user = await User.create({
    username: `${runId}_${label}`,
    email: `${runId}_${label}@example.com`,
    password: hash
  });
  createdUserIds.push(user._id);
  return user;
}

async function login(user, loginPassword = password) {
  const { res, body } = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: user.email, password: loginPassword })
  });
  assert(res.status === 200, `login failed for ${user.email}: ${res.status} ${JSON.stringify(body)}`);
  assert(body.token && body.user, 'login did not return token and user');
  assert(!body.user.password, 'login response exposed password');
  return body;
}

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const socket = io(SOCKET_URL, {
      auth: { token },
      reconnection: false,
      timeout: 4000
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function expectSocketReject(auth) {
  return new Promise((resolve, reject) => {
    const socket = io(SOCKET_URL, { auth, reconnection: false, timeout: 3000 });
    socket.once('connect', () => {
      socket.disconnect();
      reject(new Error('unauthorized socket connected'));
    });
    socket.once('connect_error', () => resolve());
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (ack) => resolve(ack || {}));
  });
}

function onceEvent(socket, event, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timed out waiting for ${event}`));
    }, timeoutMs);
    function handler(payload) {
      clearTimeout(timer);
      resolve(payload);
    }
    socket.once(event, handler);
  });
}

function expectNoEvent(socket, event, timeoutMs = 900) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, timeoutMs);
    function handler(payload) {
      clearTimeout(timer);
      reject(new Error(`unexpected ${event}: ${JSON.stringify(payload)}`));
    }
    socket.once(event, handler);
  });
}

async function cleanup() {
  if (mongoose.connection.readyState !== 1) return;
  await Message.deleteMany({
    $or: [
      { sender: { $in: createdUserIds } },
      { conversation: { $in: createdConversationIds } },
      { group: { $in: createdGroupIds } }
    ]
  });
  await Conversation.deleteMany({ _id: { $in: createdConversationIds } });
  await Group.deleteMany({ _id: { $in: createdGroupIds } });
  await SignupOtp.deleteMany({ email: { $regex: `^${runId}` } });
  await User.deleteMany({ _id: { $in: createdUserIds } });
}

async function main() {
  const checks = [];
  const sockets = [];
  await mongoose.connect(process.env.MONGO_URI);
  await cleanup();

  const alice = await createUser('alice');
  const bob = await createUser('bob');
  const cara = await createUser('cara');
  const dana = await createUser('dana');
  checks.push('seed users');

  const aliceLogin = await login(alice);
  const bobLogin = await login(bob);
  const caraLogin = await login(cara);
  const danaLogin = await login(dana);
  checks.push('AUTH-05 login success and SEC-01 password hidden');

  let response = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: alice.email, password: 'wrong-password' })
  });
  assert(response.res.status === 400 && !response.body.token, 'wrong password should fail without token');
  checks.push('AUTH-06 wrong password');

  response = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'missing@example.com', password })
  });
  assert(response.res.status === 400 && /Invalid credentials/i.test(response.body.message), 'missing email should fail generically');
  checks.push('AUTH-07 non-existent email');

  response = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: { $gt: '' }, password: { $gt: '' } })
  });
  assert(response.res.status === 400, 'NoSQL injection login should fail');
  checks.push('SEC-03 NoSQL injection rejection');

  response = await request('/auth/me');
  assert(response.res.status === 401, 'protected route without token should be 401');
  response = await request('/auth/me', { headers: authHeaders('bad.token.value') });
  assert(response.res.status === 401, 'protected route invalid token should be 401');
  checks.push('AUTH-11/AUTH-12 protected route auth');

  response = await request('/auth/change-password', {
    method: 'POST',
    headers: authHeaders(aliceLogin.token),
    body: JSON.stringify({ currentPassword: password, newPassword: '12345678' })
  });
  assert(response.res.status === 400 && /weak/i.test(response.body.message), 'weak password change should fail');
  response = await request('/auth/change-password', {
    method: 'POST',
    headers: authHeaders(aliceLogin.token),
    body: JSON.stringify({ currentPassword: password, newPassword })
  });
  assert(response.res.status === 200, 'strong password change should pass');
  await login(alice, newPassword);
  checks.push('profile password change and weak password rejection');

  response = await request('/conversations', {
    method: 'POST',
    headers: authHeaders(aliceLogin.token),
    body: JSON.stringify({ recipientId: bob._id })
  });
  assert(response.res.status === 201, 'start conversation should create');
  const conversationId = response.body.conversation._id;
  createdConversationIds.push(conversationId);
  response = await request('/conversations', {
    method: 'POST',
    headers: authHeaders(aliceLogin.token),
    body: JSON.stringify({ recipientId: bob._id })
  });
  assert(response.body.conversation._id === conversationId, 'starting existing conversation should reuse it');
  checks.push('MSG-09/MSG-10 conversation start/reuse');

  response = await request(`/conversations/${conversationId}/messages`, {
    headers: authHeaders(caraLogin.token)
  });
  assert(response.res.status === 403, 'non-participant should not read conversation');
  checks.push('EDGE-05 unauthorized REST room access');

  await expectSocketReject({});
  await expectSocketReject({ token: 'bad.token.value' });
  checks.push('EDGE-04 unauthorized socket rejected');

  const aliceSocket = await connectSocket(aliceLogin.token);
  const bobSocket = await connectSocket(bobLogin.token);
  const caraSocket = await connectSocket(caraLogin.token);
  const danaSocket = await connectSocket(danaLogin.token);
  sockets.push(aliceSocket, bobSocket, caraSocket, danaSocket);

  const roomId = `conversation:${conversationId}`;
  assert((await emitAck(aliceSocket, 'join_room', { roomId })).ok, 'alice joins conversation');
  assert((await emitAck(bobSocket, 'join_room', { roomId })).ok, 'bob joins conversation');
  assert(!(await emitAck(caraSocket, 'join_room', { roomId })).ok, 'cara cannot join conversation');

  const typingSeen = onceEvent(bobSocket, 'user_typing');
  const typingNotSeenByCara = expectNoEvent(caraSocket, 'user_typing');
  aliceSocket.emit('typing', { roomId });
  const typingPayload = await typingSeen;
  assert(typingPayload.username === alice.username, 'typing payload should include sender username');
  await typingNotSeenByCara;
  checks.push('TYPE-01/TYPE-04 private typing scoped');

  const receivePromise = onceEvent(bobSocket, 'receive_message');
  const ack = await emitAck(aliceSocket, 'send_message', { roomId, text: 'Hello <script>alert(1)</script> 😊' });
  assert(ack.ok, `send message failed: ${JSON.stringify(ack)}`);
  const received = await receivePromise;
  assert(received.text.includes('<script>') && received.text.includes('😊'), 'message content should persist special chars as text');
  checks.push('MSG-01/MSG-07 text message real-time and special chars');

  const emptyAck = await emitAck(aliceSocket, 'send_message', { roomId, text: '   ' });
  assert(!emptyAck.ok, 'empty socket message should be blocked');
  checks.push('MSG-04 empty message blocked');

  response = await request(`/conversations/${conversationId}/messages`, {
    headers: authHeaders(aliceLogin.token)
  });
  assert(response.res.status === 200 && response.body.messages.some((msg) => msg._id === received._id), 'message should persist in REST history');
  checks.push('MSG-02 message persistence');

  response = await request('/groups', {
    method: 'POST',
    headers: authHeaders(aliceLogin.token),
    body: JSON.stringify({ name: `${runId} group`, members: [bob._id, cara._id] })
  });
  assert(response.res.status === 201, `create group failed ${response.res.status} ${JSON.stringify(response.body)}`);
  const groupId = response.body.group._id;
  createdGroupIds.push(groupId);
  const groupRoomId = `group:${groupId}`;
  checks.push('GRP-01 create group');

  response = await request(`/groups/${groupId}/members`, {
    method: 'POST',
    headers: authHeaders(bobLogin.token),
    body: JSON.stringify({ memberId: dana._id })
  });
  assert(response.res.status === 403, 'non-admin group add should be 403');
  checks.push('GRP-05 non-admin restricted actions');

  response = await request(`/groups/${groupId}/members`, {
    method: 'POST',
    headers: authHeaders(aliceLogin.token),
    body: JSON.stringify({ memberId: dana._id })
  });
  assert(response.res.status === 200, 'admin add member should pass');
  assert((await emitAck(danaSocket, 'join_room', { roomId: groupRoomId })).ok, 'added member should join group');

  response = await request(`/groups/${groupId}/members`, {
    method: 'DELETE',
    headers: authHeaders(aliceLogin.token),
    body: JSON.stringify({ memberId: dana._id })
  });
  assert(response.res.status === 200, 'admin remove member should pass');
  assert(!(await emitAck(danaSocket, 'join_room', { roomId: groupRoomId })).ok, 'removed member should not join group');
  checks.push('GRP-03/GRP-04 add and remove member access');

  assert((await emitAck(aliceSocket, 'join_room', { roomId: groupRoomId })).ok, 'alice joins group');
  assert((await emitAck(bobSocket, 'join_room', { roomId: groupRoomId })).ok, 'bob joins group');
  assert((await emitAck(caraSocket, 'join_room', { roomId: groupRoomId })).ok, 'cara joins group');
  const groupTyping = onceEvent(caraSocket, 'user_typing');
  bobSocket.emit('typing', { roomId: groupRoomId });
  assert((await groupTyping).username === bob.username, 'group typing should show correct member name');
  checks.push('TYPE-05 group typing');

  const groupReceive = onceEvent(caraSocket, 'receive_message');
  const removedMemberDoesNotReceive = expectNoEvent(danaSocket, 'receive_message');
  assert((await emitAck(aliceSocket, 'send_message', { roomId: groupRoomId, text: 'Group hello' })).ok, 'group message should send');
  assert((await groupReceive).text === 'Group hello', 'group member should receive group message');
  await removedMemberDoesNotReceive;
  checks.push('GRP-02/GRP-06 group delivery and removed-member isolation');

  response = await request('/auth/logout', {
    method: 'POST',
    headers: authHeaders(bobLogin.token),
    body: JSON.stringify({})
  });
  assert(response.res.status === 200, 'logout route should pass');
  checks.push('AUTH-15 logout route');

  console.log(`PASS ${checks.length} automated checks`);
  checks.forEach((check) => console.log(`- ${check}`));

  sockets.forEach((socket) => socket.disconnect());
  await cleanup();
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(`FAIL ${error.message}`);
  try {
    await cleanup();
    await mongoose.disconnect();
  } catch (cleanupError) {
    console.error(`cleanup failed: ${cleanupError.message}`);
  }
  process.exit(1);
});
