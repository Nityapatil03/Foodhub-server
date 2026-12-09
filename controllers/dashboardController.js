import Customer from '../models/Customer.js';
import Notification from '../models/Notification.js';
import Reservation from '../models/Reservation.js';
import Seat from '../models/Seat.js';
import TimeSlot from '../models/TimeSlot.js';
import { getOrCreateSettings, getTodayDateKey } from '../utils/availabilityHelper.js';

export const getDashboardStats = async (_req, res) => {
    try {
        const today = getTodayDateKey();
        const settings = await getOrCreateSettings();

        const [
            totalReservations,
            pendingReservations,
            approvedReservations,
            rejectedReservations,
            cancelledReservations,
            todaysReservations,
            upcomingReservations,
            totalCustomers,
            seats,
            timeSlots,
            todayHeldAgg,
            unreadNotifications,
        ] = await Promise.all([
            Reservation.countDocuments(),
            Reservation.countDocuments({ status: 'Pending' }),
            Reservation.countDocuments({ status: { $in: ['Approved', 'Confirmed'] } }),
            Reservation.countDocuments({ status: 'Rejected' }),
            Reservation.countDocuments({ status: 'Cancelled' }),
            Reservation.countDocuments({ date: today }),
            Reservation.countDocuments({
                date: { $gt: today },
                status: { $in: ['Pending', 'Approved', 'Confirmed'] },
            }),
            Customer.countDocuments(),
            Seat.find(),
            TimeSlot.find({ isActive: true }).sort({ sortOrder: 1 }),
            Reservation.aggregate([
                {
                    $match: {
                        date: today,
                        seatsHeld: true,
                        status: { $in: ['Pending', 'Approved', 'Confirmed'] },
                    },
                },
                { $group: { _id: null, total: { $sum: '$guests' } } },
            ]),
            Notification.countDocuments({ audience: 'admin', isRead: false }),
        ]);

        const totalSeatingCapacity = Number(settings.totalSeatingCapacity || 0);
        const occupiedSeats = todayHeldAgg[0]?.total || 0;
        const availableSeats = Math.max(0, totalSeatingCapacity - occupiedSeats);

        res.status(200).json({
            today,
            totalReservations,
            pendingReservations,
            approvedReservations,
            rejectedReservations,
            cancelledReservations,
            availableSeats,
            occupiedSeats,
            totalSeatingCapacity,
            totalCustomers,
            todaysReservations,
            upcomingReservations,
            activeSeatsCount: seats.filter((s) => s.isAvailable).length,
            totalSeatsRecords: seats.length,
            activeTimeSlotsCount: timeSlots.length,
            unreadNotifications,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

