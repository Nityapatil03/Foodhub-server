import express from 'express';
import {
    addFood,
    deleteFood,
    getAllFood,
    toggleAvailability,
    updateFood,
} from '../controllers/foodController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protectAdmin } from '../middleware/authMiddleware.js';
import { uploadSingleImage } from '../middleware/uploadMiddleware.js';

const router = express.Router();

router.get('/', getAllFood);
router.post('/add', protectAdmin, adminOnly, uploadSingleImage('image'), addFood);
router.put('/toggle/:id', protectAdmin, adminOnly, toggleAvailability);
router.put('/:id', protectAdmin, adminOnly, uploadSingleImage('image'), updateFood);
router.delete('/:id', protectAdmin, adminOnly, deleteFood);

export default router;

