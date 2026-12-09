import mongoose from 'mongoose';

const deriveAreaFromCategory = (category) => {
    if (category === 'Window') return 'Window';
    if (category === 'Outdoor') return 'Outdoor';
    if (category === 'VIP') return 'VIP';
    return 'Indoor';
};

const seatSchema = new mongoose.Schema(
    {
        seatNumber: { type: String, required: true, unique: true, trim: true },
        category: {
            type: String,
            enum: ['Indoor', 'Standard', 'Window', 'VIP', 'Outdoor', 'Family'],
            default: 'Indoor',
        },
        area: {
            type: String,
            enum: ['Indoor', 'Outdoor', 'Window', 'VIP'],
            default: 'Indoor',
        },
        shape: {
            type: String,
            enum: ['round', 'rectangular'],
            default: 'rectangular',
        },
        position: {
            row: { type: Number, default: 0, min: 0 },
            col: { type: Number, default: 0, min: 0 },
        },
        capacity: { type: Number, required: true, min: 1 },
        isAvailable: { type: Boolean, default: true },
        notes: { type: String, default: '', trim: true },
    },
    { timestamps: true }
);

seatSchema.pre('validate', function () {
    if (!this.area) {
        this.area = deriveAreaFromCategory(this.category);
    }
});

seatSchema.index({ area: 1, isAvailable: 1 });
seatSchema.index({ category: 1, isAvailable: 1 });

export default mongoose.models.Seat || mongoose.model('Seat', seatSchema);

