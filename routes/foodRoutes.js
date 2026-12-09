import express from 'express';
import {
    addFood,
    deleteFood,
    getAllFood,
    toggleAvailability,
    updateFood,
} from '../controllers/foodController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protect } from '../middleware/authMiddleware.js';
import { uploadSingleImage } from '../middleware/uploadMiddleware.js';

const router = express.Router();

router.get('/', getAllFood);
router.post('/add', protect, adminOnly, uploadSingleImage('image'), addFood);
router.put('/toggle/:id', protect, adminOnly, toggleAvailability);
router.put('/:id', protect, adminOnly, uploadSingleImage('image'), updateFood);
router.delete('/:id', protect, adminOnly, deleteFood);

export default router;

