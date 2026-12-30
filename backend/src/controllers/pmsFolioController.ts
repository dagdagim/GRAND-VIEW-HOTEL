import { Response } from 'express';
import { and, asc, desc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { contains, db, Folio, folioItems, folios, guests, payments, refunds, reservations, stays, transaction } from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { billParts, FolioService } from '../services/folioService.js';
import { PaymentService } from '../services/paymentService.js';
import { getSettings } from '../services/settingsService.js';
import { guestsNamed, roomsNumbered } from './pmsReservationController.js';
import { HttpError, sendError } from '../utils/http.js';
import { round2 } from '../utils/pricing.js';

/** Bills, newest first, with search by guest, phone, booking, folio or room. */
export const listFolios = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = 25;
    const search = String(req.query.search || '').trim();
    const number = search.replace('#', '');
    const filter = and(
      status === 'UNPAID'
        ? and(eq(folios.status, 'OPEN'), gt(folios.balance, 0))
        : status === 'REFUND_DUE'
          ? lt(folios.balance, 0)
          : status === 'IN_HOUSE'
            ? inArray(
                folios.reservationId,
                db().select({ id: stays.reservationId }).from(stays).where(eq(stays.status, 'IN_HOUSE'))
              )
            : status && status !== 'ALL'
              ? eq(folios.status, status as Folio['status'])
              : undefined,
      search
        ? or(
            contains(folios.folioNumber, number),
            inArray(folios.guestId, guestsNamed(search)),
            inArray(folios.roomId, roomsNumbered(search)),
            inArray(
              folios.reservationId,
              db().select({ id: reservations._id }).from(reservations).where(contains(reservations.bookingNumber, number))
            )
          )
        : undefined
    );

    const [total, bills] = await Promise.all([
      db().$count(folios, filter),
      db().query.folios.findMany({
        where: filter,
        with: {
          guest: { columns: { _id: true, firstName: true, lastName: true, fullName: true, phone: true } },
          room: { columns: { _id: true, roomNumber: true } },
          reservation: { columns: { _id: true, bookingNumber: true, status: true, checkInDate: true, checkOutDate: true } }
        },
        orderBy: desc(folios.createdAt),
        limit,
        offset: (page - 1) * limit
      })
    ]);
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), folios: bills });
  } catch (error) {
    sendError(res, error);
  }
};

/** Bills of finished stays and cancelled bookings are records and must not change. */
const assertOpenBill = async (folioId: string, takingPayment = false) => {
  const folio = await db().query.folios.findFirst({ where: eq(folios._id, folioId), with: { stay: { columns: { status: true } } } });
  if (!folio) throw new HttpError(404, 'Bill not found.');
  if (folio.status === 'CLOSED') throw new HttpError(400, 'This bill is closed because the booking was cancelled.');
  if (!takingPayment && folio.stay?.status === 'CHECKED_OUT') {
    throw new HttpError(400, 'The guest has checked out, so this bill can no longer be changed.');
  }
  return folio;
};

export const getFolioDetails = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const folio = await db().query.folios.findFirst({
      where: eq(folios._id, id),
      with: {
        ...billParts,
        guest: true,
        room: true,
        reservation: true,
        items: { orderBy: asc(folioItems.line), with: { postedBy: { columns: { _id: true, name: true } } } }
      }
    });
    if (!folio) throw new HttpError(404, 'Bill not found.');

    const returned = await db().query.refunds.findMany({
      where: eq(refunds.folioId, id),
      with: { processedBy: { columns: { _id: true, name: true } } },
      orderBy: asc(refunds.refundedAt)
    });
    res.json({ folio, refunds: returned });
  } catch (error) {
    sendError(res, error);
  }
};

export const addFolioCharge = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { category, description, quantity = 1, unitPrice } = req.body;

    if (!category || !description || unitPrice === undefined) {
      throw new HttpError(400, 'Please fill in what the charge is for and its price.');
    }
    if (!(Number(unitPrice) > 0) || !(Number(quantity) >= 1)) {
      throw new HttpError(400, 'The price and quantity must be more than zero.');
    }
    await assertOpenBill(id);

    const updatedFolio = await FolioService.addCharge(id, {
      category,
      description,
      quantity: Number(quantity),
      unitPrice: Number(unitPrice),
      postedById: req.user?._id
    });

    await logAuditAction(
      req, 
      'ADD_FOLIO_CHARGE', 
      'Folio', 
      id, 
      `Added charge: ${description} (ETB ${unitPrice * quantity})`
    );

    res.json({ message: 'The charge was added to the bill.', folio: updatedFolio });
  } catch (error) {
    sendError(res, error);
  }
};

export const processPayment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params; // folio ID
    const { amount, paymentMethod, notes, providerReference } = req.body;

    const pmtAmount = round2(Number(amount) || 0);
    if (pmtAmount <= 0) throw new HttpError(400, 'Please enter the amount paid.');
    // Chapa payments are recorded only when Chapa confirms them
    if (!['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER'].includes(paymentMethod)) {
      throw new HttpError(400, 'Please choose cash, card, Telebirr or bank transfer.');
    }

    // In one go, so that a double click cannot take the same balance twice
    const { payment, folio } = await transaction(async () => {
      const bill = await FolioService.recalculateFolio((await assertOpenBill(id, true))._id);
      if (pmtAmount > bill.balance + 0.01) {
        throw new HttpError(400, `The payment is more than the balance of ETB ${Math.max(0, bill.balance).toLocaleString('en-US')}.`);
      }
      return PaymentService.recordPayment({
        folioId: bill._id,
        reservationId: bill.reservationId,
        guestId: bill.guestId,
        amount: pmtAmount,
        paymentMethod,
        notes,
        providerReference: providerReference || `${paymentMethod}-REF-${Date.now()}`,
        processedById: req.user?._id
      });
    });

    await logAuditAction(
      req, 
      'RECORD_PAYMENT', 
      'Payment', 
      payment._id, 
      `Recorded payment of ETB ${pmtAmount} via ${paymentMethod} on Folio #${folio.folioNumber}`
    );

    res.json({ message: 'The payment was recorded.', payment, folio });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Give money back. Front desk staff may return what the guest paid too much; anything beyond that
 * makes the bill unpaid again, so it needs a manager or an accountant.
 */
