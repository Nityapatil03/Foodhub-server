import mongoose from 'mongoose';
import { getNextOrderToken } from './Counter.js';

const orderSchema = new mongoose.Schema(
    {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        tokenNumber: { type: Number, required: true, min: 1 },
        tokenDate: { type: String, required: true },
        items: [
            {
                foodId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodItem' },
                name: String,
                price: Number,
                qty: Number,
            },
        ],
        totalAmount: { type: Number, required: true },
        deliveryAddress: { type: String, required: true },
        status: {
            type: String,
            enum: ['Placed', 'Preparing', 'Out for Delivery', 'Delivered', 'Cancelled'],
            default: 'Placed',
        },
    },
    { timestamps: true }
);

orderSchema.index({ tokenDate: 1, tokenNumber: 1 }, { unique: true, sparse: true });

orderSchema.pre('validate', async function () {
    if (this.isNew && (!this.tokenNumber || !this.tokenDate)) {
        const { tokenNumber, tokenDate } = await getNextOrderToken(this.tokenDate);
        this.tokenNumber = tokenNumber;
        this.tokenDate = tokenDate;
    }
});

export default mongoose.models.Order || mongoose.model('Order', orderSchema);

