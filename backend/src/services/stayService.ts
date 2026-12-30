import { and, eq, inArray, isNull, ne, notInArray, sql } from 'drizzle-orm';
import {
  changeRoomPlan,
  db,
  folios,
  guestServiceRequests,
  guests,
  Reservation,
  reservations,
  restaurantOrders,
  Room,
  rooms,
  Stay,
  stayRooms,
  stays
} from '../db/index.js';
import { AvailabilityService } from './availabilityService.js';
import { EmailService } from './emailService.js';
import { Bill, FolioService } from './folioService.js';
import { queueCleaning } from './roomService.js';
import { getSettings } from './settingsService.js';
import { addDays, dayKey, dayStart, hotelDay } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { newPasscode } from '../utils/codes.js';

/** Portal access lasts until the end of the departure day; checking out ends it at once. */
export const passcodeExpiry = (scheduledCheckOut: Date): Date => dayStart(addDays(scheduledCheckOut, 1));

export const isPasscodeExpired = (stay: Pick<Stay, 'scheduledCheckOut'>): boolean =>
  passcodeExpiry(stay.scheduledCheckOut) <= new Date();

/** Refuse rooms that cannot take a guest right now, saying why. */
export const assertRoomReady = (room: Room): void => {
  if (!room.isActive || room.status === 'MAINTENANCE' || room.status === 'OUT_OF_SERVICE') {
    throw new HttpError(400, `Room ${room.roomNumber} is out of use for maintenance. Please choose another room.`);
  }
  if (room.status === 'OCCUPIED') {
    throw new HttpError(409, `Room ${room.roomNumber} is occupied by another guest.`);
  }
  if (room.cleanStatus === 'DIRTY' || room.status === 'DIRTY' || room.status === 'CLEANING') {
    throw new HttpError(400, `Room ${room.roomNumber} is not clean yet. Housekeeping must finish it before check-in.`);
  }
};

/** Give the guest the room, all in one go: when a step fails, nothing has changed. */
export const checkIn = (
  reservationId: string,
  options: { roomId?: string; keyCards?: number; staffId?: string } = {}
): Promise<{ stay: Stay; room: Room; reservation: Reservation }> =>
  changeRoomPlan(async () => {
    const today = hotelDay();
    const reservation = await db().query.reservations.findFirst({ where: eq(reservations._id, reservationId) });
    if (!reservation) throw new HttpError(404, 'Booking not found.');
    if (reservation.status === 'CHECKED_IN') throw new HttpError(400, 'This guest is already checked in.');
    if (reservation.status !== 'CONFIRMED' && reservation.status !== 'PENDING') {
      throw new HttpError(400, `This booking is ${reservation.status.replace('_', ' ').toLowerCase()} and cannot be checked in.`);
    }
    if (reservation.checkInDate > today) {
      throw new HttpError(400, `This booking starts on ${dayKey(reservation.checkInDate)}. It can be checked in on that day.`);
    }
    if (reservation.checkOutDate <= today) {
      throw new HttpError(400, 'The departure date of this booking has passed. Please make a new booking.');
    }

    const roomId = options.roomId || reservation.assignedRoomId;
    if (!roomId) throw new HttpError(400, 'Please choose a room for this guest.');
    const room = await db().query.rooms.findFirst({ where: eq(rooms._id, roomId) });
    if (!room) throw new HttpError(404, 'Room not found.');
    assertRoomReady(room);
    if (!(await AvailabilityService.isRoomAvailable(roomId, today, reservation.checkOutDate, reservationId))) {
      throw new HttpError(409, `Room ${room.roomNumber} is booked for another guest during these dates.`);
    }

    const now = new Date();
    const [stay] = await db()
      .insert(stays)
      .values({
        reservationId,
        guestId: reservation.guestId,
        roomId,
        roomTypeId: room.roomTypeId,
        checkInTime: now,
        scheduledCheckOut: reservation.checkOutDate,
        guestAccessCode: newPasscode(),
        guestAccessCodeExpiresAt: passcodeExpiry(reservation.checkOutDate),
        keyCardsIssued: options.keyCards || 1,
        status: 'IN_HOUSE'
      })
      .returning();
    await db().insert(stayRooms).values({ stayId: stay._id, roomId, from: now, reason: 'Check-in', changedById: options.staffId });

    const [taken] = await db()
      .update(rooms)
      .set({ status: 'OCCUPIED', currentReservationId: reservationId, currentStayId: stay._id })
      .where(and(eq(rooms._id, roomId), inArray(rooms.status, ['AVAILABLE', 'RESERVED'])))
      .returning();
    if (!taken) throw new HttpError(409, `Room ${room.roomNumber} was just taken. Please choose another room.`);
    // The room that was planned for this booking is free again
    await db()
      .update(rooms)
      .set({ status: 'AVAILABLE', currentReservationId: null })
      .where(and(ne(rooms._id, roomId), eq(rooms.status, 'RESERVED'), eq(rooms.currentReservationId, reservationId)));

    await db().update(reservations).set({ status: 'CHECKED_IN', assignedRoomId: roomId }).where(eq(reservations._id, reservationId));
    const folio = await FolioService.ensureFolio(reservation, roomId);
    await db().update(folios).set({ roomId }).where(eq(folios._id, folio._id));
    await FolioService.recalculateFolio(folio._id);
    await db()
      .update(guests)
      .set({ totalStays: sql`${guests.totalStays} + 1`, lastStayDate: now })
      .where(eq(guests._id, reservation.guestId));

    return {
      stay,
      room: taken,
      reservation: (await db().query.reservations.findFirst({ where: eq(reservations._id, reservationId) }))!
    };
  });

