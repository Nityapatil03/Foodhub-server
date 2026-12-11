import mongoose from 'mongoose';
import { deleteImage, uploadImage } from '../config/cloudinary.js';
import Category from '../models/Category.js';
import FoodItem from '../models/FoodItem.js';

const toSlug = (value) =>
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

export const getAllCategories = async (req, res) => {
    try {
        const includeInactive = req.query.includeInactive === 'true';
        const filter = includeInactive ? {} : { isActive: true };

        const [categories, counts] = await Promise.all([
            Category.find(filter).sort({ sortOrder: 1, name: 1 }).lean(),
            FoodItem.aggregate([
                {
                    $group: {
                        _id: { $toLower: '$category' },
                        totalItems: { $sum: 1 },
                        availableItems: {
                            $sum: { $cond: [{ $ne: ['$isAvailable', false] }, 1, 0] },
                        },
                    },
                },
            ]),
        ]);

        const countMap = new Map(counts.map((c) => [c._id, c]));
        const enriched = categories.map((cat) => {
            const match = countMap.get(cat.name.toLowerCase());
            return {
                ...cat,
                itemCount: match?.totalItems || 0,
                availableCount: match?.availableItems || 0,
            };
        });

        res.status(200).json(enriched);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createCategory = async (req, res) => {
    try {
        const { name, description, imageUrl, isActive, sortOrder } = req.body || {};
        const trimmedName = typeof name === 'string' ? name.trim() : '';

        if (!trimmedName) {
            return res.status(400).json({ message: 'Category name is required' });
        }

        const slug = toSlug(trimmedName);
        if (!slug) {
            return res.status(400).json({ message: 'Category name must contain letters or numbers' });
        }

        const existing = await Category.findOne({
            $or: [
                { slug },
                { name: { $regex: `^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
            ],
        });
        if (existing) {
            return res.status(409).json({ message: `Category "${existing.name}" already exists` });
        }

        let finalImageUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
        let imagePublicId = '';

        if (req.file) {
            const uploaded = await uploadImage(req.file.path, 'foodhub/categories');
            finalImageUrl = uploaded.url;
            imagePublicId = uploaded.publicId;
        }

        const category = await Category.create({
            name: trimmedName,
            slug,
            description: typeof description === 'string' ? description.trim() : '',
            imageUrl: finalImageUrl,
            imagePublicId,
            isActive: isActive !== undefined ? Boolean(isActive) : true,
            sortOrder: Number.isFinite(Number(sortOrder)) ? Number(sortOrder) : 0,
        });

        req.io?.emit('categoryUpdated', category);
        req.io?.emit('menuChanged');
        res.status(201).json({ ...category.toObject(), itemCount: 0, availableCount: 0 });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateCategory = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid category ID' });
        }

        const category = await Category.findById(req.params.id);
        if (!category) {
            return res.status(404).json({ message: 'Category not found' });
        }

        const previousName = category.name;
        const { name, description, imageUrl, removeImage, isActive, sortOrder } = req.body || {};

        if (name !== undefined) {
            const trimmedName = typeof name === 'string' ? name.trim() : '';
            if (!trimmedName) {
                return res.status(400).json({ message: 'Category name cannot be empty' });
            }
            const nextSlug = toSlug(trimmedName);
            if (!nextSlug) {
                return res.status(400).json({ message: 'Category name must contain letters or numbers' });
            }

            const duplicate = await Category.findOne({
                _id: { $ne: category._id },
                $or: [
                    { slug: nextSlug },
                    { name: { $regex: `^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
                ],
            });
            if (duplicate) {
                return res.status(409).json({ message: `Category "${duplicate.name}" already exists` });
            }

            category.name = trimmedName;
            category.slug = nextSlug;
        }

        if (description !== undefined) {
            category.description = typeof description === 'string' ? description.trim() : '';
        }
        if (isActive !== undefined) {
            category.isActive = isActive === true || isActive === 'true';
        }
        if (sortOrder !== undefined) {
            const parsedOrder = Number(sortOrder);
            if (!Number.isFinite(parsedOrder)) {
                return res.status(400).json({ message: 'sortOrder must be a number' });
            }
            category.sortOrder = parsedOrder;
        }

        if (req.file) {
            const uploaded = await uploadImage(req.file.path, 'foodhub/categories');
            if (category.imagePublicId) {
                await deleteImage(category.imagePublicId).catch(() => {});
            }
            category.imageUrl = uploaded.url;
            category.imagePublicId = uploaded.publicId;
        } else if (removeImage === true || removeImage === 'true') {
            if (category.imagePublicId) {
                await deleteImage(category.imagePublicId).catch(() => {});
            }
            category.imageUrl = '';
            category.imagePublicId = '';
        } else if (imageUrl !== undefined) {
            category.imageUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
        }

        const updated = await category.save();

        if (previousName !== updated.name) {
            await FoodItem.updateMany(
                { $or: [{ categoryId: updated._id }, { category: previousName }] },
                { $set: { category: updated.name, categoryId: updated._id } }
            );
        }

        req.io?.emit('categoryUpdated', updated);
        req.io?.emit('menuChanged');
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteCategory = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid category ID' });
        }

        const category = await Category.findById(req.params.id);
        if (!category) {
            return res.status(404).json({ message: 'Category not found' });
        }

        const linkedCount = await FoodItem.countDocuments({
            $or: [
                { categoryId: category._id },
                { category: { $regex: `^${category.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
            ],
        });

        if (linkedCount > 0) {
            return res.status(400).json({
                message: `Cannot delete "${category.name}" because ${linkedCount} dish(es) belong to it. Move or delete those dishes first.`,
            });
        }

        if (category.imagePublicId) {
            await deleteImage(category.imagePublicId).catch(() => {});
        }
        await Category.findByIdAndDelete(category._id);
        req.io?.emit('categoryUpdated', { deletedId: req.params.id });
        req.io?.emit('menuChanged');
        res.status(200).json({ message: 'Category deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
