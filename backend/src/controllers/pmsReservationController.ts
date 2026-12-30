import { Response } from 'express';
import { Folio, Guest, IReservation, IRoomType, Reservation, Room, RoomType } from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { AvailabilityService } from '../services/availabilityService.js';
import { endBooking, endingTerms } from '../services/bookingEndService.js';
import { EmailService } from '../services/emailService.js';
import { FolioService } from '../services/folioService.js';
import { PaymentService } from '../services/paymentService.js';
import { assertFits, createReservation, readStayDates } from '../services/reservationService.js';
import { syncReservedRooms } from '../services/roomService.js';
import { applyStayChange, planStayChange } from '../services/stayChangeService.js';
import { assertRoomReady, checkIn, emailPasscode } from '../services/stayService.js';
import { dayKey, hotelDay, nightsBetween, parseStayDate } from '../utils/hotelTime.js';
import { HttpError, searchRegex, sendError } from '../utils/http.js';
import { getRates, priceOf, round2 } from '../utils/pricing.js';

/** Filter for guests, booking numbers and rooms matching a search. */
export const reservationSearch = async (search: string) => {
  const words = search.trim().split(/\s+/).slice(0, 4).map(searchRegex);
  const [guests, rooms] = await Promise.all([
    Guest.find({
      $and: words.map((word) => ({ $or: [{ firstName: word }, { lastName: word }, { phone: word }, { email: word }] }))
    })
      .limit(500)
      .select('_id'),
    Room.find({ roomNumber: search.trim() }).select('_id')
  ]);
  return {
    guestIds: guests.map((guest) => guest._id),
    roomIds: rooms.map((room) => room._id),
    number: searchRegex(search.replace('#', ''))
  };
};

export const listReservations = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { source, status, search, startDate, endDate } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const filter: any = {};

    if (source && source !== 'ALL') filter.source = String(source);
    if (status && status !== 'ALL') filter.status = String(status);
    const from = parseStayDate(startDate);
    const to = parseStayDate(endDate);
    if (from || to) filter.checkInDate = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
    if (search) {
      const { guestIds, roomIds, number } = await reservationSearch(String(search));
      filter.$or = [{ bookingNumber: number }, { guest: { $in: guestIds } }, { assignedRoom: { $in: roomIds } }];
    }

    const [total, reservations] = await Promise.all([
      Reservation.countDocuments(filter),
      Reservation.find(filter)
        .populate('guest')
        .populate('roomType')
        .populate('assignedRoom')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
    ]);
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), reservations });
  } catch (error) {
    sendError(res, error);
  }
};

export const getReservationDetails = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const reservation = await Reservation.findById(req.params.id)
      .populate('guest')
      .populate('roomType')
      .populate('assignedRoom')
      .populate('stayRef');
    if (!reservation) throw new HttpError(404, 'Booking not found.');
    const folio = await Folio.findOne({ reservation: reservation._id }).populate('payments');
    const isOpen = reservation.status === 'PENDING' || reservation.status === 'CONFIRMED';
    res.json({ reservation, folio, terms: isOpen ? await endingTerms(reservation) : null });
  } catch (error) {
    sendError(res, error);
  }
};

const DESK_METHODS = ['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER'];
const DESK_SOURCES = ['PHONE', 'EMAIL', 'TRAVEL_AGENT', 'CORPORATE', 'OTHER'];

const exactly = (text: string): RegExp => new RegExp(`^${searchRegex(text).source}$`, 'i');

