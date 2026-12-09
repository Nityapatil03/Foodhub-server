import { v2 as cloudinary } from 'cloudinary';
import dotenv from 'dotenv';
import fs from 'fs/promises';

dotenv.config();

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

export const uploadImage = async (filePath, folder = 'foodhub') => {
    if (!filePath) {
        throw new Error('File path is required for upload');
    }

    try {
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
    if (!publicId) return null;
    return cloudinary.uploader.destroy(publicId);
};

export default cloudinary;

