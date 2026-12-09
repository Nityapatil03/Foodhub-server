import express from 'express';
import {
    createSeat,
    createTimeSlot,
    deleteSeat,
    deleteTimeSlot,
    getAdminTablesStatus,
    getAllSeats,
    getAllTimeSlots,
    getDateSlotAvailabilityOverview,
    toggleSeatAvailability,
    updateSeat,
    updateTablePositions,
    updateTimeSlot,
    updateTotalSeatingCapacity,
} from '../controllers/seatController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protectAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protectAdmin, adminOnly);

router.get('/seats', getAllSeats);
router.get('/seats/tables-status', getAdminTablesStatus);
router.get('/seats/availability', getDateSlotAvailabilityOverview);
router.put('/seats/capacity', updateTotalSeatingCapacity);
router.put('/seats/positions', updateTablePositions);
router.post('/seats', createSeat);
router.put('/seats/:id', updateSeat);
router.patch('/seats/:id/availability', toggleSeatAvailability);
router.delete('/seats/:id', deleteSeat);

router.get('/timeslots', getAllTimeSlots);
router.post('/timeslots', createTimeSlot);
router.put('/timeslots/:id', updateTimeSlot);
router.delete('/timeslots/:id', deleteTimeSlot);

export default router;

