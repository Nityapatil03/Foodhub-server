import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';

dotenv.config();

const emailArg = process.argv[2] || process.env.ADMIN_EMAIL;
const passwordArg = process.argv[3] || process.env.ADMIN_PASSWORD;
const nameArg = process.argv[4] || process.env.ADMIN_NAME || 'FoodHub Admin';

const seedAdmin = async () => {
    const email = typeof emailArg === 'string' ? emailArg.toLowerCase().trim() : '';
    const password = typeof passwordArg === 'string' ? passwordArg : '';

    if (!email || !password || password.length < 6) {
        console.error('Usage: npm run seed:admin -- <adminEmail> <password(min 6 chars)> [name]');
        process.exit(1);
    }

    await connectDB();

    try {
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const existingUser = await User.findOne({ email });
        if (existingUser) {
            existingUser.role = 'admin';
            existingUser.password = hashedPassword;
            if (nameArg) existingUser.name = nameArg.trim();
            await existingUser.save();
            console.log(`Updated existing user to admin: ${existingUser.email}`);
        } else {
            const adminUser = await User.create({
                name: nameArg.trim(),
                email,
                password: hashedPassword,
                role: 'admin',
            });
            console.log(`Created new admin user: ${adminUser.email}`);
        }
    } finally {
        await mongoose.connection.close();
    }
};

seedAdmin().catch((err) => {
    console.error('Failed to seed admin:', err.message);
    process.exit(1);
});

