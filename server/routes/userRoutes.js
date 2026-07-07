const express = require('express');
const auth = require('../middleware/auth');
const controller = require('../controllers/userController');

const router = express.Router();
router.get('/', auth, controller.listUsers);

module.exports = router;
