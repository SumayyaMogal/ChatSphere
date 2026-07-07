const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');

exports.listUsers = asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim();
  const query = { _id: { $ne: req.userId } };

  if (search) {
    query.$or = [
      { username: { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } }
    ];
  }

  const users = await User.find(query)
    .select('username email avatar isOnline lastSeen')
    .sort({ isOnline: -1, username: 1 })
    .limit(50);
  res.json({ users });
});
