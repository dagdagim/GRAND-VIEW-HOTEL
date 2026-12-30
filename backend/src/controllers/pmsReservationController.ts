import { Response } from 'express';
import { Folio, Guest, Payment, Reservation, Room, RoomType } from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { AvailabilityService } from '../services/availabilityService.js';
import { FolioService } from '../services/folioService.js';
import { PaymentService } from '../services/paymentService.js';
import { createReservation, readStayDates } from '../services/reservationService.js';
import { syncReservedRooms } from '../services/roomService.js';
import { assertRoomReady, checkIn, emailPasscode } from '../services/stayService.js';
import { hotelDay, parseStayDate } from '../utils/hotelTime.js';
import { HttpError, searchRegex, sendError } from '../utils/http.js';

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
    res.json({ reservation, folio });
  } catch (error) {
    sendError(res, error);
  }
};

export const createWalkInReservation = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomId, guest: guestInfo = {}, paymentMethod = 'CASH', specialRequests, checkInNow = false, keyCardsIssued } = req.body;
    const firstName = String(guestInfo.firstName || '').trim();
    const lastName = String(guestInfo.lastName || '').trim();
    const phone = String(guestInfo.phone || '').trim();
    const email = String(guestInfo.email || '').toLowerCase().trim();
    const deposit = Math.round((Number(req.body.paidAmount) || 0) * 100) / 100;

    if (!roomId) throw new HttpError(400, 'Please choose a room.');
    if (!firstName || !lastName || !phone) throw new HttpError(400, "Please fill in the guest's name and phone number.");
    // Chapa payments are recorded only after Chapa confirms them, so they cannot be typed in here
    if (!['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER'].includes(paymentMethod)) {
      throw new HttpError(400, 'Please choose cash, card, Telebirr or bank transfer.');
    }

    const { checkInDate, checkOutDate } = readStayDates(req.body.checkInDate, req.body.checkOutDate);
    const room = await Room.findById(roomId);
    const roomType = room && (await RoomType.findById(room.roomType));
    if (!room || !roomType) throw new HttpError(404, 'Room not found.');
    if (checkInNow) {
      if (checkInDate > hotelDay()) throw new HttpError(400, 'A walk-in check-in must start today.');
      assertRoomReady(room);
    }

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
        idNumber: String(guestInfo.idNumber || '').trim() || 'WALK-IN',
        nationality: guestInfo.nationality || 'Ethiopian'
      });
    } else if (email && guest.email !== email) {
      guest.email = email;
      await guest.save();
    }

    const adults = Math.max(1, Math.floor(Number(req.body.adults)) || 1);
    const children = Math.max(0, Math.floor(Number(req.body.children)) || 0);
    const reservation = await createReservation({
      source: 'WALK_IN',
      guestId: guest._id as any,
      roomType,
      roomId: String(room._id),
      checkInDate,
      checkOutDate,
      adults,
      children,
      status: 'CONFIRMED',
      paymentMethod,
      specialRequests
    });
    const { total } = reservation.pricing;
    if (deposit < 0 || deposit > total) {
      await Reservation.deleteOne({ _id: reservation._id });
      throw new HttpError(400, `The payment must be between 0 and the total of ETB ${total.toLocaleString('en-US')}.`);
    }

    const folio = await FolioService.ensureFolio(reservation, room._id as any);
    if (deposit > 0) {
      const payment = await PaymentService.initializePayment({
        folioId: String(folio._id),
        reservationId: String(reservation._id),
        guestId: String(guest._id),
        amount: deposit,
        paymentMethod,
        notes: 'Walk-in payment',
        processedBy: String(req.user?._id)
      });
      await PaymentService.confirmPayment(String(payment._id));
    }

    await logAuditAction(
      req,
      'WALK_IN_RESERVATION',
      'Reservation',
      String(reservation._id),
      `Walk-in booking #${reservation.bookingNumber} for ${guest.fullName} in Room ${room.roomNumber}. Paid ETB ${deposit}`
    );

    let message = `Booking #${reservation.bookingNumber} was made for Room ${room.roomNumber}.`;
    let guestAccessCode: string | undefined;
    const fresh = (await Reservation.findById(reservation._id))!;
    if (checkInNow) {
      const { stay } = await checkIn(fresh, String(room._id), {
        keyCards: Number(keyCardsIssued) || 1,
        staffId: req.user?._id as any
      });
      const { sentTo } = await emailPasscode(stay, room);
      guestAccessCode = stay.guestAccessCode;
      message = `${guest.fullName} is checked in to Room ${room.roomNumber}.${sentTo ? ` The passcode was emailed to ${sentTo}.` : ` Room passcode: ${guestAccessCode}.`}`;
      await logAuditAction(req, 'CHECK_IN_GUEST', 'Stay', String(stay._id), `Checked in walk-in guest ${guest.fullName} to Room ${room.roomNumber}`);
    }
    res.status(201).json({ message, reservation: fresh, guestAccessCode });
  } catch (error) {
    sendError(res, error);
  }
};

const exactly = (text: string): RegExp => new RegExp(`^${searchRegex(text).source}$`, 'i');

export const cancelReservation = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const reason = String(req.body.reason || '').trim() || 'Guest asked to cancel';
    const reservation = await Reservation.findById(req.params.id);
    if (!reservation) throw new HttpError(404, 'Booking not found.');
    if (reservation.status === 'CHECKED_IN') {
      throw new HttpError(400, 'This guest is in house. Please check them out instead.');
    }
    if (reservation.status !== 'CONFIRMED' && reservation.status !== 'PENDING') {
      throw new HttpError(400, 'This booking is already closed and cannot be cancelled.');
    }

    reservation.status = 'CANCELLED';
    reservation.cancellationReason = reason;
    reservation.cancelledAt = new Date();
    await reservation.save();

    await Promise.all([
      Payment.updateMany({ reservation: reservation._id, status: 'PENDING' }, { status: 'CANCELLED' }),
      Folio.updateOne({ reservation: reservation._id }, { status: 'CLOSED', closedAt: new Date() }),
      syncReservedRooms()
    ]);

    await logAuditAction(req, 'CANCEL_RESERVATION', 'Reservation', String(reservation._id), `Cancelled booking #${reservation.bookingNumber}: ${reason}`);
    const paid = reservation.pricing.paidAmount;
    res.json({
      message: `Booking #${reservation.bookingNumber} was cancelled.${paid > 0 ? ` The guest has paid ETB ${paid.toLocaleString('en-US')}: please refund it as your policy says.` : ''}`,
      reservation
    });
  } catch (error) {
    sendError(res, error);
  }
};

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
