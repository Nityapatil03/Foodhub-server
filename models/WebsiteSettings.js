import mongoose from 'mongoose';

const websiteSettingsSchema = new mongoose.Schema(
    {
        singletonKey: { type: String, default: 'main', unique: true },
        websiteName: { type: String, default: 'FoodHub Bistro', trim: true },
        logoUrl: { type: String, default: '' },
        logoPublicId: { type: String, default: '' },
        heroTitle: { type: String, default: 'Reserve Your Table in Seconds', trim: true },
        heroSubtitle: {
            type: String,
            default: 'Fresh cuisine, warm hospitality, and instant real-time table availability.',
            trim: true,
        },
        bannerImages: [
            {
                url: { type: String, required: true },
                publicId: { type: String, default: '' },
                caption: { type: String, default: '' },
            },
        ],
        aboutTitle: { type: String, default: 'About Us', trim: true },
        aboutContent: {
            type: String,
            default:
                'FoodHub Bistro brings together seasonal ingredients, curated seating zones, and effortless online reservations so every visit feels special.',
            trim: true,
        },
        contactEmail: { type: String, default: 'reservations@foodhub.com', trim: true },
        contactPhone: { type: String, default: '+91 98765 43210', trim: true },
        address: { type: String, default: '42 MG Road, Camp, Pune 411001', trim: true },
        businessTimings: { type: String, default: 'Mon - Sun: 11:00 AM - 11:30 PM', trim: true },
        totalSeatingCapacity: { type: Number, default: 50, min: 1 },
        limitedSeatThreshold: { type: Number, default: 10, min: 1 },
        reservationsEnabled: { type: Boolean, default: true },
        publicWebsiteUrl: { type: String, default: 'http://localhost:5173', trim: true },
    },
    { timestamps: true }
);

export default mongoose.models.WebsiteSettings ||
    mongoose.model('WebsiteSettings', websiteSettingsSchema);

