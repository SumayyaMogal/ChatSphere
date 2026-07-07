const express = require('express');
const rateLimit = require('express-rate-limit');
const auth = require('../middleware/auth');
const controller = require('../controllers/authController');

const router = express.Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: true, legacyHeaders: false });

router.post('/signup', authLimiter, controller.requestSignupOtp);
router.post('/signup/request-otp', authLimiter, controller.requestSignupOtp);
router.post('/signup/verify', authLimiter, controller.verifySignupOtp);
router.post('/login', authLimiter, controller.login);
router.get('/me', auth, controller.me);
router.post('/change-password', auth, controller.changePassword);
router.post('/logout', auth, controller.logout);

module.exports = router;
