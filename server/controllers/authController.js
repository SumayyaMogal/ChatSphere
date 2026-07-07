const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const validator = require('validator');
const User = require('../models/User');
const SignupOtp = require('../models/SignupOtp');
const { sendSignupOtp } = require('../services/email');
const { signToken } = require('../utils/tokens');
const asyncHandler = require('../utils/asyncHandler');

function assertText(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    const err = new Error(`${label} is required`);
    err.status = 400;
    err.publicMessage = err.message;
    throw err;
  }
  return value.trim();
}

function validateSignupInput(body) {
  const username = assertText(body.username, 'Username');
  const email = assertText(body.email, 'Email').toLowerCase();
  const password = assertText(body.password, 'Password');

  if (!validator.isEmail(email)) {
    const err = new Error('Invalid email address');
    err.status = 400;
    err.publicMessage = err.message;
    throw err;
  }
  if (username.length < 3 || username.length > 32) {
    const err = new Error('Username must be 3-32 characters');
    err.status = 400;
    err.publicMessage = err.message;
    throw err;
  }
  const passwordIssue = getPasswordStrengthIssue(password);
  if (passwordIssue) {
    const err = new Error(passwordIssue);
    err.status = 400;
    err.publicMessage = err.message;
    throw err;
  }

  return { username, email, password };
}

function getPasswordStrengthIssue(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Password is weak. Use at least 8 characters.';
  if (/^\d+$/.test(password)) return 'Password is weak. Add letters or symbols, not only numbers.';
  if (/^[a-zA-Z]+$/.test(password)) return 'Password is weak. Add numbers or symbols.';
  if (/^(password|password123|12345678|123456789|qwerty123|admin1234)$/i.test(password)) {
    return 'Password is weak. Avoid common passwords.';
  }

  const variety = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^a-zA-Z0-9]/.test(password)
  ].filter(Boolean).length;

  if (variety < 2) return 'Password is weak. Mix letters, numbers, or symbols.';
  return '';
}

async function assertSignupUnique(email, username) {
  const usernameKey = username.trim().toLowerCase();
  const existing = await User.findOne({
    $or: [
      { email },
      { usernameKey },
      { username: { $regex: `^${username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } }
    ]
  }).select('+usernameKey');
  if (existing?.email === email) {
    const err = new Error('email already exists');
    err.status = 409;
    err.publicMessage = err.message;
    throw err;
  }
  if (existing?.usernameKey === usernameKey || existing?.username?.toLowerCase() === usernameKey) {
    const err = new Error('username already exists');
    err.status = 409;
    err.publicMessage = err.message;
    throw err;
  }
}

function createOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

exports.requestSignupOtp = asyncHandler(async (req, res) => {
  const { username, email, password } = validateSignupInput(req.body);
  await assertSignupUnique(email, username);

  const otp = createOtp();
  const [passwordHash, otpHash] = await Promise.all([
    bcrypt.hash(password, 12),
    bcrypt.hash(otp, 12)
  ]);

  await sendSignupOtp(email, otp);

  await SignupOtp.findOneAndUpdate(
    { email },
    {
      email,
      username,
      passwordHash,
      otpHash,
      attempts: 0,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000)
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
  res.status(202).json({ message: 'Verification code sent to your email' });
});

exports.verifySignupOtp = asyncHandler(async (req, res) => {
  const email = assertText(req.body.email, 'Email').toLowerCase();
  const otp = assertText(req.body.otp, 'OTP');

  if (!validator.isEmail(email)) return res.status(400).json({ message: 'Invalid email address' });
  if (!/^\d{6}$/.test(otp)) return res.status(400).json({ message: 'Enter the 6-digit verification code' });

  const pending = await SignupOtp.findOne({ email });
  if (!pending || pending.expiresAt <= new Date()) {
    return res.status(400).json({ message: 'Verification code expired. Please request a new one.' });
  }
  if (pending.attempts >= 5) {
    await SignupOtp.deleteOne({ _id: pending._id });
    return res.status(429).json({ message: 'Too many incorrect attempts. Please request a new code.' });
  }

  const validOtp = await bcrypt.compare(otp, pending.otpHash);
  if (!validOtp) {
    pending.attempts += 1;
    await pending.save();
    return res.status(400).json({ message: 'Incorrect verification code' });
  }

  await assertSignupUnique(pending.email, pending.username);
  const user = await User.create({
    username: pending.username,
    email: pending.email,
    password: pending.passwordHash
  });
  await SignupOtp.deleteOne({ _id: pending._id });

  res.status(201).json({ token: signToken(user._id), user: user.toSafeJSON() });
});

exports.signup = asyncHandler(async (req, res) => {
  const { username, email, password } = validateSignupInput(req.body);
  await assertSignupUnique(email, username);

  const hashed = await bcrypt.hash(password, 12);
  const user = await User.create({ username, email, password: hashed });
  res.status(201).json({ token: signToken(user._id), user: user.toSafeJSON() });
});

exports.login = asyncHandler(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!validator.isEmail(email) || !password) {
    return res.status(400).json({ message: 'Invalid credentials' });
  }

  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(400).json({ message: 'Invalid credentials' });
  }

  res.json({ token: signToken(user._id), user: user.toSafeJSON() });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const currentPassword = assertText(req.body.currentPassword, 'Current password');
  const newPassword = assertText(req.body.newPassword, 'New password');
  const passwordIssue = getPasswordStrengthIssue(newPassword);

  if (passwordIssue) return res.status(400).json({ message: passwordIssue });
  if (currentPassword === newPassword) {
    return res.status(400).json({ message: 'New password must be different from your current password' });
  }

  const user = await User.findById(req.userId).select('+password');
  if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
    return res.status(400).json({ message: 'Current password is incorrect' });
  }

  user.password = await bcrypt.hash(newPassword, 12);
  await user.save();
  res.json({ message: 'Password changed successfully' });
});

exports.me = asyncHandler(async (req, res) => {
  res.json({ user: req.user.toSafeJSON() });
});

exports.logout = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(req.userId, { isOnline: false, lastSeen: new Date() });
  res.json({ message: 'Logged out' });
});
