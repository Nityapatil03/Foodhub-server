import mongoose from 'mongoose';
import { deleteImage, uploadImage } from '../config/cloudinary.js';
import Category from '../models/Category.js';
import FoodItem from '../models/FoodItem.js';

const VALID_SPICE_LEVELS = ['Mild', 'Medium', 'Hot'];

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toSlug = (value) =>
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

const parseBooleanInput = (value) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true' || normalized === 'yes' || normalized === '1') return true;
        if (normalized === 'false' || normalized === 'no' || normalized === '0') return false;
    }
    return undefined;
};

const parseIngredientsInput = (value) => {
    if (Array.isArray(value)) {
        return value.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof value === 'string') {
        return value
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
    }
    return undefined;
};

const parseJsonArrayInput = (value) => {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string' && value.trim()) {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : null;
        } catch {
            return null;
        }
    }
    return null;
};

const resolveCategoryDoc = async ({ categoryId, category }) => {
    if (categoryId && mongoose.Types.ObjectId.isValid(String(categoryId))) {
        const byId = await Category.findById(categoryId);
        if (byId) return byId;
    }

    const trimmedCategory = typeof category === 'string' ? category.trim() : '';
    if (!trimmedCategory) return null;

    const slug = toSlug(trimmedCategory);
    let existing = await Category.findOne({
        $or: [
            { slug },
            { name: { $regex: `^${escapeRegex(trimmedCategory)}$`, $options: 'i' } },
        ],
    });

    if (!existing && slug) {
        existing = await Category.create({
            name: trimmedCategory,
            slug,
            isActive: true,
        });
    }

    return existing;
};

const buildMenuFilter = (query, { forceAvailableOnly = false } = {}) => {
    const filter = {};
    const conditions = [];

    if (forceAvailableOnly) {
        filter.isAvailable = { $ne: false };
    } else if (query.available !== undefined && query.available !== 'all') {
        const parsedAvail = parseBooleanInput(query.available);
        if (parsedAvail === undefined) {
            return { error: 'available query must be true or false' };
        }
        filter.isAvailable = parsedAvail ? { $ne: false } : false;
    }

    if (query.category && query.category !== 'All') {
        filter.category = { $regex: `^${escapeRegex(String(query.category).trim())}$`, $options: 'i' };
    }

    if (query.isVeg !== undefined && query.isVeg !== 'all') {
        const parsedVeg = parseBooleanInput(query.isVeg);
        if (parsedVeg === undefined) {
            return { error: 'isVeg query must be true or false' };
        }
        filter.isVeg = parsedVeg;
    }

    if (query.featured !== undefined) {
        const parsedFeatured = parseBooleanInput(query.featured);
        if (parsedFeatured === undefined) {
            return { error: 'featured query must be true or false' };
        }
        filter.isFeatured = parsedFeatured;
    }

    if (query.bestseller !== undefined) {
        const parsedBest = parseBooleanInput(query.bestseller);
        if (parsedBest === undefined) {
            return { error: 'bestseller query must be true or false' };
        }
        filter.isBestseller = parsedBest;
    }

    if (query.search && String(query.search).trim()) {
        const regex = new RegExp(escapeRegex(String(query.search).trim()), 'i');
        conditions.push({
            $or: [
                { name: regex },
                { shortDescription: regex },
                { description: regex },
                { category: regex },
            ],
        });
    }

    if (conditions.length > 0) {
        filter.$and = conditions;
    }

    return { filter };
};

const resolveSortOption = (sortQuery) => {
    switch (sortQuery) {
        case 'price_asc':
            return { price: 1, createdAt: -1 };
        case 'price_desc':
            return { price: -1, createdAt: -1 };
        case 'name_asc':
            return { name: 1 };
        default:
            return { createdAt: -1 };
    }
};

const extractUploadedFiles = (req) => {
    const mainFile = req.file || req.files?.image?.[0] || null;
    const extraFiles = Array.isArray(req.files?.additionalImages) ? req.files.additionalImages : [];
    return { mainFile, extraFiles };
};

