import express from 'express';
import {
    approveReservation,
    deleteReservation,
    editReservation,
    getAllReservations,
    notifyReservationCustomer,
    rejectReservation,
    updateReservationStatus,
} from '../controllers/reservationController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protectAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protectAdmin, adminOnly);

router.get('/', getAllReservations);
router.put('/:id', editReservation);
router.patch('/:id/approve', approveReservation);
router.patch('/:id/reject', rejectReservation);
router.patch('/:id/cancel', (req, res) => {
    req.body = { ...(req.body || {}), status: 'Cancelled' };
    return updateReservationStatus(req, res);
});
router.patch('/:id/status', updateReservationStatus);
router.post('/:id/notify', notifyReservationCustomer);
router.delete('/:id', deleteReservation);

export default router;

