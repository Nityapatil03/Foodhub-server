import Counter from '../models/Counter.js';
import Reservation from '../models/Reservation.js';
import Seat from '../models/Seat.js';
import SlotLock from '../models/SlotLock.js';
import TableHold from '../models/TableHold.js';
import TimeSlot from '../models/TimeSlot.js';
import WebsiteSettings from '../models/WebsiteSettings.js';

export const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const TABLE_HOLD_TTL_MS = 5 * 60 * 1000;
const MUTEX_TTL_MS = 8 * 1000;

export const getTodayDateKey = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

export const parseTimeToMinutes = (timeStr) => {
    if (typeof timeStr !== 'string') return null;
    const raw = timeStr.trim();
    if (!raw) return null;

    const ampmMatch = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampmMatch) {
        let hours = Number(ampmMatch[1]);
        const mins = Number(ampmMatch[2]);
        const period = ampmMatch[3].toUpperCase();
        if (hours < 1 || hours > 12 || mins < 0 || mins > 59) return null;
        if (period === 'PM' && hours !== 12) hours += 12;
        if (period === 'AM' && hours === 12) hours = 0;
        return hours * 60 + mins;
    }

    const match24 = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (match24) {
        const hours = Number(match24[1]);
        const mins = Number(match24[2]);
        if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
        return hours * 60 + mins;
    }

    return null;
};

export const getSlotWindow = (slot) => {
    if (!slot) return { startMinutes: null, endMinutes: null };
    const startMinutes = parseTimeToMinutes(slot.startTime);
    let endMinutes = parseTimeToMinutes(slot.endTime);
    if (startMinutes !== null && endMinutes !== null && endMinutes <= startMinutes) {
        endMinutes += 24 * 60;
    }
    return { startMinutes, endMinutes };
};

export const doWindowsOverlap = (slotA, slotB) => {
    if (!slotA || !slotB) return false;
    const winA = getSlotWindow(slotA);
    const winB = getSlotWindow(slotB);

    if (
        winA.startMinutes === null ||
        winA.endMinutes === null ||
        winB.startMinutes === null ||
        winB.endMinutes === null
    ) {
        return String(slotA._id) === String(slotB._id);
    }

    return winA.startMinutes < winB.endMinutes && winB.startMinutes < winA.endMinutes;
};

export const getOverlappingTimeSlotIds = async (targetSlot) => {
    if (!targetSlot) return [];
    const allSlots = await TimeSlot.find().select('_id startTime endTime');
    const overlapping = allSlots
        .filter((candidate) => doWindowsOverlap(targetSlot, candidate))
        .map((candidate) => candidate._id);

    if (!overlapping.some((id) => String(id) === String(targetSlot._id))) {
        overlapping.push(targetSlot._id);
    }
    return overlapping;
};

export const deriveAreaFromCategory = (category) => {
    if (category === 'Window') return 'Window';
    if (category === 'Outdoor') return 'Outdoor';
    if (category === 'VIP') return 'VIP';
    return 'Indoor';
};

export const getOrCreateSettings = async () => {
    let settings = await WebsiteSettings.findOne({ singletonKey: 'main' });
    if (!settings) {
        settings = await WebsiteSettings.create({ singletonKey: 'main' });
    }
    return settings;
};

export const syncTotalCapacityFromSeats = async () => {
    const seats = await Seat.find();
    if (seats.length === 0) return null;
    const availableCapacity = seats
        .filter((s) => s.isAvailable)
        .reduce((sum, s) => sum + Number(s.capacity || 0), 0);
    const settings = await getOrCreateSettings();
    settings.totalSeatingCapacity = Math.max(0, availableCapacity);
    await settings.save();
    return availableCapacity;
};

