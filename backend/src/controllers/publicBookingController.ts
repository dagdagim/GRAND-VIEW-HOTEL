import { Request, Response } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { changeRoomPlan, db, guests, notifications, reservations, rooms, roomTypes } from '../db/index.js';
import { AvailabilityService } from '../services/availabilityService.js';
import { EmailService } from '../services/emailService.js';
import { FolioService } from '../services/folioService.js';
import { getSettings } from '../services/settingsService.js';
import { assertFits, createReservation, readStayDates } from '../services/reservationService.js';
import { startBookingPayment } from './chapaController.js';
import { HttpError, sendError } from '../utils/http.js';

export const getHotelInfo = async (req: Request, res: Response): Promise<void> => {
  try {
    // The Wi-Fi password is for checked-in guests only
    const { wifiSsid, wifiPassword, ...publicSettings } = await getSettings();
    res.json({ settings: publicSettings });
  } catch (error) {
    sendError(res, error);
  }
};

export const getRoomTypes = async (req: Request, res: Response): Promise<void> => {
  try {
    const [types, allRooms] = await Promise.all([
      db().select().from(roomTypes).where(eq(roomTypes.isActive, true)).orderBy(asc(roomTypes.displayOrder)),
      db()
        .select({ floor: rooms.floor, roomTypeId: rooms.roomTypeId })
        .from(rooms)
        .where(eq(rooms.isActive, true))
        .orderBy(asc(rooms.roomNumber))
    ]);
    // Where each room sits in the building, for the 3D model on the website. Says nothing about who is staying.
    const roomsOnFloor = new Map<number, number>();
    const places = allRooms.map((room) => {
      const spot = (roomsOnFloor.get(room.floor) || 0) + 1;
      roomsOnFloor.set(room.floor, spot);
      return { roomTypeId: room.roomTypeId, floor: room.floor, spot };
    });
    // The same for every visitor, so Vercel may answer at once from its cache. A new price shows within a minute.
    res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=300' });
    res.json({
      roomTypes: types.map((type) => ({
        ...type,
        places: places.filter((place) => place.roomTypeId === type._id).map(({ floor, spot }) => ({ floor, spot }))
      }))
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const getRoomTypeDetails = async (req: Request, res: Response): Promise<void> => {
  try {
    const roomType = await db().query.roomTypes.findFirst({ where: eq(roomTypes._id, req.params.id) });
    if (!roomType) {
      res.status(404).json({ error: 'Room type not found' });
      return;
    }
    res.json({ roomType });
  } catch (error) {
    sendError(res, error);
  }
};

export const checkAvailability = async (req: Request, res: Response): Promise<void> => {
  try {
    const { checkIn, checkOut, guests = 1 } = req.query;

    if (!checkIn || !checkOut) {
      res.status(400).json({ error: 'checkIn and checkOut dates are required.' });
      return;
    }

    const { checkInDate, checkOutDate, nights } = readStayDates(checkIn, checkOut);

    const guestCount = Math.max(1, parseInt(guests as string, 10) || 1);
    const availability = await AvailabilityService.getAvailabilityForDateRange(
      checkInDate,
      checkOutDate,
      guestCount
    );

    res.json({
      checkInDate,
      checkOutDate,
      nights,
      guests: guestCount,
      availability
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const createBooking = async (req: Request, res: Response): Promise<void> => {
  try {
    const { roomTypeId, guest: guestInfo = {}, paymentMethod = 'PAY_AT_HOTEL', specialRequests, arrivalTime, promoCode } = req.body;
    const text = (value: unknown, max = 120) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
    const firstName = text(guestInfo.firstName);
    const lastName = text(guestInfo.lastName);
    const email = text(guestInfo.email).toLowerCase();
    const phone = text(guestInfo.phone, 30);

    if (!roomTypeId || !firstName || !lastName || !email || !phone) {
      throw new HttpError(400, 'Please fill in your name, email and phone number.');
    }
    if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(email)) throw new HttpError(400, 'Please enter a valid email address.');
    if (phone.replace(/\D/g, '').length < 9) throw new HttpError(400, 'Please enter a valid phone number.');
    // Only Chapa really takes money online. Anything else would mark a booking paid with no payment.
    if (paymentMethod !== 'CHAPA' && paymentMethod !== 'PAY_AT_HOTEL') {
      throw new HttpError(400, 'Please choose to pay online with Chapa or to pay at the hotel.');
    }

    const { checkInDate, checkOutDate } = readStayDates(req.body.checkInDate, req.body.checkOutDate);
    const roomType = await db().query.roomTypes.findFirst({
      where: and(eq(roomTypes._id, String(roomTypeId)), eq(roomTypes.isActive, true))
    });
    if (!roomType) throw new HttpError(404, 'This room type does not exist.');

    const adults = Math.max(1, Math.floor(Number(req.body.adults)) || 1);
    const children = Math.max(0, Math.floor(Number(req.body.children)) || 0);
    assertFits(roomType, adults, children);

    const isChapa = paymentMethod === 'CHAPA';
    const { reservation, guest } = await changeRoomPlan(async () => {
      const known = await db().query.guests.findFirst({ where: eq(guests.email, email), orderBy: desc(guests.createdAt) });
      const [person] = known
        ? await db().update(guests).set({ firstName, lastName, phone }).where(eq(guests._id, known._id)).returning()
        : await db()
            .insert(guests)
            .values({ firstName, lastName, email, phone, nationality: text(guestInfo.nationality) || 'Ethiopian' })
            .returning();
      const booking = await createReservation({
        source: 'WEBSITE',
        guestId: person._id,
        roomType,
        checkInDate,
        checkOutDate,
        adults,
        children,
        status: isChapa ? 'PENDING' : 'CONFIRMED',
        paymentMethod,
        specialRequests: text(specialRequests, 1000),
        arrivalTime: text(arrivalTime, 10) || '14:00',
        promoCode: text(promoCode, 40).toUpperCase() || undefined
      });
      await FolioService.ensureFolio(booking);
      return { reservation: booking, guest: person };
    });

    let session: { checkoutUrl?: string; txRef?: string } = {};
    let paymentError: string | undefined;
    if (isChapa) {
      try {
        session = await startBookingPayment(req, reservation, guest);
      } catch (error: any) {
        console.error('[Chapa] Payment page failed for a new booking:', error.message);
        paymentError = 'Your room is held for one hour, but the payment page could not be opened. Please try the payment again.';
      }
    } else {
      await EmailService.sendBookingConfirmation(reservation, guest, roomType);
    }

    await db()
      .insert(notifications)
      .values({
        title: 'New online booking',
        message: `Booking #${reservation.bookingNumber}: ${guest.fullName}, ${roomType.name}, ${reservation.nights} night${reservation.nights > 1 ? 's' : ''}. ${isChapa ? 'Waiting for online payment.' : 'Will pay at the hotel.'}${reservation.promoCode ? ` Offer asked for: ${reservation.promoCode}.` : ''}`,
        type: 'NEW_ONLINE_BOOKING',
        referenceId: reservation._id,
        referenceModel: 'Reservation',
        targetRoles: ['HOTEL_MANAGER', 'RECEPTIONIST']
      });

    res.status(201).json({
      message: 'Booking created.',
      ...session,
      paymentError,
      booking: { bookingNumber: reservation.bookingNumber, status: reservation.status, pricing: reservation.pricing }
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** What a guest sees for a booking number. Contact details are masked because anyone could type a number. */
export const getBookingByNumber = async (req: Request, res: Response): Promise<void> => {
  try {
    const reservation = await db().query.reservations.findFirst({
      where: eq(reservations.bookingNumber, req.params.bookingNumber.toUpperCase().trim()),
      with: { guest: true, roomType: true }
    });
    if (!reservation) throw new HttpError(404, 'We could not find a booking with this number.');

    const { guest, roomType } = reservation;
    const [mailName = '', mailHost = ''] = guest.email.split('@');
    const { bookingNumber, checkInDate, checkOutDate, nights, adults, children, status, paymentStatus, paymentMethod } = reservation;

    res.json({
      reservation: {
        bookingNumber,
        checkInDate,
        checkOutDate,
        nights,
        adults,
        children,
        status,
        paymentStatus,
        paymentMethod,
        pricing: reservation.pricing,
        arrivalTime: reservation.arrivalTime,
        specialRequests: reservation.specialRequests,
        promoCode: reservation.promoCode,
        paymentGatewayReference: reservation.paymentGatewayReference,
        createdAt: reservation.createdAt,
        guest: {
          fullName: guest.fullName,
          email: mailName ? `${mailName.slice(0, 2)}***@${mailHost}` : undefined,
          phone: guest.phone ? `*** ${guest.phone.slice(-3)}` : undefined
        },
        roomType: {
          name: roomType.name,
          category: roomType.category,
          bedType: roomType.bedType,
          mealPlan: roomType.mealPlan,
          images: roomType.images,
          cancellationPolicy: roomType.cancellationPolicy
        }
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** A message from the website's contact form goes to reception's alerts. */
export const sendContactMessage = async (req: Request, res: Response): Promise<void> => {
  try {
    const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
    const name = text(req.body.name, 100);
    const email = text(req.body.email, 150);
    const phone = text(req.body.phone, 30);
    const message = text(req.body.message, 2000);
    if (!name || !email || !message) throw new HttpError(400, 'Please fill in your name, email and message.');

    await db()
      .insert(notifications)
      .values({
        title: `Message from ${name}: ${text(req.body.subject, 80) || 'General Inquiry'}`,
        message: `${message}\n\nReply to: ${email}${phone ? ` or ${phone}` : ''}`,
        type: 'GUEST_MESSAGE',
        targetRoles: ['HOTEL_MANAGER', 'RECEPTIONIST']
      });
    res.status(201).json({ message: 'Your message was sent to reception.' });
  } catch (error) {
    sendError(res, error);
  }
};
