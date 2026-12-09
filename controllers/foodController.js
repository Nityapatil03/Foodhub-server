import mongoose from 'mongoose';
import { deleteImage, uploadImage } from '../config/cloudinary.js';
import FoodItem from '../models/FoodItem.js';

const parseBooleanInput = (value) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true') return true;
        if (normalized === 'false') return false;
    }
    return undefined;
};

export const getAllFood = async (req, res) => {
    try {
        const filter = {};
        if (req.query.category) filter.category = String(req.query.category).trim();
        if (req.query.isVeg !== undefined) {
            const parsedVeg = parseBooleanInput(req.query.isVeg);
            if (parsedVeg === undefined) {
                return res.status(400).json({ message: 'isVeg query must be true or false' });
            }
            filter.isVeg = parsedVeg;
        }
        if (req.query.available !== undefined) {
            const parsedAvail = parseBooleanInput(req.query.available);
            if (parsedAvail === undefined) {
                return res.status(400).json({ message: 'available query must be true or false' });
            }
            filter.isAvailable = parsedAvail;
        }

        const foods = await FoodItem.find(filter).sort({ createdAt: -1 });
        res.status(200).json(foods);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const addFood = async (req, res) => {
    try {
        const { name, description, price, category, isVeg, imageUrl } = req.body || {};
        const trimmedName = typeof name === 'string' ? name.trim() : '';
        const trimmedCategory = typeof category === 'string' ? category.trim() : '';
        const numericPrice = Number(price);

        if (!trimmedName || !trimmedCategory || price === undefined || price === null || price === '') {
            return res.status(400).json({ message: 'Name, price, and category are required' });
        }
        if (!Number.isFinite(numericPrice) || numericPrice < 0) {
            return res.status(400).json({ message: 'Price must be a valid non-negative number' });
        }

        let finalImageUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
        let imagePublicId = '';

        if (req.file) {
            const uploaded = await uploadImage(req.file.path, 'foodhub/menu');
            finalImageUrl = uploaded.url;
            imagePublicId = uploaded.publicId;
        }

        if (!finalImageUrl) {
            return res.status(400).json({ message: 'Either an image file or imageUrl is required' });
        }

        const parsedVeg = parseBooleanInput(isVeg);
        const newFood = await FoodItem.create({
            name: trimmedName,
            description: typeof description === 'string' ? description.trim() : '',
            price: numericPrice,
            category: trimmedCategory,
            isVeg: parsedVeg !== undefined ? parsedVeg : true,
            imageUrl: finalImageUrl,
            imagePublicId,
        });

        req.io?.emit('foodAdded', newFood);
        res.status(201).json(newFood);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const updateFood = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid food item ID' });
        }

        const food = await FoodItem.findById(req.params.id);
        if (!food) return res.status(404).json({ message: 'Food item not found' });

        const { name, description, price, category, isVeg, isAvailable, imageUrl } = req.body || {};
        if (name !== undefined) {
            if (typeof name !== 'string' || !name.trim()) {
                return res.status(400).json({ message: 'Name must be a non-empty string' });
            }
            food.name = name.trim();
        }
        if (description !== undefined) {
            food.description = typeof description === 'string' ? description.trim() : '';
        }
        if (price !== undefined) {
            const numericPrice = Number(price);
            if (!Number.isFinite(numericPrice) || numericPrice < 0) {
                return res.status(400).json({ message: 'Price must be a valid non-negative number' });
            }
            food.price = numericPrice;
        }
        if (category !== undefined) {
            if (typeof category !== 'string' || !category.trim()) {
                return res.status(400).json({ message: 'Category must be a non-empty string' });
            }
            food.category = category.trim();
        }
        if (isVeg !== undefined) {
            const parsedVeg = parseBooleanInput(isVeg);
            if (parsedVeg === undefined) return res.status(400).json({ message: 'isVeg must be true or false' });
            food.isVeg = parsedVeg;
        }
        if (isAvailable !== undefined) {
            const parsedAvail = parseBooleanInput(isAvailable);
            if (parsedAvail === undefined) {
                return res.status(400).json({ message: 'isAvailable must be true or false' });
            }
            food.isAvailable = parsedAvail;
        }

        if (req.file) {
            const uploaded = await uploadImage(req.file.path, 'foodhub/menu');
            const previousPublicId = food.imagePublicId;
            food.imageUrl = uploaded.url;
            food.imagePublicId = uploaded.publicId;
            if (previousPublicId) await deleteImage(previousPublicId).catch(() => {});
        } else if (imageUrl !== undefined) {
            if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
                return res.status(400).json({ message: 'imageUrl must be a non-empty string' });
            }
            food.imageUrl = imageUrl.trim();
        }

        const updatedFood = await food.save();
        req.io?.emit('menuUpdated', updatedFood);
        res.status(200).json(updatedFood);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const toggleAvailability = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid food item ID' });
        }
        const food = await FoodItem.findById(req.params.id);
        if (!food) return res.status(404).json({ message: 'Food item not found' });

        food.isAvailable = !food.isAvailable;
        await food.save();
        req.io?.emit('menuUpdated', food);
        res.status(200).json(food);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteFood = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid food item ID' });
        }
        const deletedFood = await FoodItem.findByIdAndDelete(req.params.id);
        if (!deletedFood) return res.status(404).json({ message: 'Food item not found' });

        if (deletedFood.imagePublicId) await deleteImage(deletedFood.imagePublicId).catch(() => {});
        req.io?.emit('foodDeleted', req.params.id);
        res.status(200).json({ message: 'Food item deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

