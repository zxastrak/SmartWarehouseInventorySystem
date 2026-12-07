const express = require('express');
const router = express.Router();
const buyerController = require('../controllers/buyerController');
const authMiddleware = require('../middlewares/authMiddleware');

router.get('/', authMiddleware.verifyToken, buyerController.getAll);
router.get('/:id', authMiddleware.verifyToken, buyerController.getById);

router.post('/', authMiddleware.verifyToken, authMiddleware.authorizeRole('manager'), buyerController.create);
router.put('/:id', authMiddleware.verifyToken, authMiddleware.authorizeRole('manager'), buyerController.update);
router.delete('/:id', authMiddleware.verifyToken, authMiddleware.authorizeRole('manager'), buyerController.remove);

module.exports = router;
