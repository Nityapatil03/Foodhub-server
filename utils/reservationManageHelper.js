import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Reservation from '../models/Reservation.js';

export const MODIFIABLE_STATUSES = ['Pending', 'Approved', 'Confirmed'];

export const normalizePhoneDigits = (value) => {
    if (value === undefined || value === null) return '';
    return String(value).replace(/\D/g, '');
};

export const phonesMatch = (storedPhone, candidatePhone) => {
    const a = normalizePhoneDigits(storedPhone);
    const b = normalizePhoneDigits(candidatePhone);
    if (a.length < 7 || b.length < 7) return false;
    if (a === b) return true;
    if (a.length >= 10 && b.length >= 10) {
        return a.slice(-10) === b.slice(-10);
    }
    return false;
};

export const issueManageToken = (reservation) => {
    if (!process.env.JWT_SECRET) {
        throw new Error('JWT_SECRET is not configured');
    }
    return jwt.sign(
        {
            id: String(reservation._id),
            reservationId: reservation.reservationId || '',
            scope: 'modify_reservation',
        },
        process.env.JWT_SECRET,
        { expiresIn: '30m' }
    );
};

export const decodeManageToken = (token) => {
    if (!token || !process.env.JWT_SECRET) return null;
    try {
        const decoded = jwt.verify(String(token).trim(), process.env.JWT_SECRET);
        if (decoded?.scope !== 'modify_reservation' || !decoded?.id) return null;
        return decoded;
    } catch {
        return null;
    }
};

export const extractManageToken = (req) => {
    const headerToken = req.headers?.['x-manage-token'];
    if (headerToken) return String(headerToken).trim();
    if (req.body?.manageToken) return String(req.body.manageToken).trim();
    if (req.query?.manageToken) return String(req.query.manageToken).trim();

    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const candidate = authHeader.split(' ')[1];
        if (decodeManageToken(candidate)) return candidate;
    }
    return '';
};

export const extractAuthUser = (req) => {
    if (req.user?.id) return req.user;
    const authHeader = req.headers?.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ') || !process.env.JWT_SECRET) {
        return null;
    }
    try {
        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded?.id && decoded?.scope !== 'modify_reservation') {
            return decoded;
        }
        return null;
    } catch {
        return null;
    }
};

export const verifyReservationOwnership = (
    reservation,
    { verification = '', email = '', phone = '', manageToken = '', authUser = null }
) => {
    if (!reservation) return false;

    if (manageToken) {
        const decoded = decodeManageToken(manageToken);
        if (decoded && String(decoded.id) === String(reservation._id)) {
            return true;
        }
    }

    if (authUser?.id && reservation.userId && String(authUser.id) === String(reservation.userId)) {
        return true;
    }

    const contactCandidates = [verification, email, phone]
        .filter((v) => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim());

    for (const candidate of contactCandidates) {
        if (reservation.email && candidate.toLowerCase() === reservation.email.toLowerCase()) {
            return true;
        }
        if (reservation.phone && phonesMatch(reservation.phone, candidate)) {
            return true;
        }
    }

    return false;
};

export const buildReservationSnapshot = (reservation) => ({
    date: reservation.date || '',
    timeSlotId: reservation.timeSlotId || null,
    timeSlot: reservation.timeSlot || '',
    guests: reservation.guests ?? null,
    seatId: reservation.seatId || null,
    seatIds: Array.isArray(reservation.seatIds)
        ? reservation.seatIds
        : reservation.seatId
          ? [reservation.seatId]
          : [],
    tableNumber: reservation.tableNumber || '',
    tableCapacity: reservation.tableCapacity ?? null,
    preferredSeating: reservation.preferredSeating || 'Any',
    specialRequest: reservation.specialRequest || '',
});

export const findReservationByIdentifier = async (identifier) => {
    const raw = String(identifier || '').trim();
    if (!raw) return null;

    const byCode = await Reservation.findOne({ reservationId: raw.toUpperCase() });
    if (byCode) return byCode;

    if (mongoose.Types.ObjectId.isValid(raw)) {
        return Reservation.findById(raw);
    }

    return null;
};

export const sanitizeReservationForCustomer = (reservation) => ({
    _id: reservation._id,
    reservationId: reservation.reservationId,
    name: reservation.name,
    date: reservation.date,
    timeSlotId: reservation.timeSlotId?._id || reservation.timeSlotId,
    timeSlot: reservation.timeSlot,
    guests: reservation.guests,
    seatId: reservation.seatId,
    seatIds:
        Array.isArray(reservation.seatIds) && reservation.seatIds.length > 0
            ? reservation.seatIds
            : reservation.seatId
              ? [reservation.seatId]
              : [],
    tableNumber: reservation.tableNumber || '',
    tableCapacity: reservation.tableCapacity ?? null,
    preferredSeating: reservation.preferredSeating || 'Any',
    specialRequest: reservation.specialRequest || '',
    status: reservation.status,
    adminNote: reservation.adminNote || '',
    modificationCount: reservation.modificationCount || 0,
    lastModifiedAt: reservation.lastModifiedAt || null,
    originalDetails: reservation.originalDetails || null,
    modificationHistory: reservation.modificationHistory || [],
    createdAt: reservation.createdAt,
    updatedAt: reservation.updatedAt,
});