export const getAllFood = async (req, res) => {
    try {
        const { filter, error } = buildMenuFilter(req.query, { forceAvailableOnly: true });
        if (error) return res.status(400).json({ message: error });

        const sortOption = resolveSortOption(req.query.sort);
        const foods = await FoodItem.find(filter)
            .populate('categoryId', 'name slug imageUrl')
            .sort(sortOption);

        res.status(200).json(foods);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAdminMenu = async (req, res) => {
    try {
        const { filter, error } = buildMenuFilter(req.query, { forceAvailableOnly: false });
        if (error) return res.status(400).json({ message: error });

        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
        const skip = (page - 1) * limit;
        const sortOption = resolveSortOption(req.query.sort);

        const [
            items,
            filteredTotal,
            totalDishes,
            availableDishes,
            unavailableDishes,
            featuredDishes,
            vegItems,
            nonVegItems,
            totalCategories,
        ] = await Promise.all([
            FoodItem.find(filter)
                .populate('categoryId', 'name slug imageUrl')
                .sort(sortOption)
                .skip(skip)
                .limit(limit),
            FoodItem.countDocuments(filter),
            FoodItem.countDocuments(),
            FoodItem.countDocuments({ isAvailable: { $ne: false } }),
            FoodItem.countDocuments({ isAvailable: false }),
            FoodItem.countDocuments({ isFeatured: true }),
            FoodItem.countDocuments({ isVeg: { $ne: false } }),
            FoodItem.countDocuments({ isVeg: false }),
            Category.countDocuments(),
        ]);

        res.status(200).json({
            items,
            stats: {
                totalDishes,
                availableDishes,
                unavailableDishes,
                totalCategories,
                featuredDishes,
                totalItems: totalDishes,
                availableItems: availableDishes,
                unavailableItems: unavailableDishes,
                vegItems,
                nonVegItems,
            },
            pagination: {
                page,
                limit,
                total: filteredTotal,
                totalPages: Math.max(1, Math.ceil(filteredTotal / limit)),
            },
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getMenuItemById = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid menu item ID' });
        }

        const item = await FoodItem.findById(req.params.id).populate('categoryId', 'name slug imageUrl');
        if (!item || item.isAvailable === false) {
            return res.status(404).json({ message: 'Menu item not found' });
        }

        res.status(200).json(item);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const addFood = async (req, res) => {
    try {
        const {
            name,
            shortDescription,
            fullDescription,
            description,
            price,
            discountedPrice,
            category,
            categoryId,
            isVeg,
            preparationTime,
            spiceLevel,
            ingredients,
            isBestseller,
            isFeatured,
            isAvailable,
            imageUrl,
            additionalImageUrls,
        } = req.body || {};

        const trimmedName = typeof name === 'string' ? name.trim() : '';
        const numericPrice = Number(price);

        if (!trimmedName || price === undefined || price === null || price === '') {
            return res.status(400).json({ message: 'Dish name and price are required' });
        }
        if (!Number.isFinite(numericPrice) || numericPrice < 0) {
            return res.status(400).json({ message: 'Price must be a valid non-negative number' });
        }

        let parsedDiscount = null;
        if (discountedPrice !== undefined && discountedPrice !== null && discountedPrice !== '') {
            parsedDiscount = Number(discountedPrice);
            if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0) {
                return res.status(400).json({ message: 'Discount price must be a non-negative number' });
            }
            if (parsedDiscount > numericPrice) {
                return res.status(400).json({ message: 'Discount price cannot exceed regular price' });
            }
        }

        const categoryDoc = await resolveCategoryDoc({ categoryId, category });
        const resolvedCategoryName = categoryDoc?.name || (typeof category === 'string' ? category.trim() : '');
        if (!resolvedCategoryName) {
            return res.status(400).json({ message: 'Category is required' });
        }

        const duplicateDish = await FoodItem.findOne({
            name: { $regex: `^${escapeRegex(trimmedName)}$`, $options: 'i' },
            category: { $regex: `^${escapeRegex(resolvedCategoryName)}$`, $options: 'i' },
        });
        if (duplicateDish) {
            return res.status(409).json({
                message: `"${trimmedName}" already exists in category "${resolvedCategoryName}"`,
            });
        }

        const { mainFile, extraFiles } = extractUploadedFiles(req);

        let finalImageUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
        let imagePublicId = '';

        if (mainFile) {
            const uploaded = await uploadImage(mainFile.path, 'foodhub/menu');
            finalImageUrl = uploaded.url;
            imagePublicId = uploaded.publicId;
        }

        if (!finalImageUrl) {
            return res.status(400).json({ message: 'Main food image is required' });
        }

        const additionalImages = [];
        for (const extraFile of extraFiles) {
            const uploaded = await uploadImage(extraFile.path, 'foodhub/menu/gallery');
            additionalImages.push({ url: uploaded.url, publicId: uploaded.publicId });
        }

        const extraUrlList = parseJsonArrayInput(additionalImageUrls) || [];
        for (const extraUrl of extraUrlList) {
            if (typeof extraUrl === 'string' && extraUrl.trim()) {
                additionalImages.push({ url: extraUrl.trim(), publicId: '' });
            }
        }

        const resolvedSpice = typeof spiceLevel === 'string' && spiceLevel.trim() ? spiceLevel.trim() : 'Medium';
        if (!VALID_SPICE_LEVELS.includes(resolvedSpice)) {
            return res.status(400).json({
                message: `Spice level must be one of: ${VALID_SPICE_LEVELS.join(', ')}`,
            });
        }

        const shortDescText =
            typeof shortDescription === 'string' && shortDescription.trim()
                ? shortDescription.trim()
                : typeof description === 'string'
                  ? description.trim()
                  : '';
        const fullDescText =
            typeof fullDescription === 'string' && fullDescription.trim()
                ? fullDescription.trim()
                : shortDescText;

        const parsedVeg = parseBooleanInput(isVeg);
        const parsedBest = parseBooleanInput(isBestseller);
        const parsedFeatured = parseBooleanInput(isFeatured);
        const parsedAvail = parseBooleanInput(isAvailable);
        const parsedIngredients = parseIngredientsInput(ingredients) || [];

        const newFood = await FoodItem.create({
            name: trimmedName,
            shortDescription: shortDescText,
            fullDescription: fullDescText,
            description: shortDescText || fullDescText,
            price: numericPrice,
            discountedPrice: parsedDiscount,
            category: resolvedCategoryName,
            categoryId: categoryDoc?._id || null,
            isVeg: parsedVeg !== undefined ? parsedVeg : true,
            preparationTime:
                typeof preparationTime === 'string' && preparationTime.trim()
                    ? preparationTime.trim()
                    : '15-20 mins',
            spiceLevel: resolvedSpice,
            ingredients: parsedIngredients,
            isBestseller: parsedBest !== undefined ? parsedBest : false,
            isFeatured: parsedFeatured !== undefined ? parsedFeatured : false,
            isAvailable: parsedAvail !== undefined ? parsedAvail : true,
            imageUrl: finalImageUrl,
            imagePublicId,
            additionalImages,
        });

        req.io?.emit('foodAdded', newFood);
        req.io?.emit('menuChanged', newFood);
        res.status(201).json(newFood);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const updateFood = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid menu item ID' });
        }

        const food = await FoodItem.findById(req.params.id);
        if (!food) return res.status(404).json({ message: 'Menu item not found' });

        const {
            name,
            shortDescription,
            fullDescription,
            description,
            price,
            discountedPrice,
            category,
            categoryId,
            isVeg,
            preparationTime,
            spiceLevel,
            ingredients,
            isBestseller,
            isFeatured,
            isAvailable,
            imageUrl,
            retainedAdditionalUrls,
            additionalImageUrls,
        } = req.body || {};

        if (name !== undefined) {
            if (typeof name !== 'string' || !name.trim()) {
                return res.status(400).json({ message: 'Dish name must be a non-empty string' });
            }
            food.name = name.trim();
        }

        if (categoryId !== undefined || category !== undefined) {
            const categoryDoc = await resolveCategoryDoc({ categoryId, category });
            if (!categoryDoc) {
                return res.status(400).json({ message: 'Valid category is required' });
            }
            food.category = categoryDoc.name;
            food.categoryId = categoryDoc._id;
        }

        const duplicateDish = await FoodItem.findOne({
            _id: { $ne: food._id },
            name: { $regex: `^${escapeRegex(food.name)}$`, $options: 'i' },
            category: { $regex: `^${escapeRegex(food.category)}$`, $options: 'i' },
        });
        if (duplicateDish) {
            return res.status(409).json({
                message: `"${food.name}" already exists in category "${food.category}"`,
            });
        }

        if (price !== undefined) {
            const numericPrice = Number(price);
            if (!Number.isFinite(numericPrice) || numericPrice < 0) {
                return res.status(400).json({ message: 'Price must be a valid non-negative number' });
            }
            food.price = numericPrice;
        }

        if (discountedPrice !== undefined) {
            if (discountedPrice === null || discountedPrice === '') {
                food.discountedPrice = null;
            } else {
                const parsedDiscount = Number(discountedPrice);
                if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0) {
                    return res.status(400).json({ message: 'Discount price must be a non-negative number' });
                }
                if (parsedDiscount > food.price) {
                    return res.status(400).json({ message: 'Discount price cannot exceed regular price' });
                }
                food.discountedPrice = parsedDiscount;
            }
        }

        if (shortDescription !== undefined) {
            food.shortDescription = typeof shortDescription === 'string' ? shortDescription.trim() : '';
        }
        if (fullDescription !== undefined) {
            food.fullDescription = typeof fullDescription === 'string' ? fullDescription.trim() : '';
        }
        if (description !== undefined && shortDescription === undefined) {
            food.shortDescription = typeof description === 'string' ? description.trim() : '';
        }
        food.description = food.shortDescription || food.fullDescription || food.description;

        if (isVeg !== undefined) {
            const parsedVeg = parseBooleanInput(isVeg);
            if (parsedVeg === undefined) return res.status(400).json({ message: 'isVeg must be true or false' });
            food.isVeg = parsedVeg;
        }
        if (isBestseller !== undefined) {
            const parsedBest = parseBooleanInput(isBestseller);
            if (parsedBest === undefined) {
                return res.status(400).json({ message: 'isBestseller must be true or false' });
            }
            food.isBestseller = parsedBest;
        }
        if (isFeatured !== undefined) {
            const parsedFeatured = parseBooleanInput(isFeatured);
            if (parsedFeatured === undefined) {
                return res.status(400).json({ message: 'isFeatured must be true or false' });
            }
            food.isFeatured = parsedFeatured;
        }
        if (isAvailable !== undefined) {
            const parsedAvail = parseBooleanInput(isAvailable);
            if (parsedAvail === undefined) {
                return res.status(400).json({ message: 'isAvailable must be true or false' });
            }
            food.isAvailable = parsedAvail;
        }

        if (preparationTime !== undefined) {
            food.preparationTime =
                typeof preparationTime === 'string' && preparationTime.trim()
                    ? preparationTime.trim()
                    : '15-20 mins';
        }

        if (spiceLevel !== undefined) {
            const resolvedSpice = String(spiceLevel).trim();
            if (!VALID_SPICE_LEVELS.includes(resolvedSpice)) {
                return res.status(400).json({
                    message: `Spice level must be one of: ${VALID_SPICE_LEVELS.join(', ')}`,
                });
            }
            food.spiceLevel = resolvedSpice;
        }

        if (ingredients !== undefined) {
            food.ingredients = parseIngredientsInput(ingredients) || [];
        }

        const { mainFile, extraFiles } = extractUploadedFiles(req);

        if (mainFile) {
            const uploaded = await uploadImage(mainFile.path, 'foodhub/menu');
            const previousPublicId = food.imagePublicId;
            food.imageUrl = uploaded.url;
            food.imagePublicId = uploaded.publicId;
            if (previousPublicId) await deleteImage(previousPublicId).catch(() => {});
        } else if (imageUrl !== undefined) {
            if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
                return res.status(400).json({ message: 'Main food image cannot be empty' });
            }
            food.imageUrl = imageUrl.trim();
        }

        // Update existing additionalImages if retainedAdditionalUrls was specified
        const retainedList = parseJsonArrayInput(retainedAdditionalUrls);
        if (retainedList !== null) {
            const keepSet = new Set(retainedList.map((u) => String(u)));
            const removed = (food.additionalImages || []).filter((img) => !keepSet.has(img.url));
            for (const rem of removed) {
                if (rem.publicId) await deleteImage(rem.publicId).catch(() => {});
            }
            food.additionalImages = (food.additionalImages || []).filter((img) => keepSet.has(img.url));
        }

        // Append newly uploaded additional image files
        for (const extraFile of extraFiles) {
            const uploaded = await uploadImage(extraFile.path, 'foodhub/menu/gallery');
            food.additionalImages.push({ url: uploaded.url, publicId: uploaded.publicId });
        }

        const extraUrlList = parseJsonArrayInput(additionalImageUrls) || [];
        for (const extraUrl of extraUrlList) {
            if (typeof extraUrl === 'string' && extraUrl.trim()) {
                food.additionalImages.push({ url: extraUrl.trim(), publicId: '' });
            }
        }

        const updatedFood = await food.save();
        req.io?.emit('menuUpdated', updatedFood);
        req.io?.emit('menuChanged', updatedFood);
        res.status(200).json(updatedFood);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateMenuImages = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid menu item ID' });
        }

        const food = await FoodItem.findById(req.params.id);
        if (!food) return res.status(404).json({ message: 'Menu item not found' });

        const { mainFile, extraFiles } = extractUploadedFiles(req);
        const { imageUrl, retainedAdditionalUrls, deleteImageId } = req.body || {};

        if (mainFile) {
            const uploaded = await uploadImage(mainFile.path, 'foodhub/menu');
            const previousPublicId = food.imagePublicId;
            food.imageUrl = uploaded.url;
            food.imagePublicId = uploaded.publicId;
            if (previousPublicId) await deleteImage(previousPublicId).catch(() => {});
        } else if (typeof imageUrl === 'string' && imageUrl.trim()) {
            food.imageUrl = imageUrl.trim();
        }

        if (deleteImageId) {
            const target = (food.additionalImages || []).find(
                (img) => img._id?.toString() === String(deleteImageId) || img.url === String(deleteImageId)
            );
            if (target?.publicId) await deleteImage(target.publicId).catch(() => {});
            food.additionalImages = (food.additionalImages || []).filter(
                (img) => img._id?.toString() !== String(deleteImageId) && img.url !== String(deleteImageId)
            );
        }

        const retainedList = parseJsonArrayInput(retainedAdditionalUrls);
        if (retainedList !== null) {
            const keepSet = new Set(retainedList.map((u) => String(u)));
            const removed = (food.additionalImages || []).filter((img) => !keepSet.has(img.url));
            for (const rem of removed) {
                if (rem.publicId) await deleteImage(rem.publicId).catch(() => {});
            }
            food.additionalImages = (food.additionalImages || []).filter((img) => keepSet.has(img.url));
        }

        for (const extraFile of extraFiles) {
            const uploaded = await uploadImage(extraFile.path, 'foodhub/menu/gallery');
            food.additionalImages.push({ url: uploaded.url, publicId: uploaded.publicId });
        }

        const updated = await food.save();
        req.io?.emit('menuUpdated', updated);
        req.io?.emit('menuChanged', updated);
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const toggleAvailability = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid menu item ID' });
        }
        const food = await FoodItem.findById(req.params.id);
        if (!food) return res.status(404).json({ message: 'Menu item not found' });

        if (req.body && req.body.isAvailable !== undefined) {
            const parsed = parseBooleanInput(req.body.isAvailable);
            if (parsed === undefined) {
                return res.status(400).json({ message: 'isAvailable must be true or false' });
            }
            food.isAvailable = parsed;
        } else {
            food.isAvailable = !food.isAvailable;
        }

        await food.save();
        req.io?.emit('menuUpdated', food);
        req.io?.emit('menuChanged', food);
        res.status(200).json(food);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteFood = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid menu item ID' });
        }
        const deletedFood = await FoodItem.findByIdAndDelete(req.params.id);
        if (!deletedFood) return res.status(404).json({ message: 'Menu item not found' });

        if (deletedFood.imagePublicId) await deleteImage(deletedFood.imagePublicId).catch(() => {});
        for (const img of deletedFood.additionalImages || []) {
            if (img.publicId) await deleteImage(img.publicId).catch(() => {});
        }
        req.io?.emit('foodDeleted', req.params.id);
        req.io?.emit('menuChanged', { deletedId: req.params.id });
        res.status(200).json({ message: 'Menu item deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