/** Finish a stay: end portal access, mark the room dirty and send it to housekeeping. */
export const finishStay = (stayId: string): Promise<{ folio: Bill; alreadyFinished: boolean }> =>
  changeRoomPlan(async () => {
    const stay = await db().query.stays.findFirst({ where: eq(stays._id, stayId), with: { guest: true, reservation: true } });
    if (!stay) throw new HttpError(404, 'Stay not found.');
    const folio = await FolioService.recalculateFolio((await FolioService.ensureFolio(stay.reservation, stay.roomId))._id);
    // A second click or a Chapa callback finds it done
    if (stay.status !== 'IN_HOUSE') return { folio, alreadyFinished: true };

    const now = new Date();
    await db()
      .update(stays)
      .set({ status: 'CHECKED_OUT', actualCheckOutTime: now, guestAccessCodeExpiresAt: now, guestAccessCode: null })
      .where(eq(stays._id, stayId));
    await db().update(stayRooms).set({ to: now }).where(and(eq(stayRooms.stayId, stayId), isNull(stayRooms.to)));
    await db().update(reservations).set({ status: 'CHECKED_OUT' }).where(eq(reservations._id, stay.reservationId));
    await db()
      .update(guests)
      .set({ totalSpend: sql`${guests.totalSpend} + ${folio.paidTotal}` })
      .where(eq(guests._id, stay.guestId));
    await db()
      .update(restaurantOrders)
      .set({ status: 'PAID', paidAt: now })
      .where(
        and(
          eq(restaurantOrders.stayId, stayId),
          eq(restaurantOrders.chargedToRoom, true),
          notInArray(restaurantOrders.status, ['CANCELLED', 'PAID'])
        )
      );
    await db()
      .update(guestServiceRequests)
      .set({ status: 'COMPLETED', completedAt: now })
      .where(
        and(
          eq(guestServiceRequests.stayId, stayId),
          inArray(guestServiceRequests.status, ['PENDING', 'IN_PROGRESS']),
          ne(guestServiceRequests.category, 'MAINTENANCE')
        )
      );
    await db()
      .update(rooms)
      .set({ status: 'DIRTY', cleanStatus: 'DIRTY', currentStayId: null, currentReservationId: null })
      .where(eq(rooms._id, stay.roomId));
    await queueCleaning(stay.roomId, 'DEPARTURE_CLEAN', `Clean after check-out of ${stay.guest.fullName}`);
    return { folio, alreadyFinished: false };
  });

/** Email the room passcode. Returns the address it went to, or null when nothing was sent. */
export const emailPasscode = async (
  stay: Stay,
  options: { toEmail?: string; clientUrl?: string } = {}
): Promise<{ guestName: string; sentTo: string | null; address?: string }> => {
  const details = await db().query.stays.findFirst({
    where: eq(stays._id, stay._id),
    with: { guest: true, room: { with: { roomType: true } } }
  });
  const { guest, room } = details!;
  const guestName = guest.fullName;
  const address = options.toEmail || guest.email;
  // Walk-in guests without an email have a placeholder address that nobody reads
  if (!address || address.endsWith('@hotel.guest') || !stay.guestAccessCode) return { guestName, sentTo: null };

  try {
    const settings = await getSettings();
    const result = await EmailService.sendInRoomPasscodeEmail({
      toEmail: address,
      guestName,
      roomNumber: room.roomNumber,
      roomType: room.roomType.name,
      passcode: stay.guestAccessCode,
      checkOutDate: stay.scheduledCheckOut,
      wifiSsid: settings.wifiSsid,
      wifiPassword: settings.wifiPassword,
      hotelPhone: settings.contact.phone,
      clientUrl: options.clientUrl
    });
    return { guestName, sentTo: result.success ? address : null, address };
  } catch (error) {
    console.error('[EMAIL] Passcode email failed:', error);
    return { guestName, sentTo: null, address };
  }
};