export const getReservedSeatsForSlot = async (date, timeSlotId) => {
    const agg = await Reservation.aggregate([
        {
            $match: {
                date,
                timeSlotId,
                seatsHeld: true,
                status: { $in: ['Pending', 'Approved', 'Confirmed'] },
            },
        },
        { $group: { _id: null, total: { $sum: '$guests' } } },
    ]);
    return agg[0]?.total || 0;
};

export const getSlotAvailability = async ({ date, timeSlotId, requestedGuests = 1 }) => {
    const settings = await getOrCreateSettings();
    const timeSlot = await TimeSlot.findById(timeSlotId);

    if (!timeSlot || !timeSlot.isActive) {
        return { error: 'Selected time slot is unavailable' };
    }

    const totalCapacity = Number(timeSlot.maxCapacity || settings.totalSeatingCapacity || 0);
    const reservedSeats = await getReservedSeatsForSlot(date, timeSlot._id);
    const availableSeats = Math.max(0, totalCapacity - reservedSeats);
    const threshold = Number(settings.limitedSeatThreshold || 10);
    const guests = Math.max(1, Number(requestedGuests) || 1);

    if (!settings.reservationsEnabled || availableSeats === 0) {
        return {
            date,
            timeSlotId: timeSlot._id,
            timeSlotLabel: timeSlot.label,
            totalCapacity,
            reservedSeats,
            availableSeats: 0,
            limitedThreshold: threshold,
            status: 'full',
            canBook: false,
            message:
                'Sorry! All seats are currently booked. Please wait a few minutes or try another time slot.',
            seatCountMessage:
                'Sorry! Currently, no seats are available. Please try another time slot.',
        };
    }

    if (guests > availableSeats) {
        return {
            date,
            timeSlotId: timeSlot._id,
            timeSlotLabel: timeSlot.label,
            totalCapacity,
            reservedSeats,
            availableSeats,
            limitedThreshold: threshold,
            status: 'limited',
            canBook: false,
            message: `Only ${availableSeats} seat${availableSeats === 1 ? '' : 's'} available for this time slot.`,
            seatCountMessage: `Only ${availableSeats} seats are available!`,
        };
    }

    if (availableSeats <= threshold) {
        return {
            date,
            timeSlotId: timeSlot._id,
            timeSlotLabel: timeSlot.label,
            totalCapacity,
            reservedSeats,
            availableSeats,
            limitedThreshold: threshold,
            status: 'limited',
            canBook: true,
            message: 'Limited seats available! Book your seat now.',
            seatCountMessage: `Only ${availableSeats} seats are available!`,
        };
    }

    return {
        date,
        timeSlotId: timeSlot._id,
        timeSlotLabel: timeSlot.label,
        totalCapacity,
        reservedSeats,
        availableSeats,
        limitedThreshold: threshold,
        status: 'available',
        canBook: true,
        message: 'Seats are available! You can make your reservation.',
        seatCountMessage: `${availableSeats} seats are available.`,
    };
};

