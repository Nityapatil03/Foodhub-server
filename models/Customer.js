import mongoose from 'mongoose';

const customerSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        phone: { type: String, required: true, trim: true, index: true },
        email: { type: String, required: true, lowercase: true, trim: true, unique: true },
        totalReservations: { type: Number, default: 0, min: 0 },
        lastReservationAt: { type: Date, default: null },
    },
    { timestamps: true }
);

export default mongoose.models.Customer || mongoose.model('Customer', customerSchema);

