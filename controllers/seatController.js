import mongoose from 'mongoose';
import Seat from '../models/Seat.js';
import TimeSlot from '../models/TimeSlot.js';
import {
    DATE_KEY_REGEX,
    deriveAreaFromCategory,
    getOrCreateSettings,
    getSlotAvailability,
    getTablesAvailability,
    getTodayDateKey,
    syncTotalCapacityFromSeats,
} from '../utils/availabilityHelper.js';

const VALID_SEAT_CATEGORIES = ['Indoor', 'Standard', 'Window', 'VIP', 'Outdoor', 'Family'];
const VALID_AREAS = ['Indoor', 'Outdoor', 'Window', 'VIP'];
const VALID_SHAPES = ['round', 'rectangular'];

const parsePosition = (pos) => {
    if (!pos || typeof pos !== 'object') return undefined;
    const row = Number(pos.row);
    const col = Number(pos.col);
    return {
        row: Number.isInteger(row) && row >= 0 ? row : 0,
        col: Number.isInteger(col) && col >= 0 ? col : 0,
    };
};

export const getAllSeats = async (_req, res) => {
    try {
        const [seats, settings] = await Promise.all([
            Seat.find().sort({ 'position.row': 1, 'position.col': 1, seatNumber: 1 }),
            getOrCreateSettings(),
        ]);
        res.status(200).json({ seats, totalSeatingCapacity: settings.totalSeatingCapacity });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAdminTablesStatus = async (req, res) => {
    try {
        const date = req.query.date ? String(req.query.date).trim() : getTodayDateKey();
        const { timeSlotId } = req.query;

        if (!DATE_KEY_REGEX.test(date)) {
            return res.status(400).json({ message: 'Invalid date format (expected YYYY-MM-DD)' });
        }
        if (timeSlotId && !mongoose.Types.ObjectId.isValid(String(timeSlotId))) {
            return res.status(400).json({ message: 'Invalid timeSlotId' });
        }

        const result = await getTablesAvailability({
            date,
            timeSlotId: timeSlotId ? new mongoose.Types.ObjectId(String(timeSlotId)) : null,
            requestedGuests: 1,
            includeReservations: true,
        });

        if (result.error) return res.status(404).json({ message: result.error });
        res.status(200).json(result);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createSeat = async (req, res) => {
    try {
        const { seatNumber, category, area, shape, position, capacity, isAvailable, notes } = req.body || {};
        const trimmedNumber = typeof seatNumber === 'string' ? seatNumber.trim() : '';
        const numericCap = Number(capacity);

        if (!trimmedNumber) return res.status(400).json({ message: 'Table number/label is required' });
        if (!Number.isInteger(numericCap) || numericCap < 1) {
            return res.status(400).json({ message: 'Capacity must be a positive integer' });
        }

        const resolvedArea = VALID_AREAS.includes(area)
            ? area
            : deriveAreaFromCategory(category);
        const resolvedCategory = VALID_SEAT_CATEGORIES.includes(category) ? category : resolvedArea;
        const resolvedShape = VALID_SHAPES.includes(shape) ? shape : 'rectangular';
        const existingCount = await Seat.countDocuments();
        const resolvedPosition = parsePosition(position) || {
            row: Math.floor(existingCount / 4),
            col: existingCount % 4,
        };

        const seat = await Seat.create({
            seatNumber: trimmedNumber,
            category: resolvedCategory,
            area: resolvedArea,
            shape: resolvedShape,
            position: resolvedPosition,
            capacity: numericCap,
            isAvailable: isAvailable !== undefined ? Boolean(isAvailable) : true,
            notes: typeof notes === 'string' ? notes.trim() : '',
        });

        await syncTotalCapacityFromSeats();
        req.io?.emit('siteUpdated');
        req.io?.emit('tableAvailabilityUpdated', { seatId: String(seat._id) });
        res.status(201).json(seat);
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: 'Table number already exists' });
        res.status(500).json({ message: error.message });
    }
};

export const updateSeat = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid table ID' });
        }
        const seat = await Seat.findById(req.params.id);
        if (!seat) return res.status(404).json({ message: 'Table not found' });

        const { seatNumber, category, area, shape, position, capacity, isAvailable, notes } = req.body || {};
        if (seatNumber !== undefined) {
            if (typeof seatNumber !== 'string' || !seatNumber.trim()) {
                return res.status(400).json({ message: 'Table number must be non-empty' });
            }
            seat.seatNumber = seatNumber.trim();
        }
        if (area !== undefined) {
            if (!VALID_AREAS.includes(area)) {
                return res.status(400).json({
                    message: `Invalid area. Allowed: ${VALID_AREAS.join(', ')}`,
                });
            }
            seat.area = area;
            if (category === undefined) {
                seat.category = area;
            }
        }
        if (category !== undefined) {
            if (!VALID_SEAT_CATEGORIES.includes(category)) {
                return res.status(400).json({
                    message: `Invalid category. Allowed: ${VALID_SEAT_CATEGORIES.join(', ')}`,
                });
            }
            seat.category = category;
            if (area === undefined) {
                seat.area = deriveAreaFromCategory(category);
            }
        }
        if (shape !== undefined) {
            if (!VALID_SHAPES.includes(shape)) {
                return res.status(400).json({ message: `Invalid shape. Allowed: ${VALID_SHAPES.join(', ')}` });
            }
            seat.shape = shape;
        }
        if (position !== undefined) {
            const parsedPos = parsePosition(position);
            if (parsedPos) seat.position = parsedPos;
        }
        if (capacity !== undefined) {
            const numericCap = Number(capacity);
            if (!Number.isInteger(numericCap) || numericCap < 1) {
                return res.status(400).json({ message: 'Capacity must be a positive integer' });
            }
            seat.capacity = numericCap;
        }
        if (isAvailable !== undefined) seat.isAvailable = Boolean(isAvailable);
        if (notes !== undefined) seat.notes = typeof notes === 'string' ? notes.trim() : '';

        const updated = await seat.save();
        await syncTotalCapacityFromSeats();
        req.io?.emit('siteUpdated');
        req.io?.emit('tableAvailabilityUpdated', { seatId: String(updated._id) });
        res.status(200).json(updated);
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: 'Table number already exists' });
        res.status(500).json({ message: error.message });
    }
};

