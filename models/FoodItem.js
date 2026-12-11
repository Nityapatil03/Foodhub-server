import mongoose from 'mongoose';

const foodSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        shortDescription: { type: String, default: '', trim: true },
        fullDescription: { type: String, default: '', trim: true },
        description: { type: String, default: '', trim: true },
        price: { type: Number, required: true, min: 0 },
        discountedPrice: { type: Number, default: null, min: 0 },
        category: { type: String, required: true, trim: true },
        categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
        isVeg: { type: Boolean, default: true },
        preparationTime: { type: String, default: '15-20 mins', trim: true },
        spiceLevel: {
            type: String,
            enum: ['Mild', 'Medium', 'Hot'],
            default: 'Medium',
        },
        ingredients: { type: [String], default: [] },
        isBestseller: { type: Boolean, default: false },
        isFeatured: { type: Boolean, default: false },
        imageUrl: { type: String, required: true },
        imagePublicId: { type: String, default: '' },
        additionalImages: {
            type: [
                {
                    url: { type: String, required: true },
                    publicId: { type: String, default: '' },
                },
            ],
            default: [],
        },
        isAvailable: { type: Boolean, default: true },
    },
    { timestamps: true }
);

foodSchema.index({ name: 'text', shortDescription: 'text', category: 'text' });

export default mongoose.models.FoodItem || mongoose.model('FoodItem', foodSchema);

