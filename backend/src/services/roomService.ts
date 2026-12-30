import { Types } from 'mongoose';
import { HousekeepingTask, IRoom, MaintenanceTicket, Reservation, Room } from '../models/index.js';
import { addDays, hotelDay } from '../utils/hotelTime.js';
import { newCode } from '../utils/codes.js';

type Id = string | Types.ObjectId;

/** An unpaid online booking keeps its room for this long while the guest pays. */
const PAYMENT_HOLD_MINUTES = 60;

/** Reservations that really keep a room: unpaid online bookings stop counting once their hold ends. */
export const holdsRoom = () => ({
  $nor: [
    {
      status: 'PENDING' as const,
      paymentMethod: 'CHAPA' as const,
      createdAt: { $lt: new Date(Date.now() - PAYMENT_HOLD_MINUTES * 60 * 1000) }
    }
  ]
});

export const isBlockedByMaintenance = async (roomId: Id): Promise<boolean> =>
  !!(await MaintenanceTicket.exists({
    room: roomId,
    blockRoomFromBooking: true,
    status: { $in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] }
  }));

/** Status an empty room should have, from its cleanliness and open repairs. */
export const emptyRoomStatus = async (room: IRoom): Promise<IRoom['status']> => {
  if (await isBlockedByMaintenance(room._id as Types.ObjectId)) return 'MAINTENANCE';
  return room.cleanStatus === 'DIRTY' ? 'DIRTY' : 'AVAILABLE';
};

/** Make sure a dirty room is on the housekeeping list, without adding it twice. */
export const queueCleaning = async (
  roomId: Id,
  taskType: 'DEPARTURE_CLEAN' | 'TOUCH_UP',
  notes: string
): Promise<void> => {
  const open = await HousekeepingTask.exists({
    room: roomId,
    taskType: { $ne: 'TURNDOWN' },
    stage: { $in: ['DIRTY', 'ASSIGNED', 'CLEANING'] }
  });
  if (open) return;
  await HousekeepingTask.create({
    taskNumber: newCode('HK'),
    room: roomId,
    taskType,
    priority: taskType === 'DEPARTURE_CLEAN' ? 'HIGH' : 'MEDIUM',
    stage: 'DIRTY',
    notes
  });
};

/**
 * Match "reserved" rooms to today's arrivals. A room is reserved only when a guest is due today
 * (or is late), so a booking next month no longer blocks the room or hides that it needs cleaning.
 */
export const syncReservedRooms = async (): Promise<void> => {
  const today = hotelDay();
  const [rooms, arrivals] = await Promise.all([
    Room.find({ isActive: true, status: { $in: ['AVAILABLE', 'RESERVED'] } }),
    Reservation.find({
      status: { $in: ['CONFIRMED', 'PENDING'] },
      assignedRoom: { $ne: null },
      checkInDate: { $lt: addDays(today, 1) },
      checkOutDate: { $gt: today },
      ...holdsRoom()
    })
      .sort({ checkInDate: 1 })
      .select('assignedRoom')
  ]);

  const dueByRoom = new Map<string, Types.ObjectId>();
  for (const arrival of arrivals) {
    const key = String(arrival.assignedRoom);
    if (!dueByRoom.has(key)) dueByRoom.set(key, arrival._id as Types.ObjectId);
  }

  for (const room of rooms) {
    const due = dueByRoom.get(String(room._id));
    const status = room.cleanStatus === 'DIRTY' ? 'DIRTY' : due ? 'RESERVED' : 'AVAILABLE';
    if (room.status === status && String(room.currentReservation || '') === String(due || '')) continue;
    // The filter keeps this from undoing a check-in that happens at the same moment.
    await Room.updateOne(
      { _id: room._id, status: room.status },
      due ? { $set: { status, currentReservation: due } } : { $set: { status }, $unset: { currentReservation: 1 } }
    );
  }
};
