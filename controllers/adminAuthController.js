import bcrypt from 'bcryptjs';
import Admin from '../models/Admin.js';
import User from '../models/User.js';
import generateToken from '../utils/generateToken.js';

export const loginAdmin = async (req, res) => {
    try {
        const { email, password } = req.body || {};
        const normalizedEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';

        if (!normalizedEmail || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        let account = await Admin.findOne({ email: normalizedEmail });
        if (account) {
            if (!account.isActive) {
                return res.status(401).json({ message: 'Invalid admin credentials' });
            }
        } else {
            account = await User.findOne({ email: normalizedEmail, role: 'admin' });
        }

        if (!account) {
            return res.status(401).json({ message: 'Invalid admin credentials' });
        }

        const isMatch = await bcrypt.compare(password, account.password);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid admin credentials' });
        }

        const token = generateToken({ id: account._id, role: 'admin', type: 'admin' });

        res.status(200).json({
            _id: account._id,
            name: account.name,
            email: account.email,
            role: account.role,
            token,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAdminMe = async (req, res) => {
    res.status(200).json({
        _id: req.admin._id,
        name: req.admin.name,
        email: req.admin.email,
        role: req.admin.role,
    });
};

export const logoutAdmin = async (_req, res) => {
    res.status(200).json({ message: 'Logged out successfully' });
};

