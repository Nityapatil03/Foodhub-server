import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        message: { type: String, required: true, trim: true },
        type: {
            type: String,
            enum: ['reservation', 'announcement', 'system'],
            default: 'reservation',
        },
        audience: {
            type: String,
            enum: ['public', 'admin'],
            default: 'admin',
        },
        isRead: { type: Boolean, default: false },
        isActive: { type: Boolean, default: true },
        reservationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Reservation', default: null },
    },
    { timestamps: true }
);

notificationSchema.index({ audience: 1, isActive: 1, createdAt: -1 });

export default mongoose.models.Notification || mongoose.model('Notification', notificationSchema);

