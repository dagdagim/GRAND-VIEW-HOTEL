import { Response } from 'express';
import { and, asc, desc, eq, gte, inArray, lte, or } from 'drizzle-orm';
import {
  changeRoomPlan,
  contains,
  db,
  folios,
  Guest,
  guests,
  matchesWords,
  Reservation,
  reservations,
  rooms,
  RoomType,
  roomTypes,
  sameText
} from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { AvailabilityService } from '../services/availabilityService.js';
import { endBooking, endingTerms } from '../services/bookingEndService.js';
import { EmailService } from '../services/emailService.js';
import { billParts, FolioService } from '../services/folioService.js';
import { PaymentService } from '../services/paymentService.js';
import { assertFits, createReservation, readStayDates } from '../services/reservationService.js';
import { syncReservedRooms } from '../services/roomService.js';
import { applyStayChange, planStayChange } from '../services/stayChangeService.js';
import { assertRoomReady, checkIn, emailPasscode } from '../services/stayService.js';
import { dayKey, hotelDay, nightsBetween, parseStayDate } from '../utils/hotelTime.js';
import { HttpError, sendError } from '../utils/http.js';
import { getRates, priceOf, round2 } from '../utils/pricing.js';

/** Ids of the guests found by a name, phone or email, and of a room by its number, for use inside a filter. */
export const guestsNamed = (search: string) =>
  db()
    .select({ id: guests._id })
    .from(guests)
    .where(matchesWords(search, [guests.firstName, guests.lastName, guests.phone, guests.email]));
export const roomsNumbered = (search: string) => db().select({ id: rooms._id }).from(rooms).where(eq(rooms.roomNumber, search.trim()));

const findReservation = async (id: string): Promise<Reservation> => {
  const reservation = await db().query.reservations.findFirst({ where: eq(reservations._id, id) });
  if (!reservation) throw new HttpError(404, 'Booking not found.');
  return reservation;
};

export const listReservations = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { source, status, startDate, endDate } = req.query;
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const from = parseStayDate(startDate);
    const to = parseStayDate(endDate);
    const filter = and(
      source && source !== 'ALL' ? eq(reservations.source, source as Reservation['source']) : undefined,
      status && status !== 'ALL' ? eq(reservations.status, status as Reservation['status']) : undefined,
      from ? gte(reservations.checkInDate, from) : undefined,
      to ? lte(reservations.checkInDate, to) : undefined,
      search
        ? or(
            contains(reservations.bookingNumber, search.replace('#', '')),
            inArray(reservations.guestId, guestsNamed(search)),
            inArray(reservations.assignedRoomId, roomsNumbered(search))
          )
        : undefined
    );

    const [total, found] = await Promise.all([
      db().$count(reservations, filter),
      db().query.reservations.findMany({
        where: filter,
        with: { guest: true, roomType: true, assignedRoom: true },
        orderBy: desc(reservations.createdAt),
        limit,
        offset: (page - 1) * limit
      })
    ]);
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), reservations: found });
  } catch (error) {
    sendError(res, error);
  }
};

export const getReservationDetails = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const found = await db().query.reservations.findFirst({
      where: eq(reservations._id, req.params.id),
      with: { guest: true, roomType: true, assignedRoom: true, stay: true, folio: { with: billParts } }
    });
    if (!found) throw new HttpError(404, 'Booking not found.');
    const { folio, ...reservation } = found;
    const isOpen = reservation.status === 'PENDING' || reservation.status === 'CONFIRMED';
    res.json({ reservation, folio, terms: isOpen ? await endingTerms(reservation) : null });
  } catch (error) {
    sendError(res, error);
  }
};

const DESK_METHODS = ['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER'];
const DESK_SOURCES = ['PHONE', 'EMAIL', 'TRAVEL_AGENT', 'CORPORATE', 'OTHER'];

/** Save a booking that staff take for a guest: finds or adds the guest, holds the room, records the deposit.
 *  Must run inside changeRoomPlan, so that nothing is left behind when a step fails. */