export const getTablesAvailability = async ({
    date,
    timeSlotId,
    requestedGuests = 1,
    sessionId = '',
    includeReservations = false,
    allowCombine = false,
    excludeReservationId = null,
}) => {
    const now = new Date();
    const guests = Math.max(1, Number(requestedGuests) || 1);

    const [seats, timeSlot] = await Promise.all([
        Seat.find().sort({ 'position.row': 1, 'position.col': 1, seatNumber: 1 }),
        timeSlotId ? TimeSlot.findById(timeSlotId) : Promise.resolve(null),
    ]);

    if (timeSlotId && !timeSlot) {
        return { error: 'Selected time slot not found' };
    }

    const overlappingSlotIds = timeSlot ? await getOverlappingTimeSlotIds(timeSlot) : [];

    let activeReservations = [];
    let activeHolds = [];

    if (date && overlappingSlotIds.length > 0) {
        const resvFilter = {
            date,
            timeSlotId: { $in: overlappingSlotIds },
            status: { $in: ['Pending', 'Approved', 'Confirmed'] },
            $or: [{ seatId: { $ne: null } }, { 'seatIds.0': { $exists: true } }],
        };
        if (excludeReservationId) {
            resvFilter._id = { $ne: excludeReservationId };
        }
        [activeReservations, activeHolds] = await Promise.all([
            Reservation.find(resvFilter)
                .select(
                    'reservationId name phone email guests status timeSlot timeSlotId seatId seatIds tableNumber'
                )
                .sort({ createdAt: 1 }),
            TableHold.find({
                kind: 'hold',
                date,
                timeSlotId: { $in: overlappingSlotIds },
                expiresAt: { $gt: now },
            }),
        ]);
    }

    const reservationsBySeat = new Map();
    for (const resv of activeReservations) {
        const seatIdSet = new Set();
        if (resv.seatId) seatIdSet.add(String(resv.seatId));
        if (Array.isArray(resv.seatIds)) {
            for (const sid of resv.seatIds) {
                if (sid) seatIdSet.add(String(sid));
            }
        }
        for (const key of seatIdSet) {
            const list = reservationsBySeat.get(key) || [];
            list.push(resv);
            reservationsBySeat.set(key, list);
        }
    }

    const holdsBySeat = new Map();
    for (const hold of activeHolds) {
        const key = String(hold.seatId);
        const existing = holdsBySeat.get(key);
        if (!existing || hold.sessionId === sessionId) {
            holdsBySeat.set(key, hold);
        }
    }

    const maxSingleFreeCapacity = seats.reduce((maxCap, s) => {
        const key = String(s._id);
        const resv = reservationsBySeat.get(key) || [];
        const hold = holdsBySeat.get(key);
        const heldByOther = hold && (!sessionId || hold.sessionId !== sessionId);
        if (!s.isAvailable || resv.length > 0 || heldByOther) return maxCap;
        return Math.max(maxCap, s.capacity || 0);
    }, 0);
    const combineMode = allowCombine || (guests > maxSingleFreeCapacity && maxSingleFreeCapacity > 0);

    let bookedTables = 0;
    let availableTables = 0;
    let unavailableTables = 0;
    let selectedTables = 0;
    let matchingTables = 0;

    const tables = seats.map((seat, index) => {
        const seatKey = String(seat._id);
        const seatReservations = reservationsBySeat.get(seatKey) || [];
        const hold = holdsBySeat.get(seatKey) || null;
        const area = seat.area || deriveAreaFromCategory(seat.category);
        const shape = seat.shape || 'rectangular';
        const position = {
            row: Number.isFinite(seat.position?.row) ? seat.position.row : Math.floor(index / 4),
            col: Number.isFinite(seat.position?.col) ? seat.position.col : index % 4,
        };

        let status = 'available';
        let statusReason = 'Available for booking';
        let selectable = true;
        let holdExpiresAt = null;

        if (!seat.isAvailable) {
            status = 'unavailable';
            statusReason = 'Temporarily unavailable';
            selectable = false;
            unavailableTables += 1;
        } else if (seatReservations.length > 0) {
            status = 'booked';
            statusReason = `Booked (${seatReservations[0].timeSlot})`;
            selectable = false;
            bookedTables += 1;
        } else if (hold && hold.sessionId && sessionId && hold.sessionId === sessionId) {
            status = 'selected';
            statusReason = 'Currently selected by you';
            selectable = true;
            holdExpiresAt = hold.expiresAt;
            selectedTables += 1;
            availableTables += 1;
            if (combineMode || seat.capacity >= guests) {
                matchingTables += 1;
            }
        } else if (hold) {
            status = 'booked';
            statusReason = 'Temporarily held by another guest';
            selectable = false;
            holdExpiresAt = hold.expiresAt;
            bookedTables += 1;
        } else if (!combineMode && seat.capacity < guests) {
            status = 'unavailable';
            statusReason = `Fits up to ${seat.capacity} guests`;
            selectable = false;
            availableTables += 1;
        } else {
            status = 'available';
            statusReason = 'Available';
            selectable = true;
            availableTables += 1;
            matchingTables += 1;
        }

        const item = {
            _id: seat._id,
            seatNumber: seat.seatNumber,
            category: seat.category,
            area,
            shape,
            position,
            capacity: seat.capacity,
            isAvailable: seat.isAvailable,
            notes: seat.notes || '',
            status,
            statusReason,
            selectable,
            holdExpiresAt,
        };

        if (includeReservations) {
            item.assignedReservations = seatReservations;
        }

        return item;
    });

    return {
        date: date || getTodayDateKey(),
        timeSlotId: timeSlot?._id || null,
        timeSlotLabel: timeSlot?.label || '',
        requestedGuests: guests,
        combineSuggested: combineMode,
        summary: {
            totalTables: seats.length,
            bookedTables,
            availableTables,
            unavailableTables,
            matchingTables,
            selectedTables,
        },
        tables,
    };
};

