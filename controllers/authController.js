import bcrypt from 'bcryptjs';
import Admin from '../models/Admin.js';
import User from '../models/User.js';
import generateToken from '../utils/generateToken.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const registerUser = async (req, res) => {
    try {
        const { name, email, password, address } = req.body || {};
        const trimmedName = typeof name === 'string' ? name.trim() : '';
        const normalizedEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';

        if (!trimmedName || !normalizedEmail || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Name, email, and password are required' });
        }
        if (!EMAIL_REGEX.test(normalizedEmail)) {
            return res.status(400).json({ message: 'Please provide a valid email address' });
        }
        if (password.length < 6) {
            return res.status(400).json({ message: 'Password must be at least 6 characters' });
        }

        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser) {
            return res.status(409).json({ message: 'User already exists with this email' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const user = await User.create({
            name: trimmedName,
            email: normalizedEmail,
            password: hashedPassword,
            role: 'user',
            address: typeof address === 'string' ? address.trim() : '',
        });

        const token = generateToken({ id: user._id, role: user.role });

        res.status(201).json({
            _id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            address: user.address,
            token,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body || {};
        const normalizedEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';

        if (!normalizedEmail || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        let account = await User.findOne({ email: normalizedEmail });
        if (!account) {
            const admin = await Admin.findOne({ email: normalizedEmail });
            if (admin && admin.isActive) {
                account = admin;
            }
        }

        if (!account) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const isMatch = await bcrypt.compare(password, account.password);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const tokenPayload =
            account.role === 'admin'
                ? { id: account._id, role: 'admin', type: 'admin' }
                : { id: account._id, role: account.role };
        const token = generateToken(tokenPayload);

        res.status(200).json({
            _id: account._id,
            name: account.name,
            email: account.email,
            role: account.role,
            address: account.address || '',
            token,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('-password');
        if (user) return res.status(200).json(user);
        if (req.admin) return res.status(200).json(req.admin);
        return res.status(404).json({ message: 'User not found' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateUserProfile = async (req, res) => {
    try {
        const { name, address, password } = req.body || {};
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        if (name !== undefined) {
            if (typeof name !== 'string' || !name.trim()) {
                return res.status(400).json({ message: 'Name must be a non-empty string' });
            }
            user.name = name.trim();
        }
        if (address !== undefined) {
            user.address = typeof address === 'string' ? address.trim() : '';
        }
        if (password !== undefined && password !== '') {
            if (typeof password !== 'string' || password.length < 6) {
                return res.status(400).json({ message: 'Password must be at least 6 characters' });
            }
            const salt = await bcrypt.genSalt(10);
            user.password = await bcrypt.hash(password, salt);
        }

        const updatedUser = await user.save();
        res.status(200).json({
            _id: updatedUser._id,
            name: updatedUser.name,
            email: updatedUser.email,
            role: updatedUser.role,
            address: updatedUser.address,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

