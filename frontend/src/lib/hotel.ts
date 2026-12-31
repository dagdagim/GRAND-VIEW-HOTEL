import { useEffect, useState } from 'react';
import api from '../api/client';

export interface HotelInfo {
  phone: string;
  email: string;
  address: string;
  checkInTime: string;
  checkOutTime: string;
  cancellationPolicy: string;
  bookingPolicy: string;
  taxRate: number;
  serviceChargeRate: number;
}

/** Shown until the hotel's own settings arrive. */
const defaults: HotelInfo = {
  phone: '+251 11 667 8000',
  email: 'reservations@grandviewhotel.com',
  address: 'Cameroon Street, Bole Sub-City, Addis Ababa, Ethiopia',
  checkInTime: '14:00',
  checkOutTime: '11:00',
  cancellationPolicy: 'Free cancellation up to 24 hours before check-in. Later cancellations and no-shows pay for 1 night.',
  bookingPolicy: 'Please bring a government photo ID or passport.',
  taxRate: 0.15,
  serviceChargeRate: 0.1
};

let request: Promise<HotelInfo> | null = null;

const load = () => {
  request ??= api
    .get('/public/info')
    .then(({ data: { settings } }) => {
      const { contact = {}, address = {}, operational = {}, finance = {} } = settings;
      return {
        phone: contact.phone || defaults.phone,
        email: contact.email || defaults.email,
        address: [address.street, address.city, address.country].filter(Boolean).join(', ') || defaults.address,
        checkInTime: operational.checkInTime || defaults.checkInTime,
        checkOutTime: operational.checkOutTime || defaults.checkOutTime,
        cancellationPolicy: operational.cancellationPolicy || defaults.cancellationPolicy,
        bookingPolicy: operational.bookingPolicy || defaults.bookingPolicy,
        taxRate: finance.taxRate ?? defaults.taxRate,
        serviceChargeRate: finance.serviceChargeRate ?? defaults.serviceChargeRate
      };
    })
    .catch(() => {
      request = null;
      return defaults;
    });
  return request;
};

/** Contact details, times and tax rates from the manager's Settings page. */
export const useHotelInfo = (): HotelInfo => {
  const [info, setInfo] = useState(defaults);
  useEffect(() => {
    let active = true;
    load().then((value) => active && setInfo(value));
    return () => {
      active = false;
    };
  }, []);
  return info;
};

export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** 0.15 becomes "15%". */
export const percent = (rate: number) => `${Math.round(rate * 1000) / 10}%`;