export const acquireTableMutex = async ({ date, seatId }) => {
    const now = new Date();
    const mutexId = `mutex:${date}:${String(seatId)}`;
    const expiresAt = new Date(now.getTime() + MUTEX_TTL_MS);

    try {
        const lock = await TableHold.findOneAndUpdate(
            {
                _id: mutexId,
                $or: [{ expiresAt: { $lte: now } }],
            },
            {
                $set: {
                    kind: 'mutex',
                    seatId,
                    date,
                    expiresAt,
                },
            },
            { upsert: true, returnDocument: 'after' }
        );
        return Boolean(lock);
    } catch (error) {
        if (error?.code === 11000) {
            return false;
        }
        throw error;
    }
};

export const releaseTableMutex = async ({ date, seatId }) => {
    if (!date || !seatId) return;
    await TableHold.deleteOne({ _id: `mutex:${date}:${String(seatId)}` }).catch(() => {});
};

export const checkTableOverlapConflict = async ({
    date,
    timeSlot,
    seatId,
    excludeReservationId = null,
    sessionId = '',
}) => {
    const now = new Date();
    const overlappingSlotIds = await getOverlappingTimeSlotIds(timeSlot);

    const reservationFilter = {
        date,
        $or: [{ seatId }, { seatIds: seatId }],
        timeSlotId: { $in: overlappingSlotIds },
        status: { $in: ['Pending', 'Approved', 'Confirmed'] },
    };
    if (excludeReservationId) {
        reservationFilter._id = { $ne: excludeReservationId };
    }

    const existingReservation = await Reservation.findOne(reservationFilter).select(
        'reservationId timeSlot status'
    );
    if (existingReservation) {
        return {
            conflict: true,
            message: `This table is already booked for ${existingReservation.timeSlot} (${existingReservation.reservationId || existingReservation.status}).`,
        };
    }

    const holdFilter = {
        kind: 'hold',
        date,
        seatId,
        timeSlotId: { $in: overlappingSlotIds },
        expiresAt: { $gt: now },
    };
    if (sessionId) {
        holdFilter.sessionId = { $ne: sessionId };
    }

    const activeHold = await TableHold.findOne(holdFilter);
    if (activeHold) {
        return {
            conflict: true,
            message: 'This table is temporarily held by another guest. Please select another table.',
        };
    }

    return { conflict: false, overlappingSlotIds };
};

