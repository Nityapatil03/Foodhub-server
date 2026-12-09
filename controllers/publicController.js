import mongoose from 'mongoose';
import Customer from '../models/Customer.js';
import Gallery from '../models/Gallery.js';
import Notification from '../models/Notification.js';
import Reservation from '../models/Reservation.js';
import Review from '../models/Review.js';
import Seat from '../models/Seat.js';
import Service from '../models/Service.js';
import TableHold from '../models/TableHold.js';
import TimeSlot from '../models/TimeSlot.js';
import {
    DATE_KEY_REGEX,
    acquireSeatsAtomically,
    acquireTableMutex,
    checkTableOverlapConflict,
    generateReservationId,
    getOrCreateSettings,
    getSlotAvailability,
    getTablesAvailability,
    getTodayDateKey,
    holdTableAtomically,
    releaseSeatsAtomically,
    releaseTableHold,
    releaseTableMutex,
} from '../utils/availabilityHelper.js';
import { decodeManageToken } from '../utils/reservationManageHelper.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const getPublicSiteData = async (_req, res) => {
    try {
        const settings = await getOrCreateSettings();
        const [services, gallery, reviews, timeSlots, seats, notifications] = await Promise.all([
            Service.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 }),
            Gallery.find({ isActive: true }).sort({ createdAt: -1 }),
            Review.find({ isApproved: true }).sort({ createdAt: -1 }),
            TimeSlot.find({ isActive: true }).sort({ sortOrder: 1, startTime: 1 }),
            Seat.find({ isAvailable: true }).sort({ seatNumber: 1 }),
            Notification.find({ audience: 'public', isActive: true }).sort({ createdAt: -1 }).limit(5),
        ]);

        const seatingCategories = Array.from(
            seats
                .reduce((map, seat) => {
                    const current = map.get(seat.category) || {
                        category: seat.category,
                        seats: 0,
                        capacity: 0,
                    };
                    current.seats += 1;
                    current.capacity += seat.capacity;
                    map.set(seat.category, current);
                    return map;
                }, new Map())
                .values()
        );

        res.status(200).json({
            settings,
            services,
            gallery,
            reviews,
            timeSlots,
            seatingCategories,
            availableSeatsCount: seats.reduce((sum, s) => sum + s.capacity, 0),
            notifications,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const checkSeatAvailability = async (req, res) => {
    try {
        const date = req.query.date ? String(req.query.date).trim() : getTodayDateKey();
        const { timeSlotId, guests } = req.query;

        if (!DATE_KEY_REGEX.test(date)) {
            return res.status(400).json({ message: 'Invalid date format (expected YYYY-MM-DD)' });
        }
        if (!timeSlotId || !mongoose.Types.ObjectId.isValid(String(timeSlotId))) {
            return res.status(400).json({ message: 'Valid timeSlotId is required' });
        }

        const availability = await getSlotAvailability({
            date,
            timeSlotId: new mongoose.Types.ObjectId(String(timeSlotId)),
            requestedGuests: guests ? Number(guests) : 1,
        });

        if (availability.error) return res.status(404).json({ message: availability.error });
        res.status(200).json(availability);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getPublicTables = async (req, res) => {
    try {
        const date = req.query.date ? String(req.query.date).trim() : getTodayDateKey();
        const { timeSlotId, guests, sessionId, allowCombine, manageToken } = req.query;

        if (!DATE_KEY_REGEX.test(date)) {
            return res.status(400).json({ message: 'Invalid date format (expected YYYY-MM-DD)' });
        }
        if (timeSlotId && !mongoose.Types.ObjectId.isValid(String(timeSlotId))) {
            return res.status(400).json({ message: 'Valid timeSlotId is required' });
        }

        const decodedManage = decodeManageToken(manageToken);
        const excludeReservationId =
            decodedManage?.id && mongoose.Types.ObjectId.isValid(decodedManage.id)
                ? new mongoose.Types.ObjectId(decodedManage.id)
                : null;

        const result = await getTablesAvailability({
            date,
            timeSlotId: timeSlotId ? new mongoose.Types.ObjectId(String(timeSlotId)) : null,
            requestedGuests: guests ? Number(guests) : 1,
            sessionId: typeof sessionId === 'string' ? sessionId.trim() : '',
            allowCombine: allowCombine === 'true',
            excludeReservationId,
        });

        if (result.error) return res.status(404).json({ message: result.error });
        res.status(200).json(result);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const selectPublicTable = async (req, res) => {
    try {
        const { date, timeSlotId, seatId, sessionId, guests, multiSelect, manageToken } = req.body || {};
        const trimmedDate = typeof date === 'string' ? date.trim() : '';
        const trimmedSession = typeof sessionId === 'string' ? sessionId.trim() : '';

        if (!DATE_KEY_REGEX.test(trimmedDate)) {
            return res.status(400).json({ message: 'Invalid date format (expected YYYY-MM-DD)' });
        }
        if (trimmedDate < getTodayDateKey()) {
            return res.status(400).json({ message: 'Reservation date cannot be in the past' });
        }
        if (!timeSlotId || !mongoose.Types.ObjectId.isValid(String(timeSlotId))) {
            return res.status(400).json({ message: 'Valid timeSlotId is required' });
        }
        if (!seatId || !mongoose.Types.ObjectId.isValid(String(seatId))) {
            return res.status(400).json({ message: 'Valid table selection is required' });
        }
        if (!trimmedSession) {
            return res.status(400).json({ message: 'Session ID is required to hold a table' });
        }

        const guestCount = guests ? Number(guests) : 1;
        if (!Number.isInteger(guestCount) || guestCount < 1) {
            return res.status(400).json({ message: 'Guests must be at least 1' });
        }

        const decodedManage = decodeManageToken(manageToken);
        const excludeReservationId =
            decodedManage?.id && mongoose.Types.ObjectId.isValid(decodedManage.id)
                ? new mongoose.Types.ObjectId(decodedManage.id)
                : null;

        const holdResult = await holdTableAtomically({
            date: trimmedDate,
            timeSlotId: new mongoose.Types.ObjectId(String(timeSlotId)),
            seatId: new mongoose.Types.ObjectId(String(seatId)),
            sessionId: trimmedSession,
            guests: guestCount,
            multiSelect: Boolean(multiSelect),
            excludeReservationId,
        });

        if (holdResult.status !== 200) {
            const latestTables = await getTablesAvailability({
                date: trimmedDate,
                timeSlotId: new mongoose.Types.ObjectId(String(timeSlotId)),
                requestedGuests: guestCount,
                sessionId: trimmedSession,
                allowCombine: Boolean(multiSelect),
                excludeReservationId,
            }).catch(() => null);
            return res.status(holdResult.status).json({
                message: holdResult.message,
                tablesData: latestTables,
            });
        }

        const updatedTables = await getTablesAvailability({
            date: trimmedDate,
            timeSlotId: holdResult.timeSlot._id,
            requestedGuests: guestCount,
            sessionId: trimmedSession,
            allowCombine: Boolean(multiSelect),
            excludeReservationId,
        });

        req.io?.emit('tableAvailabilityUpdated', {
            date: trimmedDate,
            timeSlotId: String(holdResult.timeSlot._id),
        });

        res.status(200).json({
            message: `Table ${holdResult.seat.seatNumber} held for 5 minutes.`,
            hold: holdResult.hold,
            tablesData: updatedTables,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const releasePublicTable = async (req, res) => {
    try {
        const { date, timeSlotId, seatId, sessionId, guests, multiSelect, manageToken } = req.body || {};
        const trimmedDate = typeof date === 'string' ? date.trim() : '';
        const trimmedSession = typeof sessionId === 'string' ? sessionId.trim() : '';

        if (!DATE_KEY_REGEX.test(trimmedDate) || !trimmedSession) {
            return res.status(400).json({ message: 'Valid date and sessionId are required' });
        }

        await releaseTableHold({
            date: trimmedDate,
            seatId: seatId && mongoose.Types.ObjectId.isValid(String(seatId))
                ? new mongoose.Types.ObjectId(String(seatId))
                : null,
            sessionId: trimmedSession,
        });

        req.io?.emit('tableAvailabilityUpdated', {
            date: trimmedDate,
            timeSlotId: timeSlotId ? String(timeSlotId) : null,
        });

        const decodedManage = decodeManageToken(manageToken);
        const excludeReservationId =
            decodedManage?.id && mongoose.Types.ObjectId.isValid(decodedManage.id)
                ? new mongoose.Types.ObjectId(decodedManage.id)
                : null;

        let tablesData = null;
        if (timeSlotId && mongoose.Types.ObjectId.isValid(String(timeSlotId))) {
            tablesData = await getTablesAvailability({
                date: trimmedDate,
                timeSlotId: new mongoose.Types.ObjectId(String(timeSlotId)),
                requestedGuests: guests ? Number(guests) : 1,
                sessionId: trimmedSession,
                allowCombine: Boolean(multiSelect),
                excludeReservationId,
            });
        }

        res.status(200).json({ message: 'Table selection cleared', tablesData });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createPublicReservation = async (req, res) => {
    let lockAcquired = false;
    let lockArgs = null;
    const acquiredMutexes = [];

    try {
        const {
            name,
            phone,
            email,
            date,
            timeSlotId,
            guests,
            seatId,
            seatIds,
            sessionId,
            preferredSeating,
            specialRequest,
        } = req.body || {};

        const trimmedName = typeof name === 'string' ? name.trim() : '';
        const trimmedPhone = phone !== undefined && phone !== null ? String(phone).trim() : '';
        const normalizedEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';
        const trimmedDate = typeof date === 'string' ? date.trim() : '';
        const trimmedSession = typeof sessionId === 'string' ? sessionId.trim() : '';
        const guestCount = Number(guests);

        if (!trimmedName || !trimmedPhone || !normalizedEmail || !trimmedDate || !timeSlotId) {
            return res.status(400).json({
                message: 'Name, mobile number, email, date, and time slot are required',
            });
        }
        if (!EMAIL_REGEX.test(normalizedEmail)) {
            return res.status(400).json({ message: 'Please enter a valid email address' });
        }
        if (trimmedPhone.length < 7) {
            return res.status(400).json({ message: 'Please enter a valid mobile number' });
        }
        if (!DATE_KEY_REGEX.test(trimmedDate)) {
            return res.status(400).json({ message: 'Invalid date format (expected YYYY-MM-DD)' });
        }
        if (trimmedDate < getTodayDateKey()) {
            return res.status(400).json({ message: 'Reservation date cannot be in the past' });
        }
        if (!Number.isInteger(guestCount) || guestCount < 1) {
            return res.status(400).json({ message: 'Guests must be at least 1' });
        }
        if (!mongoose.Types.ObjectId.isValid(String(timeSlotId))) {
            return res.status(400).json({ message: 'Invalid time slot selected' });
        }

        const slotObjectId = new mongoose.Types.ObjectId(String(timeSlotId));
        const slotDoc = await TimeSlot.findById(slotObjectId);
        if (!slotDoc || !slotDoc.isActive) {
            return res.status(404).json({ message: 'Selected time slot is unavailable' });
        }

        const activeTablesCount = await Seat.countDocuments({ isAvailable: true });
        const rawIds = Array.isArray(seatIds) && seatIds.length > 0 ? seatIds : seatId ? [seatId] : [];
        const uniqueSeatIds = [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))].sort();
        let selectedSeats = [];

        if (uniqueSeatIds.length > 0) {
            for (const sid of uniqueSeatIds) {
                if (!mongoose.Types.ObjectId.isValid(sid)) {
                    return res.status(400).json({ message: 'Invalid table selected' });
                }
            }
            selectedSeats = await Seat.find({ _id: { $in: uniqueSeatIds } });
            if (selectedSeats.length !== uniqueSeatIds.length) {
                return res.status(404).json({ message: 'One or more selected tables were not found' });
            }
            for (const seat of selectedSeats) {
                if (!seat.isAvailable) {
                    return res.status(400).json({ message: `Table ${seat.seatNumber} is currently unavailable.` });
                }
            }
            const totalSelectedCapacity = selectedSeats.reduce((sum, s) => sum + Number(s.capacity || 0), 0);
            if (totalSelectedCapacity < guestCount) {
                return res.status(400).json({
                    message: `Selected table capacity (${totalSelectedCapacity} seats) is smaller than ${guestCount} guests. Please reduce guests or select additional/larger tables.`,
                });
            }
        } else if (activeTablesCount > 0) {
            return res.status(400).json({
                message: 'Please select an available table from the floor plan before submitting.',
            });
        }

        const availability = await getSlotAvailability({
            date: trimmedDate,
            timeSlotId: slotObjectId,
            requestedGuests: guestCount,
        });

        if (availability.error) return res.status(404).json({ message: availability.error });
        if (!availability.canBook) {
            return res.status(400).json({ message: availability.message, availability });
        }

        const duplicate = await Reservation.findOne({
            date: trimmedDate,
            timeSlotId: slotObjectId,
            status: { $in: ['Pending', 'Approved', 'Confirmed'] },
            $or: [{ phone: trimmedPhone }, { email: normalizedEmail }],
        });
        if (duplicate) {
            return res.status(409).json({
                message: `You already have an active reservation (${duplicate.reservationId || 'existing'}) for this date and time slot.`,
            });
        }

        let overlappingSlotIds = [slotObjectId];
        for (const seat of selectedSeats) {
            const mutexArgs = { date: trimmedDate, seatId: seat._id };
            const acquiredMutex = await acquireTableMutex(mutexArgs);
            if (!acquiredMutex) {
                return res.status(409).json({
                    message: `Another guest is currently finalizing a booking for Table ${seat.seatNumber}. Please try again.`,
                });
            }
            acquiredMutexes.push(mutexArgs);

            const conflictCheck = await checkTableOverlapConflict({
                date: trimmedDate,
                timeSlot: slotDoc,
                seatId: seat._id,
                sessionId: trimmedSession,
            });
            if (conflictCheck.conflict) {
                const latestTables = await getTablesAvailability({
                    date: trimmedDate,
                    timeSlotId: slotObjectId,
                    requestedGuests: guestCount,
                    sessionId: trimmedSession,
                    allowCombine: selectedSeats.length > 1,
                }).catch(() => null);
                return res.status(409).json({
                    message: conflictCheck.message,
                    tablesData: latestTables,
                });
            }
            overlappingSlotIds = conflictCheck.overlappingSlotIds;
        }

        lockArgs = {
            date: trimmedDate,
            timeSlotId: slotObjectId,
            guests: guestCount,
            maxCapacity: availability.totalCapacity,
        };
        const { acquired } = await acquireSeatsAtomically(lockArgs);
        if (!acquired) {
            const latest = await getSlotAvailability({
                date: trimmedDate,
                timeSlotId: slotObjectId,
                requestedGuests: guestCount,
            });
            return res.status(409).json({ message: latest.message, availability: latest });
        }
        lockAcquired = true;

        const customer = await Customer.findOneAndUpdate(
            { email: normalizedEmail },
            {
                $set: {
                    name: trimmedName,
                    phone: trimmedPhone,
                    lastReservationAt: new Date(),
                },
                $inc: { totalReservations: 1 },
            },
            { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        );

        const reservationId = await generateReservationId(trimmedDate);

        const totalSelectedCapacity =
            selectedSeats.length > 0
                ? selectedSeats.reduce((sum, s) => sum + Number(s.capacity || 0), 0)
                : null;
        const combinedTableLabel = selectedSeats.map((s) => s.seatNumber).join(', ');

        const resolvedSeating =
            typeof preferredSeating === 'string' && preferredSeating.trim()
                ? preferredSeating.trim()
                : selectedSeats[0]?.area || selectedSeats[0]?.category || 'Any';

        const reservation = await Reservation.create({
            reservationId,
            customerId: customer._id,
            name: trimmedName,
            phone: trimmedPhone,
            email: normalizedEmail,
            date: trimmedDate,
            timeSlotId: slotObjectId,
            timeSlot: availability.timeSlotLabel,
            guests: guestCount,
            seatId: selectedSeats[0]?._id || null,
            seatIds: selectedSeats.map((s) => s._id),
            tableNumber: combinedTableLabel,
            tableCapacity: totalSelectedCapacity,
            preferredSeating: resolvedSeating,
            specialRequest: typeof specialRequest === 'string' ? specialRequest.trim() : '',
            status: 'Pending',
            seatsHeld: true,
        });

        if (selectedSeats.length > 0) {
            await TableHold.deleteMany({
                kind: 'hold',
                date: trimmedDate,
                seatId: { $in: selectedSeats.map((s) => s._id) },
                timeSlotId: { $in: overlappingSlotIds },
            }).catch(() => {});
            if (trimmedSession) {
                await TableHold.deleteMany({
                    kind: 'hold',
                    date: trimmedDate,
                    sessionId: trimmedSession,
                }).catch(() => {});
            }
        }

        const adminNotification = await Notification.create({
            title: 'New Reservation Request',
            message: `${trimmedName} requested ${
                selectedSeats.length > 0
                    ? `Table ${combinedTableLabel} (${guestCount}/${totalSelectedCapacity} seats)`
                    : `a table for ${guestCount}`
            } on ${trimmedDate} (${availability.timeSlotLabel}).`,
            type: 'reservation',
            audience: 'admin',
            reservationId: reservation._id,
        });

        const [updatedAvailability, updatedTables] = await Promise.all([
            getSlotAvailability({
                date: trimmedDate,
                timeSlotId: slotObjectId,
                requestedGuests: 1,
            }),
            getTablesAvailability({
                date: trimmedDate,
                timeSlotId: slotObjectId,
                requestedGuests: guestCount,
                sessionId: trimmedSession,
            }),
        ]);

        req.io?.emit('newReservation', reservation);
        req.io?.emit('adminNotification', adminNotification);
        req.io?.emit('availabilityUpdated', updatedAvailability);
        req.io?.emit('tableAvailabilityUpdated', {
            date: trimmedDate,
            timeSlotId: String(slotObjectId),
        });

        res.status(201).json({
            message: 'Your reservation request has been submitted successfully!',
            reservation,
            availability: updatedAvailability,
            tablesData: updatedTables,
        });
    } catch (error) {
        if (lockAcquired && lockArgs) {
            await releaseSeatsAtomically(lockArgs).catch(() => {});
        }
        if (error?.code === 11000) {
            return res.status(409).json({
                message: 'This table was just booked for this time slot. Please choose another available table.',
            });
        }
        res.status(500).json({ message: error.message });
    } finally {
        for (const mutexArgs of acquiredMutexes) {
            await releaseTableMutex(mutexArgs);
        }
    }
};

export const trackReservationByCode = async (req, res) => {
    try {
        const code = String(req.params.reservationId || '').trim().toUpperCase();
        if (!code) return res.status(400).json({ message: 'Reservation ID is required' });

        const reservation = await Reservation.findOne({ reservationId: code }).select(
            'reservationId name date timeSlot guests seatId tableNumber tableCapacity preferredSeating status adminNote createdAt'
        );
        if (!reservation) {
            return res.status(404).json({ message: `No reservation found with ID ${code}` });
        }

        res.status(200).json(reservation);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const submitPublicReview = async (req, res) => {
    try {
        const { customerName, rating, comment } = req.body || {};
        const trimmedName = typeof customerName === 'string' ? customerName.trim() : '';
        const trimmedComment = typeof comment === 'string' ? comment.trim() : '';
        const numericRating = Number(rating);

        if (!trimmedName || !trimmedComment) {
            return res.status(400).json({ message: 'Your name and review comment are required' });
        }
        if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
            return res.status(400).json({ message: 'Rating must be between 1 and 5' });
        }

        const review = await Review.create({
            customerName: trimmedName,
            rating: numericRating,
            comment: trimmedComment,
            isApproved: false,
        });

        res.status(201).json({
            message: 'Thank you! Your review has been submitted for approval.',
            review,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

