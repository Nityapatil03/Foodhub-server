import jwt from 'jsonwebtoken';
import Admin from '../models/Admin.js';
import User from '../models/User.js';

const extractBearerToken = (req) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return null;
    }
    const token = authHeader.split(' ')[1]?.trim();
    return token || null;
};

const resolveAdminAccount = async (id) => {
    const admin = await Admin.findById(id).select('-password');
    if (admin) {
        return admin.isActive ? { account: admin, isAdminDoc: true } : null;
    }

    const user = await User.findById(id).select('-password');
    if (user && user.role === 'admin') {
        return { account: user, isAdminDoc: false };
    }

    return null;
};

const verifyJwtOrSendError = (token, res) => {
    if (!process.env.JWT_SECRET) {
        res.status(500).json({ message: 'Server configuration error' });
        return null;
    }
    return jwt.verify(token, process.env.JWT_SECRET);
};

export const protect = async (req, res, next) => {
    try {
        const token = extractBearerToken(req);
        if (!token) {
            return res.status(401).json({ message: 'Not authorized, no token' });
        }

        const decoded = verifyJwtOrSendError(token, res);
        if (!decoded) return;

        let user = await User.findById(decoded.id).select('-password');
        if (!user && decoded.role === 'admin') {
            const admin = await Admin.findById(decoded.id).select('-password');
            if (admin && admin.isActive) {
                user = admin;
                req.admin = admin;
            }
        }

        if (!user) {
            return res.status(401).json({ message: 'Not authorized, user not found' });
        }

        req.user = user;
        next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ message: 'Not authorized, token expired' });
        }
        if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
            return res.status(401).json({ message: 'Not authorized, invalid token' });
        }
        return res.status(500).json({ message: 'Authentication error' });
    }
};

export const protectAdmin = async (req, res, next) => {
    try {
        const token = extractBearerToken(req);
        if (!token) {
            return res.status(401).json({ message: 'Admin authentication required' });
        }

        const decoded = verifyJwtOrSendError(token, res);
        if (!decoded) return;

        if (decoded.role !== 'admin') {
            return res.status(403).json({ message: 'Access denied: Admin privileges required' });
        }

        const resolved = await resolveAdminAccount(decoded.id);
        if (!resolved) {
            return res.status(401).json({ message: 'Not authorized, admin account unavailable' });
        }

        req.admin = resolved.account;
        req.user = resolved.account;
        next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ message: 'Admin session expired, please login again' });
        }
        if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
            return res.status(401).json({ message: 'Invalid admin token' });
        }
        return res.status(500).json({ message: 'Admin authentication error' });
    }
};