/** Save a booking that staff take for a guest: finds or adds the guest, holds the room, records the deposit. */
const bookForGuest = async (
  req: AuthenticatedRequest,
  options: { source: IReservation['source']; roomType: IRoomType; roomId?: string; checkInDate: Date; checkOutDate: Date }
) => {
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
  const sameName = { firstName: exactly(firstName), lastName: exactly(lastName) };
  let guest = await Guest.findOne({ ...sameName, $or: [{ phone }, ...(email ? [{ email }] : [])] });
  if (!guest) {
    guest = await Guest.create({
      firstName,
      lastName,
      phone,
      email: email || `walkin-${Date.now()}@hotel.guest`,
      idType: guestInfo.idType || 'PASSPORT',
      idNumber: String(guestInfo.idNumber || '').trim() || (options.source === 'WALK_IN' ? 'WALK-IN' : undefined),
      nationality: guestInfo.nationality || 'Ethiopian'
    });
  } else if (email && guest.email !== email) {
    guest.email = email;
    await guest.save();
  }

  const reservation = await createReservation({
    ...options,
    guestId: guest._id as any,
    adults,
    children,
    status: 'CONFIRMED',
    paymentMethod: deposit > 0 || options.source === 'WALK_IN' ? paymentMethod : 'PAY_AT_HOTEL',
    specialRequests,
    arrivalTime
  });
  const { total } = reservation.pricing;
  if (deposit > total) {
    await Reservation.deleteOne({ _id: reservation._id });
    throw new HttpError(400, `The payment must be between 0 and the total of ETB ${total.toLocaleString('en-US')}.`);
  }

  const folio = await FolioService.ensureFolio(reservation, reservation.assignedRoom);
  if (deposit > 0) {
    const payment = await PaymentService.initializePayment({
      folioId: String(folio._id),
      reservationId: String(reservation._id),
      guestId: String(guest._id),
      amount: deposit,
      paymentMethod,
      notes: options.source === 'WALK_IN' ? 'Walk-in payment' : 'Deposit for the booking',
      processedBy: String(req.user?._id)
    });
    await PaymentService.confirmPayment(String(payment._id));
  }
  return { reservation: (await Reservation.findById(reservation._id))!, guest, deposit };
};

