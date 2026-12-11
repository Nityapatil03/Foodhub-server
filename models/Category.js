import mongoose from 'mongoose';

const categorySchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, unique: true },
        slug: { type: String, required: true, trim: true, lowercase: true, unique: true },
        description: { type: String, default: '', trim: true },
        imageUrl: { type: String, default: '' },
        imagePublicId: { type: String, default: '' },
        isActive: { type: Boolean, default: true },
        sortOrder: { type: Number, default: 0 },
    },
    { timestamps: true }
);

export default mongoose.models.Category || mongoose.model('Category', categorySchema);

