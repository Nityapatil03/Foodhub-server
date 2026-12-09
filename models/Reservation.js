import mongoose from 'mongoose';

const reservationSnapshotSchema = new mongoose.Schema(
    {
        date: { type: String, default: '' },
        timeSlotId: { type: mongoose.Schema.Types.ObjectId, ref: 'TimeSlot', default: null },
        timeSlot: { type: String, default: '' },
        guests: { type: Number, default: null },
        seatId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seat', default: null },
        seatIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Seat' }],
        tableNumber: { type: String, default: '' },
        tableCapacity: { type: Number, default: null },
        preferredSeating: { type: String, default: 'Any' },
        specialRequest: { type: String, default: '' },
    },
    { _id: false }
);

const modificationEntrySchema = new mongoose.Schema(
    {
        modifiedAt: { type: Date, default: Date.now },
        modifiedBy: { type: String, enum: ['customer', 'admin'], default: 'customer' },
        previous: { type: reservationSnapshotSchema, required: true },
        updated: { type: reservationSnapshotSchema, required: true },
    },
    { _id: false }
);

const reservationSchema = new mongoose.Schema(
    {
        reservationId: { type: String, unique: true, sparse: true, trim: true },
        customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        name: { type: String, required: true, trim: true },
        phone: { type: String, required: true, trim: true },
        email: { type: String, lowercase: true, trim: true, default: '' },
        date: { type: String, required: true, index: true },
        timeSlotId: { type: mongoose.Schema.Types.ObjectId, ref: 'TimeSlot', default: null },
        timeSlot: { type: String, required: true, trim: true },
        guests: { type: Number, required: true, min: 1 },
        seatId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seat', default: null },
        seatIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Seat' }],
        tableNumber: { type: String, default: '', trim: true },
        tableCapacity: { type: Number, default: null, min: 1 },
        preferredSeating: { type: String, default: 'Any', trim: true },
        specialRequest: { type: String, default: '', trim: true },
        status: {
            type: String,
            enum: ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Confirmed', 'Completed'],
            default: 'Pending',
        },
        seatsHeld: { type: Boolean, default: true },
        adminNote: { type: String, default: '', trim: true },
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
        originalDetails: { type: reservationSnapshotSchema, default: null },
        modificationHistory: { type: [modificationEntrySchema], default: [] },
        modificationCount: { type: Number, default: 0 },
        lastModifiedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

reservationSchema.index({ date: 1, timeSlotId: 1, status: 1 });
reservationSchema.index({ date: 1, seatId: 1, status: 1 });
reservationSchema.index({ date: 1, seatIds: 1, status: 1 });
reservationSchema.index(
    { date: 1, timeSlotId: 1, seatId: 1 },
    {
        unique: true,
        partialFilterExpression: {
            seatId: { $type: 'objectId' },
            status: { $in: ['Pending', 'Approved', 'Confirmed'] },
        },
    }
);
reservationSchema.index({ phone: 1, date: 1, timeSlotId: 1 });

export default mongoose.models.Reservation || mongoose.model('Reservation', reservationSchema);

