const express = require('express');
const router = express.Router();
const staffConfigController = require('../controllers/staffConfigController');
const authMiddleware = require('../middlewares/authMiddleware');

const auth = authMiddleware.verifyToken;
const managerOnly = [authMiddleware.verifyToken, authMiddleware.authorizeRole('manager')];

router.get('/roles', auth, staffConfigController.getRoles);
router.post('/roles', ...managerOnly, staffConfigController.createRole);
router.put('/roles/:id', ...managerOnly, staffConfigController.updateRole);
router.delete('/roles/:id', ...managerOnly, staffConfigController.deleteRole);

router.get('/teams', auth, staffConfigController.getTeams);
router.post('/teams', ...managerOnly, staffConfigController.createTeam);
router.put('/teams/:id', ...managerOnly, staffConfigController.updateTeam);
router.delete('/teams/:id', ...managerOnly, staffConfigController.deleteTeam);

router.get('/shift-packages', auth, staffConfigController.getShiftPackages);
router.post('/shift-packages', ...managerOnly, staffConfigController.createShiftPackage);
router.put('/shift-packages/:id', ...managerOnly, staffConfigController.updateShiftPackage);
router.delete('/shift-packages/:id', ...managerOnly, staffConfigController.deleteShiftPackage);

module.exports = router;