const bookForGuest = async (
  req: AuthenticatedRequest,
  options: { source: Reservation['source']; roomType: RoomType; roomId?: string; checkInDate: Date; checkOutDate: Date }
): Promise<{ reservation: Reservation; guest: Guest; deposit: number }> => {
  const { guest: guestInfo = {}, specialRequests, arrivalTime } = req.body;
  const firstName = String(guestInfo.firstName || '').trim();
  const lastName = String(guestInfo.lastName || '').trim();
  const phone = String(guestInfo.phone || '').trim();
  const email = String(guestInfo.email || '').toLowerCase().trim();
  const deposit = round2(Number(req.body.paidAmount) || 0);
  const paymentMethod = req.body.paymentMethod || 'CASH';

  if (!firstName || !lastName || !phone) throw new HttpError(400, "Please fill in the guest's name and phone number.");
  // Chapa payments are recorded only after Chapa confirms them, so they cannot be typed in here
  if (!DESK_METHODS.includes(paymentMethod)) throw new HttpError(400, 'Please choose cash, card, Telebirr or bank transfer.');
  if (deposit < 0) throw new HttpError(400, 'The payment cannot be negative.');

  const adults = Math.max(1, Math.floor(Number(req.body.adults)) || 1);
  const children = Math.max(0, Math.floor(Number(req.body.children)) || 0);
  assertFits(options.roomType, adults, children);

  // Same person only when the name matches too: families and companies share phones and emails
  let [guest] = await db()
    .select()
    .from(guests)
    .where(
      and(
        sameText(guests.firstName, firstName),
        sameText(guests.lastName, lastName),
        or(eq(guests.phone, phone), email ? eq(guests.email, email) : undefined)
      )
    )
    .limit(1);
  if (!guest) {
    [guest] = await db()
      .insert(guests)
      .values({
        firstName,
        lastName,
        phone,
        email: email || `walkin-${Date.now()}@hotel.guest`,
        idType: guestInfo.idType || 'PASSPORT',
        idNumber: String(guestInfo.idNumber || '').trim() || (options.source === 'WALK_IN' ? 'WALK-IN' : undefined),
        nationality: guestInfo.nationality || 'Ethiopian'
      })
      .returning();
  } else if (email && guest.email !== email) {
    [guest] = await db().update(guests).set({ email }).where(eq(guests._id, guest._id)).returning();
  }

  const reservation = await createReservation({
    ...options,
    guestId: guest._id,
    adults,
    children,
    status: 'CONFIRMED',
    paymentMethod: deposit > 0 || options.source === 'WALK_IN' ? paymentMethod : 'PAY_AT_HOTEL',
    specialRequests,
    arrivalTime
  });
  const { total } = reservation.pricing;
  if (deposit > total) {
    throw new HttpError(400, `The payment must be between 0 and the total of ETB ${total.toLocaleString('en-US')}.`);
  }

  const folio = await FolioService.ensureFolio(reservation);
  if (deposit > 0) {
    await PaymentService.recordPayment({
      folioId: folio._id,
      reservationId: reservation._id,
      guestId: guest._id,
      amount: deposit,
      paymentMethod,
      notes: options.source === 'WALK_IN' ? 'Walk-in payment' : 'Deposit for the booking',
      processedById: req.user?._id
    });
  }
  return { reservation: await findReservation(reservation._id), guest, deposit };
};

