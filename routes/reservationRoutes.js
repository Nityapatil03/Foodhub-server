import express from 'express';
import {
    cancelReservation,
    createReservation,
    getAllReservations,
    getMyReservations,
    modifyCustomerReservation,
    updateReservationStatus,
} from '../controllers/reservationController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/', protect, createReservation);
router.get('/my-reservations', protect, getMyReservations);
router.put('/:id/cancel', protect, cancelReservation);
router.put('/:reservationId', modifyCustomerReservation);
router.get('/', protect, adminOnly, getAllReservations);
router.put('/:id/status', protect, adminOnly, updateReservationStatus);

export default router;

