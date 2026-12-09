import mongoose from 'mongoose';

const tableHoldSchema = new mongoose.Schema(
    {
        _id: { type: String, required: true },
        kind: { type: String, enum: ['hold', 'mutex'], default: 'hold', index: true },
        seatId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seat', required: true, index: true },
        date: { type: String, required: true, index: true },
        timeSlotId: { type: mongoose.Schema.Types.ObjectId, ref: 'TimeSlot', default: null },
        startMinutes: { type: Number, default: null },
        endMinutes: { type: Number, default: null },
        sessionId: { type: String, default: '', trim: true },
        expiresAt: { type: Date, required: true },
    },
    { timestamps: true }
);

tableHoldSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
tableHoldSchema.index({ date: 1, seatId: 1, kind: 1, expiresAt: 1 });

export default mongoose.models.TableHold || mongoose.model('TableHold', tableHoldSchema);