export const createWalkInReservation = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomId, checkInNow = false, keyCardsIssued } = req.body;
    if (!roomId) throw new HttpError(400, 'Please choose a room.');
    const { checkInDate, checkOutDate } = readStayDates(req.body.checkInDate, req.body.checkOutDate);
    const room = await Room.findById(roomId);
    const roomType = room && (await RoomType.findById(room.roomType));
    if (!room || !roomType) throw new HttpError(404, 'Room not found.');
    if (checkInNow) {
      if (checkInDate > hotelDay()) throw new HttpError(400, 'A walk-in check-in must start today.');
      assertRoomReady(room);
    }

    const { reservation, guest, deposit } = await bookForGuest(req, {
      source: 'WALK_IN',
      roomType,
      roomId: String(room._id),
      checkInDate,
      checkOutDate
    });
    await logAuditAction(
      req,
      'WALK_IN_RESERVATION',
      'Reservation',
      String(reservation._id),
      `Walk-in booking #${reservation.bookingNumber} for ${guest.fullName} in Room ${room.roomNumber}. Paid ETB ${deposit}`
    );

    let message = `Booking #${reservation.bookingNumber} was made for Room ${room.roomNumber}.`;
    let guestAccessCode: string | undefined;
    if (checkInNow) {
      const { stay } = await checkIn(reservation, String(room._id), {
        keyCards: Number(keyCardsIssued) || 1,
        staffId: req.user?._id as any
      });
      const { sentTo } = await emailPasscode(stay, room);
      guestAccessCode = stay.guestAccessCode;
      message = `${guest.fullName} is checked in to Room ${room.roomNumber}.${sentTo ? ` The passcode was emailed to ${sentTo}.` : ` Room passcode: ${guestAccessCode}.`}`;
      await logAuditAction(req, 'CHECK_IN_GUEST', 'Stay', String(stay._id), `Checked in walk-in guest ${guest.fullName} to Room ${room.roomNumber}`);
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
    const rooms = await Room.find({ _id: { $in: types.flatMap((type) => type.freeRoomIds) } })
      .select('roomNumber floor roomType')
      .sort({ roomNumber: 1 });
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
        rooms: type.availableRoomsCount > 0 ? rooms.filter((room) => String(room.roomType) === type.roomTypeId) : []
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
    const roomType = roomTypeId && (await RoomType.findOne({ _id: String(roomTypeId), isActive: true }));
    if (!roomType) throw new HttpError(400, 'Please choose a room type.');
    if (roomId && !(await Room.exists({ _id: String(roomId), roomType: roomType._id }))) {
      throw new HttpError(400, 'Please choose a room of this type.');
    }

    const { reservation, guest, deposit } = await bookForGuest(req, {
      source,
      roomType,
      roomId: roomId ? String(roomId) : undefined,
      checkInDate,
      checkOutDate
    });
    await syncReservedRooms();
    const hasEmail = !guest.email.endsWith('@hotel.guest');
    const sent = hasEmail && (await EmailService.sendBookingConfirmation(reservation, guest, roomType)).success;

    await logAuditAction(
      req,
      'CREATE_RESERVATION',
      'Reservation',
      String(reservation._id),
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
    const reservation = await Reservation.findById(req.params.id);
    if (!reservation) throw new HttpError(404, 'Booking not found.');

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
          guestName: `${(other.guest as any).firstName} ${(other.guest as any).lastName}`,
          bookingNumber: other.bookingNumber,
          checkInDate: other.checkInDate,
          newRoomNumber: room.roomNumber
        }))
      });
      return;
    }

    const before = `${dayKey(hotelDay(reservation.checkInDate))} to ${dayKey(hotelDay(reservation.checkOutDate))}`;
    const { plan, reservation: changed } = await applyStayChange(reservation, change);
    const after = `${dayKey(plan.checkInDate)} to ${dayKey(plan.checkOutDate)}`;
    const birr = (amount: number) => `ETB ${Math.abs(amount).toLocaleString('en-US')}`;
    await logAuditAction(
      req,
      'CHANGE_RESERVATION',
      'Reservation',
      String(changed._id),
      `Changed booking #${changed.bookingNumber}: ${before} is now ${after}, Room ${plan.room.roomNumber}, total ${birr(plan.oldTotal)} is now ${birr(changed.pricing.total)}`
    );
    for (const { reservation: other, from, room } of plan.moves) {
      await logAuditAction(
        req,
        'ASSIGN_ROOM',
        'Reservation',
        String(other._id),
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
      const reservation = await Reservation.findById(req.params.id);
      if (!reservation) throw new HttpError(404, 'Booking not found.');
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

      const { folio, fee } = await endBooking(reservation, { status, reason, chargeFee: !waived, staffId: req.user?._id as any });
      const birr = (amount: number) => `ETB ${amount.toLocaleString('en-US')}`;
      await logAuditAction(
        req,
        isNoShow ? 'MARK_NO_SHOW' : 'CANCEL_RESERVATION',
        'Reservation',
        String(reservation._id),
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
        reservation: await Reservation.findById(reservation._id),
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
    const reservation = await Reservation.findById(req.params.id);
    if (!reservation) throw new HttpError(404, 'Booking not found.');
    const rooms = await Room.find({ isActive: true }).populate('roomType').sort({ roomNumber: 1 });
    const free = await Promise.all(
      rooms.map((room) =>
        AvailabilityService.isRoomAvailable(
          String(room._id),
          reservation.checkInDate,
          reservation.checkOutDate,
          String(reservation._id)
        )
      )
    );
    res.json({ rooms: rooms.filter((_, index) => free[index]) });
  } catch (error) {
    sendError(res, error);
  }
};

export const assignRoom = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const reservation = await Reservation.findById(req.params.id);
    if (!reservation) throw new HttpError(404, 'Booking not found.');
    if (reservation.status !== 'CONFIRMED' && reservation.status !== 'PENDING') {
      throw new HttpError(400, 'A room can only be chosen before check-in. Use a room move for guests in house.');
    }
    const room = await Room.findById(req.body.roomId);
    if (!room) throw new HttpError(404, 'Please choose a room.');
    const free = await AvailabilityService.isRoomAvailable(
      String(room._id),
      reservation.checkInDate,
      reservation.checkOutDate,
      String(reservation._id)
    );
    if (!free) throw new HttpError(409, `Room ${room.roomNumber} is not free for these dates.`);

    reservation.assignedRoom = room._id as any;
    await reservation.save();
    await Promise.all([Folio.updateOne({ reservation: reservation._id }, { room: room._id }), syncReservedRooms()]);

    await logAuditAction(req, 'ASSIGN_ROOM', 'Reservation', String(reservation._id), `Room ${room.roomNumber} given to booking #${reservation.bookingNumber}`);
    res.json({ message: `Room ${room.roomNumber} was given to booking #${reservation.bookingNumber}.`, reservation });
  } catch (error) {
    sendError(res, error);
  }
};
