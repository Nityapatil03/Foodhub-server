import multer from 'multer';
import os from 'os';
import path from 'path';

const ALLOWED_IMAGE_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
]);

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        cb(null, os.tmpdir());
    },
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        cb(null, `foodhub-${uniqueSuffix}${ext}`);
    },
});

const fileFilter = (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Only JPEG, PNG, WebP, and GIF images are allowed'), false);
    }
};

const upload = multer({
    storage,
    fileFilter,
    limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
});

const handleMulterError = (err, res) => {
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: 'Each image must be 5MB or smaller' });
    }
    return res.status(400).json({ message: err.message || 'Image upload failed' });
};

export const uploadSingleImage = (fieldName = 'image') => (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
        if (err) return handleMulterError(err, res);
        next();
    });
};

export const uploadMenuImages = (req, res, next) => {
    upload.fields([
        { name: 'image', maxCount: 1 },
        { name: 'additionalImages', maxCount: 6 },
    ])(req, res, (err) => {
        if (err) return handleMulterError(err, res);
        next();
    });
};
