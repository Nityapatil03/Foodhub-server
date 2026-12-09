import mongoose from 'mongoose';

const slotLockSchema = new mongoose.Schema(
    {
        _id: { type: String, required: true },
        date: { type: String, required: true, index: true },
        timeSlotId: { type: mongoose.Schema.Types.ObjectId, ref: 'TimeSlot', required: true },
        reservedGuests: { type: Number, default: 0, min: 0 },
    },
    { timestamps: true }
);

export default mongoose.models.SlotLock || mongoose.model('SlotLock', slotLockSchema);

