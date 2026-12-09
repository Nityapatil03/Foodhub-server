import mongoose from 'mongoose';
import Customer from '../models/Customer.js';
import Notification from '../models/Notification.js';
import Reservation from '../models/Reservation.js';
import Seat from '../models/Seat.js';
import TableHold from '../models/TableHold.js';
import TimeSlot from '../models/TimeSlot.js';
import {
    DATE_KEY_REGEX,
    acquireSeatsAtomically,
    acquireTableMutex,
    checkTableOverlapConflict,
    generateReservationId,
    getSlotAvailability,
    getTablesAvailability,
    getTodayDateKey,
    releaseSeatsAtomically,
    releaseTableMutex,
} from '../utils/availabilityHelper.js';
import {
    MODIFIABLE_STATUSES,
    buildReservationSnapshot,
    extractAuthUser,
    extractManageToken,
    findReservationByIdentifier,
    issueManageToken,
    sanitizeReservationForCustomer,
    verifyReservationOwnership,
} from '../utils/reservationManageHelper.js';

const VALID_RESERVATION_STATUSES = [
    'Pending',
    'Approved',
    'Rejected',
    'Cancelled',
    'Confirmed',
    'Completed',
];

const emitReservationUpdate = async (io, reservation) => {
    io?.emit('reservationUpdated', reservation);
    if (reservation?.date && reservation?.timeSlotId) {
        io?.emit('tableAvailabilityUpdated', {
            date: reservation.date,
            timeSlotId: String(reservation.timeSlotId),
        });
        const availability = await getSlotAvailability({
            date: reservation.date,
            timeSlotId: reservation.timeSlotId,
            requestedGuests: 1,
        }).catch(() => null);
        if (availability && !availability.error) {
            io?.emit('availabilityUpdated', availability);
        }
    }
};

