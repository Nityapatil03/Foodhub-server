import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Admin from '../models/Admin.js';
import WebsiteSettings from '../models/WebsiteSettings.js';
import Service from '../models/Service.js';
import Gallery from '../models/Gallery.js';
import Notification from '../models/Notification.js';
import Review from '../models/Review.js';
import Seat from '../models/Seat.js';
import TimeSlot from '../models/TimeSlot.js';

dotenv.config();

const ADMIN_EMAIL = (process.argv[2] || process.env.ADMIN_EMAIL || 'admin@foodhub.com')
    .toLowerCase()
    .trim();
const ADMIN_PASSWORD = process.argv[3] || process.env.ADMIN_PASSWORD || 'Admin@1234';
const ADMIN_NAME = process.argv[4] || process.env.ADMIN_NAME || 'FoodHub Admin';

const seedInitialData = async () => {
    await connectDB();

    try {
        // 1. Seed Admin in Admins collection
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, salt);

        const existingAdmin = await Admin.findOne({ email: ADMIN_EMAIL });
        if (existingAdmin) {
            existingAdmin.password = hashedPassword;
            existingAdmin.name = ADMIN_NAME;
            existingAdmin.isActive = true;
            await existingAdmin.save();
            console.log(`Updated Admin: ${ADMIN_EMAIL}`);
        } else {
            await Admin.create({
                name: ADMIN_NAME,
                email: ADMIN_EMAIL,
                password: hashedPassword,
                role: 'admin',
                isActive: true,
            });
            console.log(`Created Admin: ${ADMIN_EMAIL}`);
        }

        // 2. WebsiteSettings singleton
        const settingsCount = await WebsiteSettings.countDocuments({ singletonKey: 'main' });
        if (settingsCount === 0) {
            await WebsiteSettings.create({
                singletonKey: 'main',
                websiteName: 'FoodHub Bistro',
                heroTitle: 'Reserve Your Table in Seconds',
                heroSubtitle:
                    'Warm ambience, curated seating zones, and live seat availability powered by our real-time reservation system.',
                bannerImages: [
                    {
                        url: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=1200',
                        caption: 'Main Dining Hall',
                    },
                ],
                aboutTitle: 'About FoodHub Bistro',
                aboutContent:
                    'Welcome to FoodHub Bistro. Whether it is a family dinner, business lunch, or weekend celebration, we offer comfortable indoor, window, and outdoor seating with instant seat confirmation.',
                contactEmail: 'reservations@foodhub.com',
                contactPhone: '+91 98765 43210',
                address: '42 MG Road, Camp, Pune 411001',
                businessTimings: 'Mon - Sun: 11:00 AM - 11:30 PM',
                totalSeatingCapacity: 50,
                limitedSeatThreshold: 10,
                reservationsEnabled: true,
                publicWebsiteUrl: 'http://localhost:5173',
            });
            console.log('Seeded WebsiteSettings');
        }

        // 3. TimeSlots
        if ((await TimeSlot.countDocuments()) === 0) {
            await TimeSlot.insertMany([
                { label: '12:00 PM - 01:30 PM', startTime: '12:00', endTime: '13:30', sortOrder: 1 },
                { label: '01:30 PM - 03:00 PM', startTime: '13:30', endTime: '15:00', sortOrder: 2 },
                { label: '06:30 PM - 08:00 PM', startTime: '18:30', endTime: '20:00', sortOrder: 3 },
                { label: '08:00 PM - 09:30 PM', startTime: '20:00', endTime: '21:30', sortOrder: 4 },
                { label: '09:30 PM - 11:00 PM', startTime: '21:30', endTime: '23:00', sortOrder: 5 },
            ]);
            console.log('Seeded TimeSlots');
        }

        // 4. Seats / Restaurant Tables
        if ((await Seat.countDocuments()) === 0) {
            await Seat.insertMany([
                { seatNumber: 'T01', category: 'Window', area: 'Window', shape: 'round', position: { row: 0, col: 0 }, capacity: 2, isAvailable: true, notes: 'Cozy window table for two' },
                { seatNumber: 'T02', category: 'Window', area: 'Window', shape: 'round', position: { row: 0, col: 1 }, capacity: 2, isAvailable: true, notes: 'Garden view window' },
                { seatNumber: 'T03', category: 'Indoor', area: 'Indoor', shape: 'rectangular', position: { row: 1, col: 0 }, capacity: 4, isAvailable: true, notes: 'Main hall dining' },
                { seatNumber: 'T04', category: 'Indoor', area: 'Indoor', shape: 'rectangular', position: { row: 1, col: 1 }, capacity: 4, isAvailable: true, notes: 'Main hall dining' },
                { seatNumber: 'T05', category: 'Indoor', area: 'Indoor', shape: 'rectangular', position: { row: 1, col: 2 }, capacity: 6, isAvailable: true, notes: 'Group dining table' },
                { seatNumber: 'T06', category: 'Outdoor', area: 'Outdoor', shape: 'round', position: { row: 2, col: 0 }, capacity: 6, isAvailable: true, notes: 'Open-air patio seating' },
                { seatNumber: 'T07', category: 'VIP', area: 'VIP', shape: 'rectangular', position: { row: 2, col: 1 }, capacity: 8, isAvailable: true, notes: 'Private family & VIP booth' },
                { seatNumber: 'T08', category: 'Outdoor', area: 'Outdoor', shape: 'rectangular', position: { row: 2, col: 2 }, capacity: 4, isAvailable: true, notes: 'Terrace corner' },
            ]);
            console.log('Seeded Restaurant Tables (T01-T08)');
        }

        // 5. Services
        if ((await Service.countDocuments()) === 0) {
            await Service.insertMany([
                {
                    title: 'Instant Seat Availability',
                    description: 'Check open seats for your preferred time slot before booking.',
                    icon: 'clock',
                    sortOrder: 1,
                },
                {
                    title: 'Private & VIP Dining',
                    description: 'Dedicated VIP and family booths for birthdays and meetings.',
                    icon: 'star',
                    sortOrder: 2,
                },
                {
                    title: 'Outdoor Garden Patio',
                    description: 'Breezy open-air tables available for lunch and dinner.',
                    icon: 'sun',
                    sortOrder: 3,
                },
                {
                    title: 'Custom Requests Welcome',
                    description: 'Add dietary notes, high-chair requests, or celebration details.',
                    icon: 'heart',
                    sortOrder: 4,
                },
            ]);
            console.log('Seeded Services');
        }

        // 6. Gallery
        if ((await Gallery.countDocuments()) === 0) {
            await Gallery.insertMany([
                {
                    title: 'Evening Dining Hall',
                    imageUrl: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=800',
                    category: 'Ambience',
                },
                {
                    title: 'Window Table Setup',
                    imageUrl: 'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?w=800',
                    category: 'Dining',
                },
                {
                    title: 'Outdoor Patio',
                    imageUrl: 'https://images.unsplash.com/photo-1552566626-52f8b828add9?w=800',
                    category: 'Seating',
                },
            ]);
            console.log('Seeded Gallery');
        }

        // 7. Reviews
        if ((await Review.countDocuments()) === 0) {
            await Review.insertMany([
                {
                    customerName: 'Aarav Sharma',
                    rating: 5,
                    comment: 'Super smooth table booking! Saw live seat counts and got approved in minutes.',
                    isApproved: true,
                },
                {
                    customerName: 'Priya Deshmukh',
                    rating: 5,
                    comment: 'Loved the window seating and warm hospitality. Highly recommended for family dinner.',
                    isApproved: true,
                },
                {
                    customerName: 'Rohan Kulkarni',
                    rating: 4,
                    comment: 'Clean ambience, zero waiting time since we reserved our slot online.',
                    isApproved: true,
                },
            ]);
            console.log('Seeded Reviews');
        }

        // 8. Public Notification
        if ((await Notification.countDocuments({ audience: 'public' })) === 0) {
            await Notification.create({
                title: 'Weekend Bookings Open',
                message: 'Reserve early for Friday–Sunday dinner slots (6:30 PM onwards).',
                type: 'announcement',
                audience: 'public',
                isActive: true,
            });
            console.log('Seeded Public Notification');
        }
    } finally {
        await mongoose.connection.close();
    }
};

seedInitialData().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
});

