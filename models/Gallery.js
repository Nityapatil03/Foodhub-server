import mongoose from 'mongoose';

const gallerySchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        imageUrl: { type: String, required: true, trim: true },
        imagePublicId: { type: String, default: '' },
        category: { type: String, default: 'Ambience', trim: true },
        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

export default mongoose.models.Gallery || mongoose.model('Gallery', gallerySchema);

