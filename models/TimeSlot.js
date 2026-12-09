import mongoose from 'mongoose';

const timeSlotSchema = new mongoose.Schema(
    {
        label: { type: String, required: true, unique: true, trim: true },
        startTime: { type: String, required: true, trim: true },
        endTime: { type: String, required: true, trim: true },
        maxCapacity: { type: Number, default: null, min: 1 },
        isActive: { type: Boolean, default: true },
        sortOrder: { type: Number, default: 0 },
    },
    { timestamps: true }
);

timeSlotSchema.index({ isActive: 1, sortOrder: 1 });

export default mongoose.models.TimeSlot || mongoose.model('TimeSlot', timeSlotSchema);

