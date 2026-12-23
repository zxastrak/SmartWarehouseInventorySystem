const express = require('express');
const router = express.Router();
const settingsController = require('../controllers/settingsController');
const authMiddleware = require('../middlewares/authMiddleware');

router.get('/', authMiddleware.verifyToken, settingsController.get);
router.put('/', authMiddleware.verifyToken, authMiddleware.authorizeRole('manager'), settingsController.update);

module.exports = router;
