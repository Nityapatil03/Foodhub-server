import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
    {
        customerName: { type: String, required: true, trim: true },
        rating: { type: Number, required: true, min: 1, max: 5 },
        comment: { type: String, required: true, trim: true },
        isApproved: { type: Boolean, default: false },
    },
    { timestamps: true }
);

reviewSchema.index({ isApproved: 1, createdAt: -1 });

export default mongoose.models.Review || mongoose.model('Review', reviewSchema);

