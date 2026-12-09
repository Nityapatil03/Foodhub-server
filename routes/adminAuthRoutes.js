import express from 'express';
import { getAdminMe, loginAdmin, logoutAdmin } from '../controllers/adminAuthController.js';
import { protectAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/login', loginAdmin);
router.get('/me', protectAdmin, getAdminMe);
router.post('/logout', protectAdmin, logoutAdmin);

export default router;

