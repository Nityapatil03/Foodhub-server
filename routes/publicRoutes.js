import express from 'express';
import {
    checkSeatAvailability,
    createPublicReservation,
    getPublicSiteData,
    getPublicTables,
    releasePublicTable,
    selectPublicTable,
    submitPublicReview,
    trackReservationByCode,
} from '../controllers/publicController.js';
import {
    modifyCustomerReservation,
    verifyAndGetManagedReservation,
} from '../controllers/reservationController.js';

const router = express.Router();

router.get('/site', getPublicSiteData);
router.get('/availability', checkSeatAvailability);
router.get('/tables', getPublicTables);
router.post('/tables/select', selectPublicTable);
router.post('/tables/release', releasePublicTable);
router.post('/reservations', createPublicReservation);
router.post('/reservations/manage/verify', verifyAndGetManagedReservation);
router.put('/reservations/:reservationId', modifyCustomerReservation);
router.get('/reservations/track/:reservationId', trackReservationByCode);
router.post('/reviews', submitPublicReview);

export default router;

