import express from 'express';
import {
    addFood,
    deleteFood,
    getAdminMenu,
    getAllFood,
    getMenuItemById,
    toggleAvailability,
    updateFood,
} from '../controllers/foodController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protectAdmin } from '../middleware/authMiddleware.js';
import { uploadSingleImage } from '../middleware/uploadMiddleware.js';

const router = express.Router();

// Admin management & statistics
router.get('/admin', protectAdmin, adminOnly, getAdminMenu);

// Public menu endpoints (available items only)
router.get('/', getAllFood);
router.get('/:id', getMenuItemById);

// Admin CRUD endpoints
router.post('/', protectAdmin, adminOnly, uploadSingleImage('image'), addFood);
router.put('/:id', protectAdmin, adminOnly, uploadSingleImage('image'), updateFood);
router.delete('/:id', protectAdmin, adminOnly, deleteFood);
router.patch('/:id/availability', protectAdmin, adminOnly, toggleAvailability);

export default router;