export const createWalkInReservation = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomId, checkInNow = false, keyCardsIssued } = req.body;
    if (!roomId) throw new HttpError(400, 'Please choose a room.');
    const { checkInDate, checkOutDate } = readStayDates(req.body.checkInDate, req.body.checkOutDate);
    const room = await db().query.rooms.findFirst({ where: eq(rooms._id, String(roomId)), with: { roomType: true } });
    if (!room) throw new HttpError(404, 'Room not found.');
    if (checkInNow) {
      if (checkInDate > hotelDay()) throw new HttpError(400, 'A walk-in check-in must start today.');
      assertRoomReady(room);
    }

    // When the check-in fails, the booking is not kept either, so staff can simply try again
    const { reservation, guest, deposit, stay } = await changeRoomPlan(async () => {
      const booking = await bookForGuest(req, {
        source: 'WALK_IN',
        roomType: room.roomType,
        roomId: room._id,
        checkInDate,
        checkOutDate
      });
      if (!checkInNow) return { ...booking, stay: undefined };
      const arrived = await checkIn(booking.reservation._id, {
        roomId: room._id,
        keyCards: Number(keyCardsIssued) || 1,
        staffId: req.user?._id
      });
      return { ...booking, reservation: arrived.reservation, stay: arrived.stay };
    });
    await logAuditAction(
      req,
      'WALK_IN_RESERVATION',
      'Reservation',
      reservation._id,
      `Walk-in booking #${reservation.bookingNumber} for ${guest.fullName} in Room ${room.roomNumber}. Paid ETB ${deposit}`
    );

    let message = `Booking #${reservation.bookingNumber} was made for Room ${room.roomNumber}.`;
    const guestAccessCode = stay?.guestAccessCode;
    if (stay) {
      const { sentTo } = await emailPasscode(stay);
      message = `${guest.fullName} is checked in to Room ${room.roomNumber}.${sentTo ? ` The passcode was emailed to ${sentTo}.` : ` Room passcode: ${guestAccessCode}.`}`;
      await logAuditAction(req, 'CHECK_IN_GUEST', 'Stay', stay._id, `Checked in walk-in guest ${guest.fullName} to Room ${room.roomNumber}`);
    }
    res.status(201).json({ message, reservation, guestAccessCode });
  } catch (error) {
    sendError(res, error);
  }
};

