import { Response } from 'express';
import { Room, Reservation } from '../models/index.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { holdsRoom, syncReservedRooms } from '../services/roomService.js';
import { addDays, dayKey, hotelDay, parseStayDate } from '../utils/hotelTime.js';
import { sendError } from '../utils/http.js';

export const getTapeChartData = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { startDate: startStr, days = 14 } = req.query;

    const startDate = parseStayDate(startStr) || hotelDay();
    const numDays = Math.min(60, Math.max(7, Number(days) || 14));
    const endDate = addDays(startDate, numDays);
    await syncReservedRooms();

    const today = dayKey(hotelDay());
    const dateHeaders = Array.from({ length: numDays }, (_, index) => {
      const day = addDays(startDate, index);
      const part = (options: Intl.DateTimeFormatOptions) => day.toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
      return {
        dateStr: dayKey(day),
        dayName: part({ weekday: 'short' }),
        dayNum: day.getUTCDate(),
        monthName: part({ month: 'short' }),
        isWeekend: day.getUTCDay() === 0 || day.getUTCDay() === 6,
        isToday: dayKey(day) === today
      };
    });

    // Fetch all active rooms
    const rooms = await Room.find({ isActive: true })
      .populate('roomType')
      .sort({ floor: 1, roomNumber: 1 });

    // Fetch reservations in range
    const reservations = await Reservation.find({
      status: { $in: ['CONFIRMED', 'CHECKED_IN', 'PENDING'] },
      checkInDate: { $lt: endDate },
      checkOutDate: { $gt: startDate },
      ...holdsRoom()
    })
      .populate('guest')
      .populate('roomType');

    // Index reservations by assigned room ID
    const reservationsByRoom: Record<string, any[]> = {};
    const unassignedReservations: any[] = [];

    for (const reservation of reservations) {
      if (reservation.assignedRoom) {
        (reservationsByRoom[String(reservation.assignedRoom)] ||= []).push(reservation);
      } else {
        unassignedReservations.push(reservation);
      }
    }

    res.json({
      startDate: dayKey(startDate),
      endDate: dayKey(endDate),
      days: numDays,
      dateHeaders,
      rooms: rooms.map(room => ({
        _id: room._id,
        roomNumber: room.roomNumber,
        floor: room.floor,
        roomType: room.roomType,
        status: room.status,
        cleanStatus: room.cleanStatus,
        bookings: reservationsByRoom[room._id.toString()] || []
      })),
      unassignedReservations
    });
  } catch (error) {
    sendError(res, error);
  }
};
