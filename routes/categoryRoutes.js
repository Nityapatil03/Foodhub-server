import express from 'express';
import {
    createCategory,
    deleteCategory,
    getAllCategories,
    updateCategory,
} from '../controllers/categoryController.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { protectAdmin } from '../middleware/authMiddleware.js';
import { uploadSingleImage } from '../middleware/uploadMiddleware.js';

const router = express.Router();

router.get('/', getAllCategories);
router.post('/', protectAdmin, adminOnly, uploadSingleImage('image'), createCategory);
router.put('/:id', protectAdmin, adminOnly, uploadSingleImage('image'), updateCategory);
router.delete('/:id', protectAdmin, adminOnly, deleteCategory);

export default router;