export const updateTablePositions = async (req, res) => {
    try {
        const items = req.body?.tables;
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'tables array is required' });
        }

        const ops = [];
        for (const item of items) {
            if (!item?.id || !mongoose.Types.ObjectId.isValid(String(item.id))) continue;
            const updateFields = {};
            const parsedPos = parsePosition(item.position);
            if (parsedPos) updateFields.position = parsedPos;
            if (VALID_AREAS.includes(item.area)) {
                updateFields.area = item.area;
                updateFields.category = item.area;
            }
            if (VALID_SHAPES.includes(item.shape)) {
                updateFields.shape = item.shape;
            }
            if (Object.keys(updateFields).length > 0) {
                ops.push({
                    updateOne: {
                        filter: { _id: item.id },
                        update: { $set: updateFields },
                    },
                });
            }
        }

        if (ops.length > 0) {
            await Seat.bulkWrite(ops);
        }

        const seats = await Seat.find().sort({ 'position.row': 1, 'position.col': 1, seatNumber: 1 });
        req.io?.emit('siteUpdated');
        req.io?.emit('tableAvailabilityUpdated', {});
        res.status(200).json({ message: 'Floor plan layout updated', seats });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const toggleSeatAvailability = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid table ID' });
        }
        const seat = await Seat.findById(req.params.id);
        if (!seat) return res.status(404).json({ message: 'Table not found' });

        seat.isAvailable = !seat.isAvailable;
        await seat.save();
        await syncTotalCapacityFromSeats();
        req.io?.emit('siteUpdated');
        req.io?.emit('tableAvailabilityUpdated', { seatId: String(seat._id) });
        res.status(200).json(seat);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteSeat = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid table ID' });
        }
        const deleted = await Seat.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Table not found' });

        await syncTotalCapacityFromSeats();
        req.io?.emit('siteUpdated');
        req.io?.emit('tableAvailabilityUpdated', { seatId: String(deleted._id) });
        res.status(200).json({ message: 'Table deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateTotalSeatingCapacity = async (req, res) => {
    try {
        const { totalSeatingCapacity, limitedSeatThreshold } = req.body || {};
        const settings = await getOrCreateSettings();

        if (totalSeatingCapacity !== undefined) {
            const numericCap = Number(totalSeatingCapacity);
            if (!Number.isInteger(numericCap) || numericCap < 1) {
                return res.status(400).json({ message: 'Total capacity must be a positive integer' });
            }
            settings.totalSeatingCapacity = numericCap;
        }
        if (limitedSeatThreshold !== undefined) {
            const numericThreshold = Number(limitedSeatThreshold);
            if (!Number.isInteger(numericThreshold) || numericThreshold < 1) {
                return res.status(400).json({ message: 'Limited seat threshold must be a positive integer' });
            }
            settings.limitedSeatThreshold = numericThreshold;
        }

        await settings.save();
        req.io?.emit('siteUpdated');
        res.status(200).json({
            totalSeatingCapacity: settings.totalSeatingCapacity,
            limitedSeatThreshold: settings.limitedSeatThreshold,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAllTimeSlots = async (_req, res) => {
    try {
        const slots = await TimeSlot.find().sort({ sortOrder: 1, startTime: 1 });
        res.status(200).json(slots);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createTimeSlot = async (req, res) => {
    try {
        const { label, startTime, endTime, maxCapacity, isActive, sortOrder } = req.body || {};
        if (!label || !startTime || !endTime) {
            return res.status(400).json({ message: 'Label, startTime, and endTime are required' });
        }

        const slot = await TimeSlot.create({
            label: String(label).trim(),
            startTime: String(startTime).trim(),
            endTime: String(endTime).trim(),
            maxCapacity: maxCapacity ? Number(maxCapacity) : null,
            isActive: isActive !== undefined ? Boolean(isActive) : true,
            sortOrder: sortOrder !== undefined ? Number(sortOrder) : 0,
        });

        req.io?.emit('siteUpdated');
        res.status(201).json(slot);
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: 'Time slot label already exists' });
        res.status(500).json({ message: error.message });
    }
};

export const updateTimeSlot = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid time slot ID' });
        }
        const slot = await TimeSlot.findById(req.params.id);
        if (!slot) return res.status(404).json({ message: 'Time slot not found' });

        const { label, startTime, endTime, maxCapacity, isActive, sortOrder } = req.body || {};
        if (label !== undefined) slot.label = String(label).trim();
        if (startTime !== undefined) slot.startTime = String(startTime).trim();
        if (endTime !== undefined) slot.endTime = String(endTime).trim();
        if (maxCapacity !== undefined) {
            slot.maxCapacity = maxCapacity === null || maxCapacity === '' ? null : Number(maxCapacity);
        }
        if (isActive !== undefined) slot.isActive = Boolean(isActive);
        if (sortOrder !== undefined) slot.sortOrder = Number(sortOrder);

        const updated = await slot.save();
        req.io?.emit('siteUpdated');
        res.status(200).json(updated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteTimeSlot = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid time slot ID' });
        }
        const deleted = await TimeSlot.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Time slot not found' });

        req.io?.emit('siteUpdated');
        res.status(200).json({ message: 'Time slot deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getDateSlotAvailabilityOverview = async (req, res) => {
    try {
        const date = req.query.date ? String(req.query.date).trim() : getTodayDateKey();
        if (!DATE_KEY_REGEX.test(date)) {
            return res.status(400).json({ message: 'Invalid date format (expected YYYY-MM-DD)' });
        }

        const slots = await TimeSlot.find({ isActive: true }).sort({ sortOrder: 1, startTime: 1 });
        const overview = await Promise.all(
            slots.map((slot) => getSlotAvailability({ date, timeSlotId: slot._id, requestedGuests: 1 }))
        );

        res.status(200).json({ date, slots: overview });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

