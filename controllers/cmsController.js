import mongoose from 'mongoose';
import { deleteImage, uploadImage } from '../config/cloudinary.js';
import Gallery from '../models/Gallery.js';
import Notification from '../models/Notification.js';
import Review from '../models/Review.js';
import Service from '../models/Service.js';
import { getOrCreateSettings } from '../utils/availabilityHelper.js';

export const getSettings = async (_req, res) => {
    try {
        const settings = await getOrCreateSettings();
        res.status(200).json(settings);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateSettings = async (req, res) => {
    try {
        const settings = await getOrCreateSettings();
        const body = req.body || {};

        const stringFields = [
            'websiteName',
            'heroTitle',
            'heroSubtitle',
            'aboutTitle',
            'aboutContent',
            'contactEmail',
            'contactPhone',
            'address',
            'businessTimings',
            'publicWebsiteUrl',
            'logoUrl',
        ];

        for (const field of stringFields) {
            if (body[field] !== undefined && typeof body[field] === 'string') {
                settings[field] = body[field].trim();
            }
        }

        if (body.totalSeatingCapacity !== undefined) {
            const cap = Number(body.totalSeatingCapacity);
            if (!Number.isInteger(cap) || cap < 1) {
                return res.status(400).json({ message: 'totalSeatingCapacity must be >= 1' });
            }
            settings.totalSeatingCapacity = cap;
        }
        if (body.limitedSeatThreshold !== undefined) {
            const threshold = Number(body.limitedSeatThreshold);
            if (!Number.isInteger(threshold) || threshold < 1) {
                return res.status(400).json({ message: 'limitedSeatThreshold must be >= 1' });
            }
            settings.limitedSeatThreshold = threshold;
        }
        if (body.reservationsEnabled !== undefined) {
            settings.reservationsEnabled =
                body.reservationsEnabled === true || body.reservationsEnabled === 'true';
        }
        if (Array.isArray(body.bannerImages)) {
            settings.bannerImages = body.bannerImages
                .filter((b) => b && typeof b.url === 'string' && b.url.trim())
                .map((b) => ({
                    url: b.url.trim(),
                    publicId: b.publicId || '',
                    caption: typeof b.caption === 'string' ? b.caption.trim() : '',
                }));
        }

        if (req.file) {
            const uploaded = await uploadImage(req.file.path, 'foodhub/branding');
            if (settings.logoPublicId) {
                await deleteImage(settings.logoPublicId).catch(() => {});
            }
            settings.logoUrl = uploaded.url;
            settings.logoPublicId = uploaded.publicId;
        }

        const updated = await settings.save();
        req.io?.emit('siteUpdated', updated);
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAllServices = async (_req, res) => {
    try {
        const services = await Service.find().sort({ sortOrder: 1, createdAt: 1 });
        res.status(200).json(services);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createService = async (req, res) => {
    try {
        const { title, description, icon, isActive, sortOrder } = req.body || {};
        if (!title || !description) {
            return res.status(400).json({ message: 'Title and description are required' });
        }

        const service = await Service.create({
            title: String(title).trim(),
            description: String(description).trim(),
            icon: typeof icon === 'string' && icon.trim() ? icon.trim() : 'utensils',
            isActive: isActive !== undefined ? Boolean(isActive) : true,
            sortOrder: sortOrder !== undefined ? Number(sortOrder) : 0,
        });

        req.io?.emit('siteUpdated');
        res.status(201).json(service);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateService = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid service ID' });
        }
        const service = await Service.findById(req.params.id);
        if (!service) return res.status(404).json({ message: 'Service not found' });

        const { title, description, icon, isActive, sortOrder } = req.body || {};
        if (title !== undefined) service.title = String(title).trim();
        if (description !== undefined) service.description = String(description).trim();
        if (icon !== undefined) service.icon = String(icon).trim();
        if (isActive !== undefined) service.isActive = Boolean(isActive);
        if (sortOrder !== undefined) service.sortOrder = Number(sortOrder);

        const updated = await service.save();
        req.io?.emit('siteUpdated');
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteService = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid service ID' });
        }
        const deleted = await Service.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Service not found' });

        req.io?.emit('siteUpdated');
        res.status(200).json({ message: 'Service deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAllGallery = async (_req, res) => {
    try {
        const items = await Gallery.find().sort({ createdAt: -1 });
        res.status(200).json(items);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createGalleryItem = async (req, res) => {
    try {
        const { title, imageUrl, category, isActive } = req.body || {};
        if (!title || !String(title).trim()) {
            return res.status(400).json({ message: 'Title is required' });
        }

        let finalUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
        let imagePublicId = '';

        if (req.file) {
            const uploaded = await uploadImage(req.file.path, 'foodhub/gallery');
            finalUrl = uploaded.url;
            imagePublicId = uploaded.publicId;
        }

        if (!finalUrl) {
            return res.status(400).json({ message: 'Image file or imageUrl is required' });
        }

        const item = await Gallery.create({
            title: String(title).trim(),
            imageUrl: finalUrl,
            imagePublicId,
            category: typeof category === 'string' && category.trim() ? category.trim() : 'Ambience',
            isActive: isActive === undefined ? true : isActive === true || isActive === 'true',
        });

        req.io?.emit('siteUpdated');
        res.status(201).json(item);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteGalleryItem = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid gallery ID' });
        }
        const deleted = await Gallery.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Gallery item not found' });

        if (deleted.imagePublicId) await deleteImage(deleted.imagePublicId).catch(() => {});
        req.io?.emit('siteUpdated');
        res.status(200).json({ message: 'Gallery image deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAllReviews = async (_req, res) => {
    try {
        const reviews = await Review.find().sort({ createdAt: -1 });
        res.status(200).json(reviews);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createAdminReview = async (req, res) => {
    try {
        const { customerName, rating, comment, isApproved } = req.body || {};
        const numericRating = Number(rating);
        if (!customerName || !comment) {
            return res.status(400).json({ message: 'Customer name and comment are required' });
        }
        if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
            return res.status(400).json({ message: 'Rating must be 1 to 5' });
        }

        const review = await Review.create({
            customerName: String(customerName).trim(),
            rating: numericRating,
            comment: String(comment).trim(),
            isApproved: isApproved !== undefined ? Boolean(isApproved) : true,
        });

        req.io?.emit('siteUpdated');
        res.status(201).json(review);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const toggleReviewApproval = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid review ID' });
        }
        const review = await Review.findById(req.params.id);
        if (!review) return res.status(404).json({ message: 'Review not found' });

        review.isApproved = !review.isApproved;
        await review.save();
        req.io?.emit('siteUpdated');
        res.status(200).json(review);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteReview = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid review ID' });
        }
        const deleted = await Review.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Review not found' });

        req.io?.emit('siteUpdated');
        res.status(200).json({ message: 'Review deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAllNotifications = async (_req, res) => {
    try {
        const notifications = await Notification.find().sort({ createdAt: -1 }).limit(50);
        res.status(200).json(notifications);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createNotification = async (req, res) => {
    try {
        const { title, message, type, audience, isActive } = req.body || {};
        if (!title || !message) {
            return res.status(400).json({ message: 'Title and message are required' });
        }

        const notif = await Notification.create({
            title: String(title).trim(),
            message: String(message).trim(),
            type: ['reservation', 'announcement', 'system'].includes(type) ? type : 'announcement',
            audience: audience === 'admin' ? 'admin' : 'public',
            isActive: isActive !== undefined ? Boolean(isActive) : true,
        });

        req.io?.emit('siteUpdated');
        res.status(201).json(notif);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const markNotificationRead = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid notification ID' });
        }
        const updated = await Notification.findByIdAndUpdate(
            req.params.id,
            { isRead: true },
            { returnDocument: 'after' }
        );
        if (!updated) return res.status(404).json({ message: 'Notification not found' });
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteNotification = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid notification ID' });
        }
        const deleted = await Notification.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Notification not found' });
        req.io?.emit('siteUpdated');
        res.status(200).json({ message: 'Notification deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

