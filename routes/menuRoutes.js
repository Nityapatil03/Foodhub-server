import express from 'express';
import {
    addFood,
    deleteFood,
    getAdminMenu,
    getAllFood,
    getMenuItemById,
    toggleAvailability,
    updateFood,
    updateMenuImages,
} from '../controllers/foodController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protectAdmin } from '../middleware/authMiddleware.js';
import { uploadMenuImages } from '../middleware/uploadMiddleware.js';

const router = express.Router();

// Admin management & statistics
router.get('/admin', protectAdmin, adminOnly, getAdminMenu);

// Public menu endpoints (available items only)
router.get('/', getAllFood);
router.get('/:id', getMenuItemById);

// Admin CRUD & image management endpoints
router.post('/', protectAdmin, adminOnly, uploadMenuImages, addFood);
router.put('/:id', protectAdmin, adminOnly, uploadMenuImages, updateFood);
router.patch('/:id/images', protectAdmin, adminOnly, uploadMenuImages, updateMenuImages);
router.patch('/:id/availability', protectAdmin, adminOnly, toggleAvailability);
router.delete('/:id', protectAdmin, adminOnly, deleteFood);

export default router;