/** Room types and rooms that are free for a stay, with prices, for bookings that staff take or change. */
export const listAvailability = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const checkInDate = parseStayDate(req.query.checkInDate);
    const checkOutDate = parseStayDate(req.query.checkOutDate);
    if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
      throw new HttpError(400, 'Please choose an arrival day and a later departure day.');
    }
    const nights = nightsBetween(checkInDate, checkOutDate);
    const except = req.query.reservationId ? String(req.query.reservationId) : undefined;
    const [types, rates] = await Promise.all([
      AvailabilityService.getAvailabilityForDateRange(checkInDate, checkOutDate, 1, except),
      getRates()
    ]);
    const freeRooms = await db()
      .select({ _id: rooms._id, roomNumber: rooms.roomNumber, floor: rooms.floor, roomTypeId: rooms.roomTypeId })
      .from(rooms)
      .where(inArray(rooms._id, types.flatMap((type) => type.freeRoomIds)))
      .orderBy(asc(rooms.roomNumber));
    res.json({
      nights,
      types: types.map((type) => ({
        _id: type.roomTypeId,
        name: type.name,
        basePrice: type.basePrice,
        maxAdults: type.maxAdults,
        maxChildren: type.maxChildren,
        free: type.availableRoomsCount,
        total: priceOf(type.basePrice * nights, rates).total,
        rooms: type.availableRoomsCount > 0 ? freeRooms.filter((room) => room.roomTypeId === type.roomTypeId) : []
      }))
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** A booking taken by phone, email, an agent or a company, for today or any later day. */
export const createStaffReservation = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { source, roomTypeId, roomId } = req.body;
    if (!DESK_SOURCES.includes(source)) throw new HttpError(400, 'Please choose how the booking came in.');
    const { checkInDate, checkOutDate } = readStayDates(req.body.checkInDate, req.body.checkOutDate);
    const roomType = await db().query.roomTypes.findFirst({
      where: and(eq(roomTypes._id, String(roomTypeId || '')), eq(roomTypes.isActive, true))
    });
    if (!roomType) throw new HttpError(400, 'Please choose a room type.');
    if (roomId && (await db().$count(rooms, and(eq(rooms._id, String(roomId)), eq(rooms.roomTypeId, roomType._id)))) === 0) {
      throw new HttpError(400, 'Please choose a room of this type.');
    }

    const { reservation, guest, deposit } = await changeRoomPlan(async () => {
      const booking = await bookForGuest(req, {
        source,
        roomType,
        roomId: roomId ? String(roomId) : undefined,
        checkInDate,
        checkOutDate
      });
      await syncReservedRooms();
      return booking;
    });
    const hasEmail = !guest.email.endsWith('@hotel.guest');
    const sent = hasEmail && (await EmailService.sendBookingConfirmation(reservation, guest, roomType)).success;

    await logAuditAction(
      req,
      'CREATE_RESERVATION',
      'Reservation',
      reservation._id,
      `Booking #${reservation.bookingNumber} (${source}) for ${guest.fullName}, ${dayKey(checkInDate)} to ${dayKey(checkOutDate)}. Paid ETB ${deposit}`
    );
    res.status(201).json({
      message: `Booking #${reservation.bookingNumber} is confirmed.${sent ? ` The confirmation was emailed to ${guest.email}.` : hasEmail ? ' The confirmation email could not be sent.' : ''}`,
      reservation
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Change dates, guests or room. With preview, only says what would happen. */
export const changeReservation = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { checkInDate, checkOutDate, adults, children, roomTypeId, roomId, moveOthers, preview } = req.body;
    const change = { checkInDate, checkOutDate, adults, children, roomTypeId, roomId, moveOthers: moveOthers === true };
    const reservation = await findReservation(req.params.id);

    if (preview) {
      const plan = await planStayChange(reservation, change);
      res.json({
        nights: plan.nights,
        roomNumber: plan.room.roomNumber,
        roomChanges: plan.roomChanges,
        rate: plan.rate,
        oldTotal: plan.oldTotal,
        newTotal: plan.newTotal,
        difference: plan.difference,
        balance: plan.balance,
        moves: plan.moves.map(({ reservation: other, room }) => ({
          guestName: `${other.guest.firstName} ${other.guest.lastName}`,
          bookingNumber: other.bookingNumber,
          checkInDate: other.checkInDate,
          newRoomNumber: room.roomNumber
        }))
      });
      return;
    }

    const before = `${dayKey(reservation.checkInDate)} to ${dayKey(reservation.checkOutDate)}`;
    const { plan, reservation: changed } = await applyStayChange(reservation._id, change);
    const after = `${dayKey(plan.checkInDate)} to ${dayKey(plan.checkOutDate)}`;
    const birr = (amount: number) => `ETB ${Math.abs(amount).toLocaleString('en-US')}`;
    await logAuditAction(
      req,
      'CHANGE_RESERVATION',
      'Reservation',
      changed._id,
      `Changed booking #${changed.bookingNumber}: ${before} is now ${after}, Room ${plan.room.roomNumber}, total ${birr(plan.oldTotal)} is now ${birr(changed.pricing.total)}`
    );
    for (const { reservation: other, from, room } of plan.moves) {
      await logAuditAction(
        req,
        'ASSIGN_ROOM',
        'Reservation',
        other._id,
        `Booking #${other.bookingNumber} moved from Room ${from} to Room ${room.roomNumber} because the guest before it stays longer`
      );
    }
    const { balance } = changed.pricing;
    res.json({
      message: `Booking #${changed.bookingNumber} was changed.${balance < 0 ? ` ${birr(balance)} is due back to the guest.` : balance > 0 ? ` ${birr(balance)} is left to pay.` : ''}`,
      reservation: changed
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Cancel a booking or mark a no-show. Leaving out a fee that the rules ask for needs a manager. */
const endReservation =
  (status: 'CANCELLED' | 'NO_SHOW') =>
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const isNoShow = status === 'NO_SHOW';
      const reason = String(req.body.reason || '').trim() || (isNoShow ? 'Guest did not arrive' : 'Guest asked to cancel');
      const reservation = await findReservation(req.params.id);
      if (reservation.status === 'CHECKED_IN') {
        throw new HttpError(400, 'This guest is in house. Please check them out instead.');
      }
      if (reservation.status !== 'CONFIRMED' && reservation.status !== 'PENDING') {
        throw new HttpError(400, 'This booking is already closed.');
      }

      const terms = await endingTerms(reservation);
      const due = isNoShow ? terms.noShow.total : terms.cancel.total;
      const waived = req.body.waiveFee === true && due > 0;
      if (waived && !['SUPER_ADMIN', 'HOTEL_MANAGER'].includes(req.user?.role || '')) {
        throw new HttpError(403, 'Only a manager can leave out the fee. Please ask a manager.');
      }

      const { folio, fee } = await endBooking(reservation, { status, reason, chargeFee: !waived, staffId: req.user?._id });
      const birr = (amount: number) => `ETB ${amount.toLocaleString('en-US')}`;
      await logAuditAction(
        req,
        isNoShow ? 'MARK_NO_SHOW' : 'CANCEL_RESERVATION',
        'Reservation',
        reservation._id,
        `${isNoShow ? 'No-show' : 'Cancelled booking'} #${reservation.bookingNumber}: ${reason}. Fee ${birr(fee)}${waived ? `, left out by a manager (${birr(due)})` : ''}`
      );

      const money =
        folio.balance < 0
          ? ` ${birr(-folio.balance)} is due back to the guest: refund it from the bill.`
          : folio.balance > 0
            ? ` ${birr(folio.balance)} is still to be paid.`
            : '';
      res.json({
        message: `Booking #${reservation.bookingNumber} ${isNoShow ? 'is marked as a no-show' : 'was cancelled'}.${fee > 0 ? ` A fee of ${birr(fee)} was charged.` : ''}${money}`,
        reservation: await findReservation(reservation._id),
        folio
      });
    } catch (error) {
      sendError(res, error);
    }
  };

export const cancelReservation = endReservation('CANCELLED');
export const markNoShow = endReservation('NO_SHOW');

/** Rooms that are free for all the nights of a booking. */
export const listRoomsForReservation = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { _id, checkInDate, checkOutDate } = await findReservation(req.params.id);
    const types = await AvailabilityService.getAvailabilityForDateRange(checkInDate, checkOutDate, 1, _id);
    const free = await db().query.rooms.findMany({
      where: inArray(rooms._id, types.flatMap((type) => type.freeRoomIds)),
      with: { roomType: true },
      orderBy: asc(rooms.roomNumber)
    });
    res.json({ rooms: free });
  } catch (error) {
    sendError(res, error);
  }
};

export const assignRoom = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { reservation, room } = await changeRoomPlan(async () => {
      const booking = await findReservation(req.params.id);
      if (booking.status !== 'CONFIRMED' && booking.status !== 'PENDING') {
        throw new HttpError(400, 'A room can only be chosen before check-in. Use a room move for guests in house.');
      }
      const chosen = await db().query.rooms.findFirst({ where: eq(rooms._id, String(req.body.roomId || '')) });
      if (!chosen) throw new HttpError(404, 'Please choose a room.');
      if (!(await AvailabilityService.isRoomAvailable(chosen._id, booking.checkInDate, booking.checkOutDate, booking._id))) {
        throw new HttpError(409, `Room ${chosen.roomNumber} is not free for these dates.`);
      }
      await db().update(reservations).set({ assignedRoomId: chosen._id }).where(eq(reservations._id, booking._id));
      await db().update(folios).set({ roomId: chosen._id }).where(eq(folios.reservationId, booking._id));
      await syncReservedRooms();
      return { reservation: await findReservation(booking._id), room: chosen };
    });

    await logAuditAction(
      req,
      'ASSIGN_ROOM',
      'Reservation',
      reservation._id,
      `Room ${room.roomNumber} given to booking #${reservation.bookingNumber}`
    );
    res.json({ message: `Room ${room.roomNumber} was given to booking #${reservation.bookingNumber}.`, reservation });
  } catch (error) {
    sendError(res, error);
  }
};
