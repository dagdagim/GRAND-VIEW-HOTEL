import { Request, Response } from 'express';
import { Reservation } from '../models/index.js';
import { ChapaService } from '../services/chapaService.js';
import { FolioService } from '../services/folioService.js';
import { PaymentService } from '../services/paymentService.js';
import { clientUrlFor, HttpError, sendError, serverUrl } from '../utils/http.js';

/** Open a Chapa payment page for what is still owed on a booking. The amount never comes from the browser. */
export const startBookingPayment = async (req: Request, reservation: any) => {
  const { bookingNumber, guest } = reservation;
  const folio = await FolioService.recalculateFolio((await FolioService.ensureFolio(reservation))._id as any);
  if (folio.balance <= 0) throw new HttpError(400, 'This booking is already fully paid.');

  const txRef = `tx-gvh-${bookingNumber.toLowerCase()}-${Date.now()}`;
  const session = await ChapaService.initializeTransaction({
    amount: folio.balance,
    currency: 'ETB',
    email: guest.email,
    firstName: guest.firstName,
    lastName: guest.lastName,
    phone: guest.phone,
    txRef,
    callbackUrl: `${serverUrl()}/api/public/chapa/callback/${txRef}`,
    returnUrl: `${clientUrlFor(req)}/booking/confirmation/${bookingNumber}?tx_ref=${txRef}`,
    title: 'Grand View',
    description: `Room Stay ${bookingNumber}`,
    metadata: { reservationId: String(reservation._id) }
  });

  await PaymentService.initializePayment({
    transactionId: txRef,
    folioId: String(folio._id),
    reservationId: String(reservation._id),
    guestId: String(guest._id),
    amount: folio.balance,
    paymentMethod: 'CHAPA',
    notes: `Online payment for booking #${bookingNumber}`
  });
  await Reservation.updateOne({ _id: reservation._id }, { paymentGatewayReference: txRef });

  return { checkoutUrl: session.checkoutUrl, txRef };
};

export const initializeChapaPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    const reservation = await Reservation.findOne({
      bookingNumber: String(req.body.bookingNumber || '').toUpperCase().trim()
    }).populate('guest');
    if (!reservation) throw new HttpError(404, 'Booking not found.');
    if (!['PENDING', 'CONFIRMED'].includes(reservation.status)) {
      throw new HttpError(400, 'This booking can no longer be paid online. Please contact the hotel.');
    }

    let session;
    try {
      session = await startBookingPayment(req, reservation);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(502, 'The payment page could not be opened. Please try again in a moment.');
    }
    res.json({ success: true, ...session });
  } catch (error) {
    sendError(res, error);
  }
};

export const verifyChapaPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { verified, message, reservation } = await ChapaService.verifyAndConfirmPayment(req.params.txRef);
    res.json({ verified, message, bookingNumber: reservation?.bookingNumber });
  } catch (error) {
    sendError(res, error);
  }
};

export const chapaCallback = async (req: Request, res: Response): Promise<void> => {
  const { txRef } = req.params;
  let bookingNumber: string | undefined;
  try {
    bookingNumber = (await ChapaService.verifyAndConfirmPayment(txRef)).reservation?.bookingNumber;
  } catch (error) {
    console.error('[Chapa] Callback failed:', error);
  }
  res.redirect(
    bookingNumber
      ? `${clientUrlFor(req)}/booking/confirmation/${bookingNumber}?tx_ref=${encodeURIComponent(txRef)}`
      : clientUrlFor(req)
  );
};

/** Chapa calls this when a payment changes. The body is only a hint: the payment is always checked with Chapa. */
export const chapaWebhook = async (req: Request, res: Response): Promise<void> => {
  try {
    const txRef = req.body?.tx_ref || req.body?.trx_ref;
    if (typeof txRef === 'string') await ChapaService.verifyAndConfirmPayment(txRef);
    res.json({ status: 'success' });
  } catch (error) {
    sendError(res, error);
  }
};
