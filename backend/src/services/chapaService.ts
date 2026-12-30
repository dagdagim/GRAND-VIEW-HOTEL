import axios from 'axios';
import { AuditLog, Notification, Payment, Reservation, Stay } from '../models/index.js';
import { AvailabilityService } from './availabilityService.js';
import { EmailService } from './emailService.js';
import { FolioService } from './folioService.js';
import { finishStay } from './stayService.js';

export interface InitializeChapaParams {
  amount: number;
  currency?: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  txRef?: string;
  callbackUrl?: string;
  returnUrl?: string;
  title?: string;
  description?: string;
  metadata?: Record<string, any>;
}

export class ChapaService {
  private static getSecretKey(): string {
    return process.env.CHAPA_SECRET_KEY || 'CHASECK_TEST-EzF8SkHTiEva3p8xXcwKREFNpIHCq5hu';
  }

  private static getInitializeUrl(): string {
    return process.env.CHAPA_URL || 'https://api.chapa.co/v1/transaction/initialize';
  }

  private static getVerifyUrl(): string {
    return process.env.CHAPA_VERIFY_URL || 'https://api.chapa.co/v1/transaction/verify/';
  }

  /**
   * Initialize a hosted payment checkout session with Chapa API
   */
  public static async initializeTransaction(params: InitializeChapaParams): Promise<{
    checkoutUrl: string;
    txRef: string;
    raw: any;
  }> {
    const secretKey = this.getSecretKey();
    const initializeUrl = this.getInitializeUrl();

    const txRef = params.txRef || `tx-gvh-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;
    const validEmail = (params.email && emailRegex.test(params.email.trim()))
      ? params.email.trim()
      : 'guest.grandview@gmail.com';

    let cleanPhone: string | undefined = undefined;
    if (params.phone) {
      const digits = params.phone.replace(/[^0-9]/g, '');
      if (digits.length >= 9) {
        cleanPhone = digits.startsWith('251') ? `0${digits.slice(3)}` : (digits.startsWith('0') ? digits : `0${digits}`);
      }
    }

    const payload: any = {
      amount: String(params.amount),
      currency: params.currency || 'ETB',
      email: validEmail,
      first_name: (params.firstName || 'Guest').replace(/[^a-zA-Z0-9\s]/g, '').trim() || 'Guest',
      last_name: (params.lastName || 'Customer').replace(/[^a-zA-Z0-9\s]/g, '').trim() || 'Customer',
      tx_ref: txRef,
      callback_url: params.callbackUrl,
      return_url: params.returnUrl,
      customization: {
        title: (params.title || 'Grand View').replace(/[^a-zA-Z0-9\s._-]/g, '').trim().slice(0, 16),
        description: (params.description || 'Room Booking').replace(/[^a-zA-Z0-9\s._-]/g, '').trim().slice(0, 50)
      },
      meta: params.metadata || {}
    };

    if (cleanPhone) {
      payload.phone_number = cleanPhone;
    }

    try {
      const response = await axios.post(initializeUrl, payload, {
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json'
        },
        timeout: 15000
      });

      if (response.data && response.data.status === 'success') {
        return {
          checkoutUrl: response.data.data.checkout_url,
          txRef,
          raw: response.data
        };
      } else {
        throw new Error(response.data?.message || 'Chapa initialization failed.');
      }
    } catch (error: any) {
      console.error('Chapa transaction initialize error:', error.response?.data || error.message);
      const rawMsg = error.response?.data?.message;
      const errText = typeof rawMsg === 'object' 
        ? JSON.stringify(rawMsg) 
        : (typeof rawMsg === 'string' ? rawMsg : error.message);
      throw new Error(errText || 'Unable to connect to Chapa payment gateway.');
    }
  }

  /**
   * Verify a transaction with Chapa API by tx_ref
   */
  public static async verifyTransaction(txRef: string): Promise<{
    success: boolean;
    data: any;
    raw: any;
  }> {
    const secretKey = this.getSecretKey();
    const verifyUrl = `${this.getVerifyUrl()}${encodeURIComponent(txRef)}`;

    try {
      const response = await axios.get(verifyUrl, {
        headers: {
          Authorization: `Bearer ${secretKey}`
        },
        timeout: 15000
      });

      const isSuccess = response.data && response.data.status === 'success';
      return {
        success: isSuccess,
        data: response.data?.data,
        raw: response.data
      };
    } catch (error: any) {
      console.error(`Chapa verify error for tx_ref ${txRef}:`, error.response?.data || error.message);
      return {
        success: false,
        data: null,
        raw: error.response?.data || { error: error.message }
      };
    }
  }

  /**
   * Ask Chapa whether a payment went through and, the first time it did, record it. Safe to call
   * many times: the return page, the callback and the webhook can all arrive for one payment.
   */
  public static async verifyAndConfirmPayment(txRef: string): Promise<{
    verified: boolean;
    reservation?: any;
    payment?: any;
    message: string;
  }> {
    const payment = await Payment.findOne({ transactionId: txRef, paymentMethod: 'CHAPA' });
    if (!payment) return { verified: false, message: 'We could not find this payment.' };

    // A refunded payment was paid once, so it must not be recorded again
    if (payment.status !== 'PAID' && payment.status !== 'REFUNDED') {
      const { success, data } = await this.verifyTransaction(txRef);
      if (!success || String(data?.status).toLowerCase() !== 'success') {
        return { verified: false, message: 'Chapa has not confirmed this payment yet.' };
      }

      // The amount and currency must be what we asked for, not what the payer chose.
      const currency = String(data.currency || 'ETB').toUpperCase();
      if (Number(data.amount) + 0.01 < payment.amount || currency !== payment.currency) {
        console.error(`[Chapa] ${txRef}: expected ${payment.currency} ${payment.amount}, got ${currency} ${data.amount}`);
        return { verified: false, message: 'The amount paid does not match the amount due. Please contact the hotel.' };
      }

      const recorded = await Payment.findOneAndUpdate(
        { _id: payment._id, status: { $nin: ['PAID', 'REFUNDED'] } },
        {
          $set: {
            status: 'PAID',
            paidAt: new Date(),
            providerReference: data.reference || txRef,
            metadata: { ...(payment.metadata || {}), chapa: data }
          }
        },
        { new: true }
      );
      // Null means another request recorded it a moment ago and is sending the messages
      if (recorded) await this.afterFirstConfirmation(recorded);
    }

    return {
      verified: true,
      payment: await Payment.findById(payment._id),
      reservation: await Reservation.findById(payment.reservation).populate('roomType guest assignedRoom'),
      message: 'Payment confirmed.'
    };
  }

  private static async afterFirstConfirmation(payment: any): Promise<void> {
    await FolioService.recalculateFolio(payment.folio);
    const reservation: any = await Reservation.findById(payment.reservation).populate('roomType guest assignedRoom');
    const isCheckout = !!payment.metadata?.isCheckout;
    let note = '';

    if (reservation && !isCheckout) {
      reservation.paymentMethod = 'CHAPA';
      if (reservation.status === 'PENDING') {
        reservation.status = 'CONFIRMED';
        // A late payment can arrive after the hold ended and the room was given to someone else
        const { checkInDate, checkOutDate, assignedRoom } = reservation;
        const stillFree =
          assignedRoom &&
          (await AvailabilityService.isRoomAvailable(
            String(assignedRoom._id),
            checkInDate,
            checkOutDate,
            String(reservation._id)
          ));
        if (!stillFree) {
          reservation.assignedRoom =
            (await AvailabilityService.findAvailableRoomForType(
              String(reservation.roomType._id),
              checkInDate,
              checkOutDate
            )) || undefined;
          if (!reservation.assignedRoom) note = ' No room of this type is free: please assign a room by hand.';
        }
      } else if (reservation.status === 'CANCELLED' || reservation.status === 'NO_SHOW') {
        note = ' This booking had already ended: please refund the payment on the Billing page.';
      }
      await reservation.save();
    }

    await Notification.create({
      title: isCheckout ? 'Check-out payment received' : 'Online payment received',
      message: `ETB ${payment.amount.toLocaleString('en-US')} was paid with Chapa for booking #${reservation?.bookingNumber}.${note}`,
      type: 'PAYMENT_RECEIVED',
      referenceId: String(payment.reservation),
      referenceModel: 'Reservation',
      targetRoles: ['HOTEL_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT']
    });
    await AuditLog.create({
      userName: 'Chapa',
      action: 'PAYMENT_RECEIVED',
      resource: 'Payment',
      resourceId: String(payment._id),
      details: `Chapa confirmed ETB ${payment.amount} (ref ${payment.transactionId})`
    });

    if (isCheckout) {
      const stay = await Stay.findById(payment.metadata.stayId);
      const folio = await FolioService.recalculateFolio(payment.folio);
      if (stay && folio.balance <= 0) await finishStay(stay);
    } else if (reservation?.status === 'CONFIRMED') {
      await EmailService.sendBookingConfirmation(reservation, reservation.guest, reservation.roomType);
    }
  }
}
