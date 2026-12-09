import mongoose from 'mongoose';

const foodSchema = new mongoose.Schema(
    {
        name: { type: String, required: true },
        description: { type: String },
        price: { type: Number, required: true },
        category: { type: String, required: true },
        isVeg: { type: Boolean, default: true },
        imageUrl: { type: String, required: true },
        imagePublicId: { type: String, default: '' },
        isAvailable: { type: Boolean, default: true },
    },
    { timestamps: true }
);

export default mongoose.models.FoodItem || mongoose.model('FoodItem', foodSchema);

