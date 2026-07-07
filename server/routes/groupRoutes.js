const express = require('express');
const auth = require('../middleware/auth');
const controller = require('../controllers/groupController');

const router = express.Router();
router.get('/', auth, controller.listGroups);
router.post('/', auth, controller.createGroup);
router.post('/:id/members', auth, controller.addMember);
router.delete('/:id/members', auth, controller.removeMember);
router.post('/:id/leave', auth, controller.leaveGroup);
router.get('/:id/messages', auth, controller.getMessages);
router.post('/:id/read', auth, controller.markRead);

module.exports = router;
