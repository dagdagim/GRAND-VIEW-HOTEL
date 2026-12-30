import { Response } from 'express';
import { asc, eq } from 'drizzle-orm';
import { db, reservations, rooms } from '../db/index.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { bookedBetween, syncReservedRooms } from '../services/roomService.js';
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

    const [allRooms, bookings] = await Promise.all([
      db().query.rooms.findMany({
        where: eq(rooms.isActive, true),
        with: { roomType: true },
        orderBy: [asc(rooms.floor), asc(rooms.roomNumber)]
      }),
      db().query.reservations.findMany({ where: bookedBetween(startDate, endDate), with: { guest: true, roomType: true } })
    ]);

    res.json({
      startDate: dayKey(startDate),
      endDate: dayKey(endDate),
      days: numDays,
      dateHeaders,
      rooms: allRooms.map((room) => ({
        _id: room._id,
        roomNumber: room.roomNumber,
        floor: room.floor,
        roomType: room.roomType,
        status: room.status,
        cleanStatus: room.cleanStatus,
        bookings: bookings.filter((booking) => booking.assignedRoomId === room._id)
      })),
      unassignedReservations: bookings.filter((booking) => !booking.assignedRoomId)
    });
  } catch (error) {
    sendError(res, error);
  }
};