export const refundPayment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id, paymentId } = req.params;
    const { method, reference } = req.body;
    const amount = round2(Number(req.body.amount) || 0);
    const reason = String(req.body.reason || '').trim();

    const payment = await db().query.payments.findFirst({ where: and(eq(payments._id, paymentId), eq(payments.folioId, id)) });
    if (!payment) throw new HttpError(404, 'Payment not found.');
    if (payment.status !== 'PAID') throw new HttpError(400, 'Only a payment that was received can be refunded.');
    if (amount <= 0) throw new HttpError(400, 'Please enter the amount to give back.');
    if (!reason) throw new HttpError(400, 'Please write why the money is given back.');
    const left = round2(payment.amount - payment.refundAmount);
    if (amount > left) throw new HttpError(400, `Only ETB ${left.toLocaleString('en-US')} of this payment is left to refund.`);
    if (!['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER', 'CHAPA'].includes(method)) {
      throw new HttpError(400, 'Please choose how the money goes back.');
    }
    if (method === 'CHAPA' && payment.paymentMethod !== 'CHAPA') {
      throw new HttpError(400, 'Only a Chapa payment can go back through Chapa.');
    }
    if (method === 'CHAPA' && !String(reference || '').trim()) {
      throw new HttpError(400, 'Please make the refund in your Chapa account first, then enter its reference here.');
    }

    const before = await FolioService.recalculateFolio(payment.folioId);
    const overpaid = Math.max(0, -before.balance);
    const mayRefundAll = ['SUPER_ADMIN', 'HOTEL_MANAGER', 'ACCOUNTANT'].includes(req.user?.role || '');
    if (amount > overpaid && !mayRefundAll) {
      throw new HttpError(
        403,
        overpaid > 0
          ? `Only ETB ${overpaid.toLocaleString('en-US')} is due back to the guest. A larger refund needs a manager.`
          : 'Nothing is due back to the guest on this bill. A refund here needs a manager.'
      );
    }

    const folio = await transaction(async () => {
      const bill = await PaymentService.processRefund({
        paymentId,
        amount,
        method,
        reason,
        reference: String(reference || '').trim() || undefined,
        processedById: req.user?._id
      });
      // Money returned after check-out no longer counts as spent by the guest
      const departed = await db().$count(stays, and(eq(stays.reservationId, bill.reservationId), eq(stays.status, 'CHECKED_OUT')));
      if (departed > 0) {
        await db()
          .update(guests)
          .set({ totalSpend: sql`${guests.totalSpend} - ${amount}` })
          .where(eq(guests._id, bill.guestId));
      }
      return bill;
    });

    await logAuditAction(
      req,
      'REFUND_PAYMENT',
      'Payment',
      paymentId,
      `Refunded ETB ${amount} (${method}) on bill ${folio.folioNumber}. Reason: ${reason}`
    );
    res.json({ message: `ETB ${amount.toLocaleString('en-US')} was refunded.`, folio });
  } catch (error) {
    sendError(res, error);
  }
};

export const applyDiscount = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { discountAmount, reason } = req.body;

    const folio = await assertOpenBill(id);
    const amount = round2(Number(discountAmount));
    const beforeDiscount = folio.subtotal + folio.taxTotal + folio.serviceChargeTotal;
    if (!(amount >= 0 && amount <= beforeDiscount)) {
      throw new HttpError(400, `The discount must be between 0 and ETB ${beforeDiscount.toLocaleString('en-US')}.`);
    }
    const updatedFolio = await transaction(async () => {
      await db().update(folios).set({ discountTotal: amount }).where(eq(folios._id, folio._id));
      return FolioService.recalculateFolio(folio._id);
    });

    await logAuditAction(
      req, 
      'APPLY_DISCOUNT', 
      'Folio', 
      id, 
      `Applied discount of ETB ${discountAmount}. Reason: ${reason}`
    );

    res.json({ message: 'The discount was applied.', folio: updatedFolio });
  } catch (error) {
    sendError(res, error);
  }
};

export const getInvoice = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params; // folio ID
    const folio = await db().query.folios.findFirst({
      where: eq(folios._id, id),
      with: { ...billParts, guest: true, room: true, stay: true, reservation: { with: { roomType: true } } }
    });
    if (!folio) throw new HttpError(404, 'Bill not found.');
    const hotel = await getSettings();

    res.json({
      invoiceNumber: `INV-${folio.folioNumber.replace('FOL-', '')}`,
      invoiceDate: new Date(),
      hotel,
      folio,
      guest: folio.guest,
      reservation: folio.reservation,
      stay: folio.stay,
      room: folio.room,
      items: folio.items,
      payments: folio.payments,
      totals: {
        subtotal: folio.subtotal,
        taxTotal: folio.taxTotal,
        serviceChargeTotal: folio.serviceChargeTotal,
        discountTotal: folio.discountTotal,
        grandTotal: folio.grandTotal,
        paidTotal: folio.paidTotal,
        balance: folio.balance
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};
