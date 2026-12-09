export const authorizeRoles = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ message: 'Not authorized, authentication required' });
        }

        if (!allowedRoles.includes(req.user.role)) {
            const message =
                allowedRoles.length === 1 && allowedRoles[0] === 'admin'
                    ? 'Access denied: Admins only'
                    : 'Access denied: Insufficient permissions';
            return res.status(403).json({ message });
        }

        next();
    };
};

export const adminOnly = authorizeRoles('admin');