export const holdTableAtomically = async ({
    date,
    timeSlotId,
    seatId,
    sessionId,
    guests = 1,
    multiSelect = false,
    excludeReservationId = null,
}) => {
    const [seat, timeSlot] = await Promise.all([
        Seat.findById(seatId),
        TimeSlot.findById(timeSlotId),
    ]);

    if (!seat) return { status: 404, message: 'Selected table not found' };
    if (!seat.isAvailable) {
        return { status: 400, message: `Table ${seat.seatNumber} is temporarily unavailable` };
    }
    if (!multiSelect && seat.capacity < guests) {
        return {
            status: 400,
            message: `Table ${seat.seatNumber} seats ${seat.capacity} guests. Enable "Combine Tables" or pick a larger table for ${guests} guests.`,
        };
    }
    if (!timeSlot || !timeSlot.isActive) {
        return { status: 404, message: 'Selected time slot is unavailable' };
    }

    const acquired = await acquireTableMutex({ date, seatId: seat._id });
    if (!acquired) {
        return { status: 409, message: 'Table is currently being selected by another guest. Please retry.' };
    }

    try {
        const conflictCheck = await checkTableOverlapConflict({
            date,
            timeSlot,
            seatId: seat._id,
            excludeReservationId,
            sessionId,
        });
        if (conflictCheck.conflict) {
            return { status: 409, message: conflictCheck.message };
        }

        if (!multiSelect) {
            await TableHold.deleteMany({
                kind: 'hold',
                date,
                sessionId,
                seatId: { $ne: seat._id },
            });
        }

        const { startMinutes, endMinutes } = getSlotWindow(timeSlot);
        const expiresAt = new Date(Date.now() + TABLE_HOLD_TTL_MS);
        const holdId = `hold:${date}:${String(timeSlot._id)}:${String(seat._id)}`;

        const hold = await TableHold.findOneAndUpdate(
            { _id: holdId },
            {
                $set: {
                    kind: 'hold',
                    seatId: seat._id,
                    date,
                    timeSlotId: timeSlot._id,
                    startMinutes,
                    endMinutes,
                    sessionId,
                    expiresAt,
                },
            },
            { upsert: true, returnDocument: 'after' }
        );

        return { status: 200, hold, seat, timeSlot };
    } finally {
        await releaseTableMutex({ date, seatId: seat._id });
    }
};

export const releaseTableHold = async ({ date, seatId, sessionId }) => {
    if (!date || !sessionId) return;
    const filter = { kind: 'hold', date, sessionId };
    if (seatId) filter.seatId = seatId;
    await TableHold.deleteMany(filter);
};

export const acquireSeatsAtomically = async ({ date, timeSlotId, guests, maxCapacity }) => {
    const lockId = `${date}:${timeSlotId.toString()}`;
    const existingReserved = await getReservedSeatsForSlot(date, timeSlotId);

    await SlotLock.findOneAndUpdate(
        { _id: lockId },
        {
            $setOnInsert: {
                _id: lockId,
                date,
                timeSlotId,
                reservedGuests: existingReserved,
            },
        },
        { upsert: true, returnDocument: 'after' }
    );

    const updatedLock = await SlotLock.findOneAndUpdate(
        {
            _id: lockId,
            reservedGuests: { $lte: maxCapacity - guests },
        },
        { $inc: { reservedGuests: guests } },
        { returnDocument: 'after' }
    );

    return { acquired: Boolean(updatedLock), lock: updatedLock };
};

export const releaseSeatsAtomically = async ({ date, timeSlotId, guests }) => {
    if (!date || !timeSlotId || !guests) return;
    const lockId = `${date}:${timeSlotId.toString()}`;
    await SlotLock.findOneAndUpdate(
        { _id: lockId },
        [
            {
                $set: {
                    reservedGuests: {
                        $max: [0, { $subtract: ['$reservedGuests', guests] }],
                    },
                },
            },
        ],
        { returnDocument: 'after', updatePipeline: true }
    );
};

export const generateReservationId = async (dateKey = getTodayDateKey()) => {
    const compactDate = dateKey.replaceAll('-', '');
    const counter = await Counter.findByIdAndUpdate(
        `reservation:${compactDate}`,
        { $inc: { seq: 1 } },
        { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
    );
    return `RES-${compactDate}-${String(counter.seq).padStart(4, '0')}`;
};
