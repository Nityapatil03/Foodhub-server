import express from 'express';
import { getDashboardStats } from '../controllers/dashboardController.js';
import { getAllCustomers } from '../controllers/reservationController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protectAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protectAdmin, adminOnly);

router.get('/stats', getDashboardStats);
router.get('/customers', getAllCustomers);

export default router;

