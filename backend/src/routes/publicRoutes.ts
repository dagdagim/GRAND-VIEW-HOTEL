import { Router } from 'express';
import { 
  getHotelInfo, 
  getRoomTypes, 
  getRoomTypeDetails, 
  checkAvailability, 
  createBooking, 
  getBookingByNumber,
  sendContactMessage
} from '../controllers/publicBookingController.js';
import {
  initializeChapaPayment,
  verifyChapaPayment,
  chapaCallback,
  chapaWebhook
} from '../controllers/chapaController.js';
import { bookingLimit, lookupLimit, messageLimit } from '../middleware/rateLimit.js';

const router = Router();

router.get('/info', getHotelInfo);
router.get('/rooms', getRoomTypes);
router.get('/rooms/:id', getRoomTypeDetails);
router.get('/availability', checkAvailability);
router.post('/booking', bookingLimit, createBooking);
router.get('/booking/:bookingNumber', lookupLimit, getBookingByNumber);
router.post('/contact', messageLimit, sendContactMessage);

// Chapa Payment Integration Endpoints
router.post('/chapa/initialize', bookingLimit, initializeChapaPayment);
router.get('/chapa/verify/:txRef', lookupLimit, verifyChapaPayment);
router.get('/chapa/callback/:txRef', chapaCallback);
router.post('/chapa/webhook', chapaWebhook);

export default router;
