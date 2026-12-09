import express from 'express';
import {
    createAdminReview,
    createGalleryItem,
    createNotification,
    createService,
    deleteGalleryItem,
    deleteNotification,
    deleteReview,
    deleteService,
    getAllGallery,
    getAllNotifications,
    getAllReviews,
    getAllServices,
    getSettings,
    markNotificationRead,
    toggleReviewApproval,
    updateService,
    updateSettings,
} from '../controllers/cmsController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protectAdmin } from '../middleware/authMiddleware.js';
import { uploadSingleImage } from '../middleware/uploadMiddleware.js';

const router = express.Router();

router.use(protectAdmin, adminOnly);

router.get('/settings', getSettings);
router.put('/settings', uploadSingleImage('logo'), updateSettings);

router.get('/services', getAllServices);
router.post('/services', createService);
router.put('/services/:id', updateService);
router.delete('/services/:id', deleteService);

router.get('/gallery', getAllGallery);
router.post('/gallery', uploadSingleImage('image'), createGalleryItem);
router.delete('/gallery/:id', deleteGalleryItem);

router.get('/reviews', getAllReviews);
router.post('/reviews', createAdminReview);
router.patch('/reviews/:id/approve', toggleReviewApproval);
router.delete('/reviews/:id', deleteReview);

router.get('/notifications', getAllNotifications);
router.post('/notifications', createNotification);
router.patch('/notifications/:id/read', markNotificationRead);
router.delete('/notifications/:id', deleteNotification);

export default router;

