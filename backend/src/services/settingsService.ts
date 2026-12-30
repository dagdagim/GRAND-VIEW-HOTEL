import { db, HotelSettings, hotelSettings } from '../db/index.js';

/** Used until the hotel saves its own settings. */
export const DEFAULT_SETTINGS = {
  hotelName: 'Grand View Hotel & Suites',
  legalName: 'Grand View Hospitality PLC',
  tagline: 'Your stay, thoughtfully made.',
  description:
    'A premier luxury destination offering world-class comfort, exquisite dining, panoramic views, and unmatched Ethiopian hospitality.',
  logo: '/images/hotel-logo.svg',
  address: { street: 'Cameroon Street, Bole Sub-City', city: 'Addis Ababa', subCity: 'Bole', country: 'Ethiopia', zipCode: '1000' },
  contact: {
    phone: '+251 11 667 8000',
    email: 'reservations@grandviewhotel.com',
    website: 'https://grandviewhotel.et',
    supportEmail: 'concierge@grandviewhotel.com'
  },
  operational: {
    checkInTime: '14:00',
    checkOutTime: '11:00',
    bookingPolicy:
      'Guaranteed reservations require valid identification upon check-in. Government issued photo ID or passport required.',
    cancellationPolicy:
      'Free cancellation up to 48 hours prior to arrival date. Late cancellations or no-shows incur 1 night room charge.',
    maxGuestsPerBooking: 8
  },
  cancellation: { freeHours: 48, lateFeeNights: 1, noShowFeeNights: 1 },
  finance: {
    currency: 'ETB',
    currencySymbol: 'ETB',
    taxRate: 0.15,
    serviceChargeRate: 0.1,
    acceptedPaymentMethods: ['CASH', 'CREDIT_CARD', 'CHAPA', 'TELEBIRR', 'BANK_TRANSFER'],
    chapaEnabled: true,
    telebirrEnabled: true,
    stripeEnabled: false
  },
  wifiSsid: 'GrandView_Guest_5G',
  wifiPassword: 'WelcomeGrandView2026',
  features: [
    'Heated Infinity Pool',
    'Zoma Wellness & Spa',
    'Abyssinia Fine Dining Restaurant',
    '24/7 Executive Business Lounge',
    'Complimentary Airport Shuttle',
    'High-Speed Wi-Fi 6',
    'Rooftop Terrace & Bar',
    'State-of-the-Art Fitness Center'
  ]
};

export const getSettings = async (): Promise<HotelSettings> =>
  (await db().query.hotelSettings.findFirst()) ?? (await db().insert(hotelSettings).values(DEFAULT_SETTINGS).returning())[0];
