import { and, asc, eq, gt, inArray, isNotNull, lt, ne, not, SQL } from 'drizzle-orm';
import { db, housekeepingTasks, maintenanceTickets, reservations, Room, rooms } from '../db/index.js';
import { addDays, hotelDay } from '../utils/hotelTime.js';
import { newCode } from '../utils/codes.js';

/** An unpaid online booking keeps its room for this long while the guest pays. */
const PAYMENT_HOLD_MINUTES = 60;

export const ACTIVE_BOOKING: ('PENDING' | 'CONFIRMED' | 'CHECKED_IN')[] = ['PENDING', 'CONFIRMED', 'CHECKED_IN'];
export const OPEN_REPAIR: ('OPEN' | 'ASSIGNED' | 'IN_PROGRESS')[] = ['OPEN', 'ASSIGNED', 'IN_PROGRESS'];

/** Bookings that really keep a room: unpaid online bookings stop counting once their hold ends. */
export const holdsRoom = (): SQL =>
  not(
    and(
      eq(reservations.status, 'PENDING'),
      eq(reservations.paymentMethod, 'CHAPA'),
      lt(reservations.createdAt, new Date(Date.now() - PAYMENT_HOLD_MINUTES * 60 * 1000))
    )!
  );

/** Active bookings that need a room for at least one night between two days. */
export const bookedBetween = (from: Date, to: Date, exceptReservationId?: string): SQL =>
  and(
    inArray(reservations.status, ACTIVE_BOOKING),
    lt(reservations.checkInDate, to),
    gt(reservations.checkOutDate, from),
    exceptReservationId ? ne(reservations._id, exceptReservationId) : undefined,
    holdsRoom()
  )!;

export const isBlockedByMaintenance = async (roomId: string): Promise<boolean> =>
  (await db().$count(
    maintenanceTickets,
    and(
      eq(maintenanceTickets.roomId, roomId),
      eq(maintenanceTickets.blockRoomFromBooking, true),
      inArray(maintenanceTickets.status, OPEN_REPAIR)
    )
  )) > 0;

/** Status an empty room should have, from its cleanliness and open repairs. */
export const emptyRoomStatus = async (room: Pick<Room, '_id' | 'cleanStatus'>): Promise<Room['status']> => {
  if (await isBlockedByMaintenance(room._id)) return 'MAINTENANCE';
  return room.cleanStatus === 'DIRTY' ? 'DIRTY' : 'AVAILABLE';
};

/** Make sure a dirty room is on the housekeeping list, without adding it twice. */
export const queueCleaning = async (
  roomId: string,
  taskType: 'DEPARTURE_CLEAN' | 'TOUCH_UP',
  notes: string
): Promise<void> => {
  const open = await db().$count(
    housekeepingTasks,
    and(
      eq(housekeepingTasks.roomId, roomId),
      ne(housekeepingTasks.taskType, 'TURNDOWN'),
      inArray(housekeepingTasks.stage, ['DIRTY', 'ASSIGNED', 'CLEANING'])
    )
  );
  if (open > 0) return;
  await db()
    .insert(housekeepingTasks)
    .values({
      taskNumber: newCode('HK'),
      roomId,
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
  const emptyRooms = await db()
    .select()
    .from(rooms)
    .where(and(eq(rooms.isActive, true), inArray(rooms.status, ['AVAILABLE', 'RESERVED'])));
  const arrivals = await db()
    .select({ _id: reservations._id, roomId: reservations.assignedRoomId })
    .from(reservations)
    .where(
      and(
        bookedBetween(today, addDays(today, 1)),
        ne(reservations.status, 'CHECKED_IN'),
        isNotNull(reservations.assignedRoomId)
      )
    )
    .orderBy(asc(reservations.checkInDate));

  const dueByRoom = new Map<string, string>();
  for (const { _id, roomId } of arrivals) {
    if (!dueByRoom.has(roomId!)) dueByRoom.set(roomId!, _id);
  }

  for (const room of emptyRooms) {
    const due = dueByRoom.get(room._id) ?? null;
    const status = room.cleanStatus === 'DIRTY' ? 'DIRTY' : due ? 'RESERVED' : 'AVAILABLE';
    if (room.status === status && room.currentReservationId === due) continue;
    // The status in the filter keeps this from undoing a check-in that happens at the same moment
    await db()
      .update(rooms)
      .set({ status, currentReservationId: due })
      .where(and(eq(rooms._id, room._id), eq(rooms.status, room.status)));
  }
};
