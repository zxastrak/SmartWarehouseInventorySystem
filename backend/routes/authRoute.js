const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const authMiddleware = require('../middlewares/authMiddleware');
const { loginLimiter } = require('../middlewares/rateLimiter');

router.post('/register', authMiddleware.verifyToken, authMiddleware.authorizeRole('manager'), authController.register);
router.post('/login', loginLimiter, authController.login);
router.post('/reset-password', loginLimiter, authController.resetPassword);
router.post('/forgot-password-link', loginLimiter, authController.sendManagerResetLink);
router.post('/reset-password-token', loginLimiter, authController.resetPasswordWithToken);
router.post('/send-otp', loginLimiter, authController.sendOtp);
router.post('/verify-otp', loginLimiter, authController.verifyOtp);
router.post('/register-manager', loginLimiter, authController.registerManager);
router.post('/change-password', authMiddleware.verifyToken, authController.changePassword);

module.exports = router;
