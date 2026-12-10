import { v2 as cloudinary } from 'cloudinary';
import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';

dotenv.config();

const PLACEHOLDER_VALUES = new Set(['', 'your_cloud_name', 'your_api_key', 'your_api_secret']);

const isCloudinaryConfigured = () => {
    const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
    const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
    const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
    return (
        !PLACEHOLDER_VALUES.has(cloudName) &&
        !PLACEHOLDER_VALUES.has(apiKey) &&
        !PLACEHOLDER_VALUES.has(apiSecret)
    );
};

const MIME_BY_EXT = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
};

if (isCloudinaryConfigured()) {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
    });
}

export const uploadImage = async (filePath, folder = 'foodhub') => {
    if (!filePath) {
        throw new Error('File path is required for upload');
    }

    try {
        if (!isCloudinaryConfigured()) {
            const buffer = await fs.readFile(filePath);
            const ext = path.extname(filePath).toLowerCase();
            const mimeType = MIME_BY_EXT[ext] || 'image/jpeg';
            return {
                url: `data:${mimeType};base64,${buffer.toString('base64')}`,
                publicId: '',
            };
        }

        const result = await cloudinary.uploader.upload(filePath, {
            folder,
            resource_type: 'image',
        });

        return {
            url: result.secure_url,
            publicId: result.public_id,
        };
    } finally {
        await fs.unlink(filePath).catch(() => {});
    }
};

export const deleteImage = async (publicId) => {
    if (!publicId || !isCloudinaryConfigured()) return null;
    return cloudinary.uploader.destroy(publicId);
};

export default cloudinary;