export const createReservation = async (req, res) => {
    try {
        const { name, phone, email, guests, date, timeSlot, timeSlotId, preferredSeating, specialRequest } =
            req.body || {};

        const trimmedName = typeof name === 'string' ? name.trim() : '';
        const trimmedPhone = phone !== undefined && phone !== null ? String(phone).trim() : '';
        const trimmedTimeSlot = typeof timeSlot === 'string' ? timeSlot.trim() : '';
        const dateStr = typeof date === 'string' ? date.trim().slice(0, 10) : '';

        if (
            !trimmedName ||
            !trimmedPhone ||
            guests === undefined ||
            guests === null ||
            !dateStr ||
            (!trimmedTimeSlot && !timeSlotId)
        ) {
            return res.status(400).json({
                message: 'Name, phone, guests, date, and timeSlot are required',
            });
        }

        const guestCount = Number(guests);
        if (!Number.isInteger(guestCount) || guestCount < 1) {
            return res.status(400).json({ message: 'Guests must be a positive integer (>= 1)' });
        }
        if (!DATE_KEY_REGEX.test(dateStr)) {
            return res.status(400).json({ message: 'Invalid date format (e.g. 2026-12-10)' });
        }
        if (dateStr < getTodayDateKey()) {
            return res.status(400).json({ message: 'Reservation date cannot be in the past' });
        }

        const resolvedSlotId =
            timeSlotId && mongoose.Types.ObjectId.isValid(String(timeSlotId))
                ? new mongoose.Types.ObjectId(String(timeSlotId))
                : null;
        let resolvedSlotLabel = trimmedTimeSlot;

        if (resolvedSlotId) {
            const slotDoc = await TimeSlot.findById(resolvedSlotId);
            if (!slotDoc) return res.status(404).json({ message: 'Time slot not found' });
            resolvedSlotLabel = slotDoc.label;
        }

        const reservationId = await generateReservationId(dateStr);
        const reservation = await Reservation.create({
            reservationId,
            userId: req.user?.id || null,
            name: trimmedName,
            phone: trimmedPhone,
            email: typeof email === 'string' ? email.toLowerCase().trim() : '',
            guests: guestCount,
            date: dateStr,
            timeSlotId: resolvedSlotId,
            timeSlot: resolvedSlotLabel,
            preferredSeating: typeof preferredSeating === 'string' ? preferredSeating.trim() : 'Any',
            specialRequest: typeof specialRequest === 'string' ? specialRequest.trim() : '',
            status: 'Pending',
            seatsHeld: true,
        });

        req.io?.emit('newReservation', reservation);
        res.status(201).json(reservation);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getMyReservations = async (req, res) => {
    try {
        const reservations = await Reservation.find({ userId: req.user.id }).sort({
            date: 1,
            createdAt: -1,
        });
        res.status(200).json(reservations);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAllReservations = async (req, res) => {
    try {
        const filter = {};
        if (req.query.date) {
            const d = String(req.query.date).trim();
            if (!DATE_KEY_REGEX.test(d)) {
                return res.status(400).json({ message: 'Invalid date filter (expected YYYY-MM-DD)' });
            }
            filter.date = d;
        }
        if (req.query.status && req.query.status !== 'All') {
            const status = String(req.query.status).trim();
            if (!VALID_RESERVATION_STATUSES.includes(status)) {
                return res.status(400).json({ message: 'Invalid status filter' });
            }
            filter.status = status;
        }
        if (req.query.search) {
            const q = String(req.query.search).trim();
            const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [{ reservationId: regex }, { name: regex }, { phone: regex }, { email: regex }];
        }

        const reservations = await Reservation.find(filter)
            .populate('customerId', 'name phone email totalReservations')
            .populate('timeSlotId', 'label startTime endTime')
            .populate('seatId', 'seatNumber area category capacity shape')
            .sort({ createdAt: -1 });

        res.status(200).json(reservations);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const approveReservation = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid reservation ID' });
        }
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: 'Reservation not found' });

        if (!reservation.seatsHeld && reservation.timeSlotId) {
            if (reservation.seatId) {
                const slotDoc = await TimeSlot.findById(reservation.timeSlotId);
                if (slotDoc) {
                    const conflict = await checkTableOverlapConflict({
                        date: reservation.date,
                        timeSlot: slotDoc,
                        seatId: reservation.seatId,
                        excludeReservationId: reservation._id,
                    });
                    if (conflict.conflict) {
                        return res.status(409).json({ message: conflict.message });
                    }
                }
            }
            const availability = await getSlotAvailability({
                date: reservation.date,
                timeSlotId: reservation.timeSlotId,
                requestedGuests: reservation.guests,
            });
            if (availability.error || !availability.canBook) {
                return res.status(400).json({
                    message: availability.message || 'Not enough seats available to approve this reservation',
                });
            }
            const { acquired } = await acquireSeatsAtomically({
                date: reservation.date,
                timeSlotId: reservation.timeSlotId,
                guests: reservation.guests,
                maxCapacity: availability.totalCapacity,
            });
            if (!acquired) return res.status(409).json({ message: 'Not enough seats remaining for this slot' });
            reservation.seatsHeld = true;
        }

        reservation.status = 'Approved';
        reservation.reviewedBy = req.admin?._id || null;
        if (req.body?.adminNote !== undefined) {
            reservation.adminNote = String(req.body.adminNote).trim();
        }

        const updated = await reservation.save();
        await emitReservationUpdate(req.io, updated);
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const rejectReservation = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid reservation ID' });
        }
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: 'Reservation not found' });

        if (reservation.seatsHeld && reservation.timeSlotId) {
            await releaseSeatsAtomically({
                date: reservation.date,
                timeSlotId: reservation.timeSlotId,
                guests: reservation.guests,
            });
            reservation.seatsHeld = false;
        }

        reservation.status = 'Rejected';
        reservation.reviewedBy = req.admin?._id || null;
        if (req.body?.adminNote !== undefined) {
            reservation.adminNote = String(req.body.adminNote).trim();
        }

        const updated = await reservation.save();
        await emitReservationUpdate(req.io, updated);
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateReservationStatus = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid reservation ID' });
        }
        const { status, adminNote } = req.body || {};
        if (!VALID_RESERVATION_STATUSES.includes(status)) {
            return res.status(400).json({
                message: `Invalid status. Allowed values: ${VALID_RESERVATION_STATUSES.join(', ')}`,
            });
        }

        if (status === 'Approved' || status === 'Confirmed') {
            req.body = { adminNote };
            return approveReservation(req, res);
        }
        if (status === 'Rejected') {
            req.body = { adminNote };
            return rejectReservation(req, res);
        }

        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: 'Reservation not found' });

        if (status === 'Cancelled' && reservation.seatsHeld && reservation.timeSlotId) {
            await releaseSeatsAtomically({
                date: reservation.date,
                timeSlotId: reservation.timeSlotId,
                guests: reservation.guests,
            });
            reservation.seatsHeld = false;
        }

        reservation.status = status;
        if (adminNote !== undefined) reservation.adminNote = String(adminNote).trim();
        if (req.admin?._id) reservation.reviewedBy = req.admin._id;

        const updated = await reservation.save();
        await emitReservationUpdate(req.io, updated);
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const editReservation = async (req, res) => {
    let mutexAcquired = false;
    let mutexArgs = null;
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid reservation ID' });
        }
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: 'Reservation not found' });

        const {
            name,
            phone,
            email,
            date,
            timeSlotId,
            seatId,
            guests,
            preferredSeating,
            specialRequest,
            adminNote,
        } = req.body || {};
        const newDate = date ? String(date).trim() : reservation.date;
        const newSlotId =
            timeSlotId && mongoose.Types.ObjectId.isValid(String(timeSlotId))
                ? new mongoose.Types.ObjectId(String(timeSlotId))
                : reservation.timeSlotId;
        const newSeatId =
            seatId === null || seatId === ''
                ? null
                : seatId && mongoose.Types.ObjectId.isValid(String(seatId))
                  ? new mongoose.Types.ObjectId(String(seatId))
                  : reservation.seatId;
        const newGuests = guests !== undefined ? Number(guests) : reservation.guests;

        if (!DATE_KEY_REGEX.test(newDate)) {
            return res.status(400).json({ message: 'Invalid date format (YYYY-MM-DD)' });
        }
        if (!Number.isInteger(newGuests) || newGuests < 1) {
            return res.status(400).json({ message: 'Guests must be a positive integer' });
        }

        let targetSeatDoc = null;
        if (newSeatId) {
            targetSeatDoc = await Seat.findById(newSeatId);
            if (!targetSeatDoc) return res.status(404).json({ message: 'Selected table not found' });
            if (!targetSeatDoc.isAvailable) {
                return res.status(400).json({ message: `Table ${targetSeatDoc.seatNumber} is currently unavailable` });
            }
            if (targetSeatDoc.capacity < newGuests) {
                return res.status(400).json({
                    message: `Table ${targetSeatDoc.seatNumber} capacity (${targetSeatDoc.capacity}) is smaller than ${newGuests} guests`,
                });
            }
            if (newSlotId) {
                const slotDoc = await TimeSlot.findById(newSlotId);
                if (!slotDoc) return res.status(404).json({ message: 'Time slot not found' });

                mutexArgs = { date: newDate, seatId: targetSeatDoc._id };
                mutexAcquired = await acquireTableMutex(mutexArgs);
                if (!mutexAcquired) {
                    return res.status(409).json({ message: 'Table is currently being updated. Please retry.' });
                }

                const conflict = await checkTableOverlapConflict({
                    date: newDate,
                    timeSlot: slotDoc,
                    seatId: targetSeatDoc._id,
                    excludeReservationId: reservation._id,
                });
                if (conflict.conflict) {
                    return res.status(409).json({ message: conflict.message });
                }
            }
        }

        const slotChanged =
            newDate !== reservation.date ||
            String(newSlotId) !== String(reservation.timeSlotId) ||
            newGuests !== reservation.guests;

        if (slotChanged && reservation.seatsHeld && reservation.timeSlotId) {
            await releaseSeatsAtomically({
                date: reservation.date,
                timeSlotId: reservation.timeSlotId,
                guests: reservation.guests,
            });
            reservation.seatsHeld = false;

            if (newSlotId) {
                const availability = await getSlotAvailability({
                    date: newDate,
                    timeSlotId: newSlotId,
                    requestedGuests: newGuests,
                });
                if (availability.error || !availability.canBook) {
                    await acquireSeatsAtomically({
                        date: reservation.date,
                        timeSlotId: reservation.timeSlotId,
                        guests: reservation.guests,
                        maxCapacity: 9999,
                    }).catch(() => {});
                    reservation.seatsHeld = true;
                    return res.status(400).json({
                        message: availability.message || 'Not enough seats in target slot',
                    });
                }
                const { acquired } = await acquireSeatsAtomically({
                    date: newDate,
                    timeSlotId: newSlotId,
                    guests: newGuests,
                    maxCapacity: availability.totalCapacity,
                });
                if (!acquired) return res.status(409).json({ message: 'Target time slot capacity exceeded' });
                reservation.seatsHeld = true;
                reservation.timeSlot = availability.timeSlotLabel;
            }
        }

        const previousSnapshot = buildReservationSnapshot(reservation);
        const tableChanged =
            seatId !== undefined &&
            String(targetSeatDoc?._id || '') !== String(reservation.seatId || '');

        if (name !== undefined) reservation.name = String(name).trim();
        if (phone !== undefined) reservation.phone = String(phone).trim();
        if (email !== undefined) reservation.email = String(email).toLowerCase().trim();
        reservation.date = newDate;
        reservation.timeSlotId = newSlotId;
        reservation.guests = newGuests;
        if (seatId !== undefined) {
            reservation.seatId = targetSeatDoc?._id || null;
            reservation.seatIds = targetSeatDoc ? [targetSeatDoc._id] : [];
            reservation.tableNumber = targetSeatDoc?.seatNumber || '';
            reservation.tableCapacity = targetSeatDoc?.capacity || null;
        }
        if (preferredSeating !== undefined) reservation.preferredSeating = String(preferredSeating).trim();
        if (specialRequest !== undefined) reservation.specialRequest = String(specialRequest).trim();
        if (adminNote !== undefined) reservation.adminNote = String(adminNote).trim();

        if (slotChanged || tableChanged || preferredSeating !== undefined) {
            if (!reservation.originalDetails) {
                reservation.originalDetails = previousSnapshot;
            }
            reservation.modificationHistory.push({
                modifiedAt: new Date(),
                modifiedBy: 'admin',
                previous: previousSnapshot,
                updated: buildReservationSnapshot(reservation),
            });
            reservation.modificationCount = (reservation.modificationCount || 0) + 1;
            reservation.lastModifiedAt = new Date();
        }

        const updated = await reservation.save();
        await emitReservationUpdate(req.io, updated);
        res.status(200).json(updated);
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'That table is already booked for this time slot' });
        }
        res.status(500).json({ message: error.message });
    } finally {
        if (mutexAcquired && mutexArgs) {
            await releaseTableMutex(mutexArgs);
        }
    }
};

