const express = require('express');
const auth = require('../middleware/auth');
const controller = require('../controllers/conversationController');

const router = express.Router();
router.get('/', auth, controller.listConversations);
router.post('/', auth, controller.startConversation);
router.get('/:id/messages', auth, controller.getMessages);
router.post('/:id/read', auth, controller.markRead);

module.exports = router;
