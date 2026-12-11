const express = require('express');
const inboundController = require('../controllers/inboundController');
const authMiddleware = require('../middlewares/authMiddleware');

const router = express.Router();

router.use(authMiddleware.verifyToken);

router.get('/', inboundController.getAll);
router.get('/:id', inboundController.getById);
router.post('/', authMiddleware.authorizeRole('manager'), inboundController.create);
router.put('/:id', authMiddleware.authorizeRole('manager'), inboundController.update);
router.put('/:id/item-staff', authMiddleware.authorizeRole('manager'), inboundController.updateItemStaff);
router.put('/:id/status', inboundController.updateStatus);
router.post('/:id/inspect', inboundController.inspect);
router.put('/:id/inspect', inboundController.inspect);
router.post('/:id/receive', authMiddleware.authorizeRole('manager'), inboundController.completeReceiving);
router.delete('/:id', authMiddleware.authorizeRole('manager'), inboundController.remove);

module.exports = router;