export const deleteReservation = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid reservation ID' });
        }
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: 'Reservation not found' });

        if (reservation.seatsHeld && reservation.timeSlotId) {
            await releaseSeatsAtomically({
                date: reservation.date,
                timeSlotId: reservation.timeSlotId,
                guests: reservation.guests,
            });
        }

        await reservation.deleteOne();
        await emitReservationUpdate(req.io, reservation);
        res.status(200).json({ message: 'Reservation deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const cancelReservation = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid reservation ID' });
        }
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: 'Reservation not found' });

        const isOwner = reservation.userId?.toString() === req.user.id;
        const isAdmin = req.user.role === 'admin';
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ message: 'Not authorized to cancel this reservation' });
        }
        if (reservation.status === 'Completed') {
            return res.status(400).json({ message: 'Completed reservations cannot be cancelled' });
        }
        if (reservation.status === 'Cancelled') {
            return res.status(400).json({ message: 'Reservation is already cancelled' });
        }

        if (reservation.seatsHeld && reservation.timeSlotId) {
            await releaseSeatsAtomically({
                date: reservation.date,
                timeSlotId: reservation.timeSlotId,
                guests: reservation.guests,
            });
            reservation.seatsHeld = false;
        }

        reservation.status = 'Cancelled';
        const updatedReservation = await reservation.save();
        await emitReservationUpdate(req.io, updatedReservation);
        res.status(200).json(updatedReservation);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const notifyReservationCustomer = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid reservation ID' });
        }
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: 'Reservation not found' });

        const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
        const text = rawMessage || 'Your table is empty and ready for you!';

        reservation.adminNote = text;
        if (req.admin?._id) reservation.reviewedBy = req.admin._id;
        const updated = await reservation.save();

        const notification = await Notification.create({
            title: `Table Update (${reservation.reservationId || reservation.name})`,
            message: `${reservation.name}: ${text}`,
            type: 'reservation',
            audience: 'public',
            reservationId: reservation._id,
        });

        req.io?.emit('customerTableMessage', {
            _id: reservation._id,
            reservationId: reservation.reservationId,
            name: reservation.name,
            message: text,
            createdAt: notification.createdAt,
        });
        await emitReservationUpdate(req.io, updated);
        req.io?.emit('siteUpdated');

        res.status(200).json({
            message: 'Customer table message sent.',
            reservation: updated,
            notification,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAllCustomers = async (_req, res) => {
    try {
        const customers = await Customer.find().sort({ lastReservationAt: -1, createdAt: -1 });
        res.status(200).json(customers);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// POST /api/public/reservations/manage/verify
export const verifyAndGetManagedReservation = async (req, res) => {
    try {
        const { reservationId, verification, email, phone } = req.body || {};
        const code = String(reservationId || '').trim();
        const contactInput = String(verification || email || phone || '').trim();

        if (!code || !contactInput) {
            return res.status(400).json({
                message: 'Reservation ID and your registered email or mobile number are required.',
            });
        }

        const reservation = await findReservationByIdentifier(code);
        const authUser = extractAuthUser(req);

        if (
            !reservation ||
            !verifyReservationOwnership(reservation, {
                verification,
                email,
                phone,
                authUser,
            })
        ) {
            return res.status(404).json({
                message: 'Reservation not found or verification details do not match.',
            });
        }

        const manageToken = issueManageToken(reservation);
        res.status(200).json({
            reservation: sanitizeReservationForCustomer(reservation),
            manageToken,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// PUT /api/reservations/:reservationId  (and PUT /api/public/reservations/:reservationId)
export const modifyCustomerReservation = async (req, res) => {
    let newSlotLockAcquired = false;
    let newSlotLockArgs = null;
    const acquiredMutexes = [];

    try {
        const identifier = req.params.reservationId || req.params.id;
        const reservation = await findReservationByIdentifier(identifier);

        if (!reservation) {
            return res.status(404).json({ message: 'Reservation not found.' });
        }

        const manageToken = extractManageToken(req);
        const authUser = extractAuthUser(req);
        const {
            verification,
            email,
            phone,
            date,
            timeSlotId,
            guests,
            seatId,
            seatIds,
            preferredSeating,
            specialRequest,
            sessionId,
        } = req.body || {};

        const authorized = verifyReservationOwnership(reservation, {
            verification,
            email,
            phone,
            manageToken,
            authUser,
        });

        if (!authorized) {
            return res.status(403).json({
                message: 'Ownership verification failed. Please verify with your registered email or phone number.',
            });
        }

        if (!MODIFIABLE_STATUSES.includes(reservation.status)) {
            return res.status(400).json({
                message: `Cannot modify a reservation with status "${reservation.status}". Only Pending, Approved, or Confirmed reservations can be modified.`,
            });
        }

        const previousSnapshot = buildReservationSnapshot(reservation);

        const newDate = date !== undefined ? String(date).trim() : reservation.date;
        if (!DATE_KEY_REGEX.test(newDate)) {
            return res.status(400).json({ message: 'Invalid reservation date format (expected YYYY-MM-DD).' });
        }
        if (newDate < getTodayDateKey()) {
            return res.status(400).json({ message: 'Reservation date cannot be in the past.' });
        }

        const newGuests = guests !== undefined ? Number(guests) : reservation.guests;
        if (!Number.isInteger(newGuests) || newGuests < 1) {
            return res.status(400).json({ message: 'Number of guests must be a positive integer (>= 1).' });
        }

        const targetSlotIdRaw = timeSlotId || reservation.timeSlotId;
        if (!targetSlotIdRaw || !mongoose.Types.ObjectId.isValid(String(targetSlotIdRaw))) {
            return res.status(400).json({ message: 'Valid time slot is required.' });
        }
        const newSlotId = new mongoose.Types.ObjectId(String(targetSlotIdRaw));
        const slotDoc = await TimeSlot.findById(newSlotId);
        if (!slotDoc || !slotDoc.isActive) {
            return res.status(404).json({ message: 'Selected time slot is unavailable.' });
        }

        const activeTablesCount = await Seat.countDocuments({ isAvailable: true });
        let rawSeatIds = [];
        if (Array.isArray(seatIds)) {
            rawSeatIds = seatIds;
        } else if (seatId !== undefined) {
            rawSeatIds = seatId ? [seatId] : [];
        } else if (Array.isArray(reservation.seatIds) && reservation.seatIds.length > 0) {
            rawSeatIds = reservation.seatIds;
        } else if (reservation.seatId) {
            rawSeatIds = [reservation.seatId];
        }

        const uniqueSeatIds = [...new Set(rawSeatIds.map((id) => String(id).trim()).filter(Boolean))].sort();
        let targetSeats = [];

        if (uniqueSeatIds.length > 0) {
            for (const sid of uniqueSeatIds) {
                if (!mongoose.Types.ObjectId.isValid(sid)) {
                    return res.status(400).json({ message: 'Invalid table selected.' });
                }
            }
            targetSeats = await Seat.find({ _id: { $in: uniqueSeatIds } });
            if (targetSeats.length !== uniqueSeatIds.length) {
                return res.status(404).json({ message: 'One or more selected tables were not found.' });
            }
            for (const seat of targetSeats) {
                if (!seat.isAvailable) {
                    return res.status(400).json({
                        message: `Table ${seat.seatNumber} is currently unavailable.`,
                    });
                }
            }
            const totalTableCapacity = targetSeats.reduce((sum, s) => sum + Number(s.capacity || 0), 0);
            if (totalTableCapacity < newGuests) {
                return res.status(400).json({
                    message: `Selected table capacity (${totalTableCapacity} seats) is insufficient for ${newGuests} guests.`,
                });
            }
        } else if (activeTablesCount > 0) {
            return res.status(400).json({
                message: 'Please select an available table from the floor plan.',
            });
        }

        const trimmedSession = typeof sessionId === 'string' ? sessionId.trim() : '';

        // Step 1: Acquire atomic table mutexes & verify no overlap conflicts BEFORE touching old reservation
        let overlappingSlotIds = [newSlotId];
        for (const seat of targetSeats) {
            const mutexArgs = { date: newDate, seatId: seat._id };
            const acquired = await acquireTableMutex(mutexArgs);
            if (!acquired) {
                return res.status(409).json({
                    message: `Table ${seat.seatNumber} is currently being booked by another guest. Please retry.`,
                });
            }
            acquiredMutexes.push(mutexArgs);

            const conflict = await checkTableOverlapConflict({
                date: newDate,
                timeSlot: slotDoc,
                seatId: seat._id,
                excludeReservationId: reservation._id,
                sessionId: trimmedSession,
            });
            if (conflict.conflict) {
                const latestTables = await getTablesAvailability({
                    date: newDate,
                    timeSlotId: newSlotId,
                    requestedGuests: newGuests,
                    sessionId: trimmedSession,
                    excludeReservationId: reservation._id,
                }).catch(() => null);
                return res.status(409).json({
                    message: conflict.message,
                    tablesData: latestTables,
                });
            }
            overlappingSlotIds = conflict.overlappingSlotIds;
        }

        // Step 2: Acquire new slot capacity BEFORE releasing old slot capacity
        const slotChanged =
            newDate !== previousSnapshot.date ||
            String(newSlotId) !== String(previousSnapshot.timeSlotId || '');
        const origGuests = Number(previousSnapshot.guests || 0);
        const origSeatsHeld = Boolean(reservation.seatsHeld && previousSnapshot.timeSlotId);

        if (slotChanged || !origSeatsHeld) {
            const availability = await getSlotAvailability({
                date: newDate,
                timeSlotId: newSlotId,
                requestedGuests: newGuests,
            });
            if (availability.error || !availability.canBook) {
                return res.status(400).json({
                    message: availability.message || 'Not enough seats available for the selected date and time slot.',
                });
            }
            newSlotLockArgs = {
                date: newDate,
                timeSlotId: newSlotId,
                guests: newGuests,
                maxCapacity: availability.totalCapacity,
            };
            const { acquired } = await acquireSeatsAtomically(newSlotLockArgs);
            if (!acquired) {
                return res.status(409).json({
                    message: 'Not enough seats remaining in the selected time slot.',
                });
            }
            newSlotLockAcquired = true;
        } else if (newGuests > origGuests) {
            const delta = newGuests - origGuests;
            const availability = await getSlotAvailability({
                date: newDate,
                timeSlotId: newSlotId,
                requestedGuests: delta,
            });
            if (availability.error || !availability.canBook) {
                return res.status(400).json({
                    message: availability.message || `Not enough seats available to increase to ${newGuests} guests.`,
                });
            }
            newSlotLockArgs = {
                date: newDate,
                timeSlotId: newSlotId,
                guests: delta,
                maxCapacity: availability.totalCapacity,
            };
            const { acquired } = await acquireSeatsAtomically(newSlotLockArgs);
            if (!acquired) {
                return res.status(409).json({
                    message: `Not enough seats remaining to accommodate ${newGuests} guests.`,
                });
            }
            newSlotLockAcquired = true;
        }

        // Step 3: Update the existing Reservation document and record history
        const totalTableCapacity =
            targetSeats.length > 0
                ? targetSeats.reduce((sum, s) => sum + Number(s.capacity || 0), 0)
                : null;
        const newTableNumber = targetSeats.map((s) => s.seatNumber).join(', ');
        const newPreferredSeating =
            typeof preferredSeating === 'string' && preferredSeating.trim()
                ? preferredSeating.trim()
                : reservation.preferredSeating;
        const newSpecialRequest =
            specialRequest !== undefined ? String(specialRequest).trim() : reservation.specialRequest;

        const updatedSnapshot = {
            date: newDate,
            timeSlotId: newSlotId,
            timeSlot: slotDoc.label,
            guests: newGuests,
            seatId: targetSeats[0]?._id || null,
            seatIds: targetSeats.map((s) => s._id),
            tableNumber: newTableNumber,
            tableCapacity: totalTableCapacity,
            preferredSeating: newPreferredSeating,
            specialRequest: newSpecialRequest,
        };

        if (!reservation.originalDetails) {
            reservation.originalDetails = previousSnapshot;
        }
        reservation.modificationHistory.push({
            modifiedAt: new Date(),
            modifiedBy: 'customer',
            previous: previousSnapshot,
            updated: updatedSnapshot,
        });
        reservation.modificationCount = (reservation.modificationCount || 0) + 1;
        reservation.lastModifiedAt = new Date();

        reservation.date = newDate;
        reservation.timeSlotId = newSlotId;
        reservation.timeSlot = slotDoc.label;
        reservation.guests = newGuests;
        reservation.seatId = updatedSnapshot.seatId;
        reservation.seatIds = updatedSnapshot.seatIds;
        reservation.tableNumber = newTableNumber;
        reservation.tableCapacity = totalTableCapacity;
        reservation.preferredSeating = newPreferredSeating;
        reservation.specialRequest = newSpecialRequest;
        reservation.seatsHeld = true;

        const saved = await reservation.save();

        // Step 4: ONLY AFTER save succeeds, release old slot seats & temp holds
        if (origSeatsHeld) {
            if (slotChanged) {
                await releaseSeatsAtomically({
                    date: previousSnapshot.date,
                    timeSlotId: previousSnapshot.timeSlotId,
                    guests: origGuests,
                }).catch(() => {});
            } else if (newGuests < origGuests) {
                await releaseSeatsAtomically({
                    date: newDate,
                    timeSlotId: newSlotId,
                    guests: origGuests - newGuests,
                }).catch(() => {});
            }
        }

        if (targetSeats.length > 0) {
            await TableHold.deleteMany({
                kind: 'hold',
                date: newDate,
                seatId: { $in: targetSeats.map((s) => s._id) },
                timeSlotId: { $in: overlappingSlotIds },
            }).catch(() => {});
            if (trimmedSession) {
                await TableHold.deleteMany({
                    kind: 'hold',
                    date: newDate,
                    sessionId: trimmedSession,
                }).catch(() => {});
            }
        }

        const adminNotification = await Notification.create({
            title: `Reservation Modified (${saved.reservationId})`,
            message: `${saved.name} updated ${saved.reservationId}: ${
                previousSnapshot.tableNumber || 'No table'
            } (${previousSnapshot.guests} guests, ${previousSnapshot.date} ${
                previousSnapshot.timeSlot
            }) → ${saved.tableNumber || 'No table'} (${saved.guests} guests, ${saved.date} ${
                saved.timeSlot
            }).`,
            type: 'reservation',
            audience: 'admin',
            reservationId: saved._id,
        }).catch(() => null);

        if (slotChanged && previousSnapshot.date && previousSnapshot.timeSlotId) {
            req.io?.emit('tableAvailabilityUpdated', {
                date: previousSnapshot.date,
                timeSlotId: String(previousSnapshot.timeSlotId),
            });
            const oldAvail = await getSlotAvailability({
                date: previousSnapshot.date,
                timeSlotId: previousSnapshot.timeSlotId,
                requestedGuests: 1,
            }).catch(() => null);
            if (oldAvail && !oldAvail.error) {
                req.io?.emit('availabilityUpdated', oldAvail);
            }
        }

        if (adminNotification) {
            req.io?.emit('adminNotification', adminNotification);
        }
        await emitReservationUpdate(req.io, saved);

        const [updatedAvailability, updatedTables] = await Promise.all([
            getSlotAvailability({
                date: saved.date,
                timeSlotId: saved.timeSlotId,
                requestedGuests: 1,
            }).catch(() => null),
            getTablesAvailability({
                date: saved.date,
                timeSlotId: saved.timeSlotId,
                requestedGuests: saved.guests,
                sessionId: trimmedSession,
                excludeReservationId: saved._id,
            }).catch(() => null),
        ]);

        const refreshedManageToken = issueManageToken(saved);

        res.status(200).json({
            message: 'Your reservation has been updated successfully!',
            reservation: sanitizeReservationForCustomer(saved),
            manageToken: refreshedManageToken,
            availability: updatedAvailability,
            tablesData: updatedTables,
        });
    } catch (error) {
        if (newSlotLockAcquired && newSlotLockArgs) {
            await releaseSeatsAtomically(newSlotLockArgs).catch(() => {});
        }
        if (error?.code === 11000) {
            return res.status(409).json({
                message: 'That table was just booked for this time slot. Your original reservation has been preserved.',
            });
        }
        res.status(500).json({ message: error.message });
    } finally {
        for (const mutexArgs of acquiredMutexes) {
            await releaseTableMutex(mutexArgs);
        }
    }
};

