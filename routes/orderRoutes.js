import express from 'express';
import {
    cancelOrder,
    getAllOrders,
    getLiveTokenBoard,
    getMyOrders,
    getOrderByToken,
    placeOrder,
    updateOrderStatus,
    updateOrderStatusByToken,
} from '../controllers/orderController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/tokens/live', getLiveTokenBoard);
router.post('/', protect, placeOrder);
router.get('/my-orders', protect, getMyOrders);
router.get('/token/:tokenNumber', protect, getOrderByToken);
router.put('/:id/cancel', protect, cancelOrder);
router.get('/', protect, adminOnly, getAllOrders);
router.put('/token/:tokenNumber/status', protect, adminOnly, updateOrderStatusByToken);
router.put('/:id/status', protect, adminOnly, updateOrderStatus);

export default router;
