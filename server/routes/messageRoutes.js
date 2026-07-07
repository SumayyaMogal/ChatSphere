const express = require('express');
const auth = require('../middleware/auth');
const upload = require('../middleware/upload');
const controller = require('../controllers/messageController');

const router = express.Router();
router.post('/upload', auth, upload.single('file'), controller.upload);

module.exports = router;
