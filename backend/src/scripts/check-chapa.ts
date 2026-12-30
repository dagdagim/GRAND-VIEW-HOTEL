import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import type { Express } from 'express';

/*
 * Checks online payments from start to end, on a seeded database on this computer. A small server
 * stands in for Chapa and for the mail service, so no key is needed and nothing leaves the computer.
 */

let failed = 0;
const check = (what: string, passed: boolean): void => {
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${what}`);
  if (!passed) failed++;
};

type Transaction = { status: string; amount: string; currency: string; reference: string };

const main = async (): Promise<void> => {
  const chapa = new Map<string, Transaction>();
  let mails = 0;
  const standIn = createServer((req, res) => {
    let body = '';
    req.on('data', (part) => (body += part));
    req.on('end', () => {
      const answer = (data: unknown): void => void res.setHeader('content-type', 'application/json').end(JSON.stringify(data));
      if (req.url === '/mail') {
        mails++;
        return answer({ success: true, messageId: 'check' });
      }
      if (req.url === '/start') {
        const { tx_ref, amount, currency } = JSON.parse(body);
        chapa.set(tx_ref, { status: 'pending', amount, currency, reference: `CHECK-${tx_ref}` });
        return answer({ status: 'success', data: { checkout_url: `http://checkout.invalid/${tx_ref}` } });
      }
      const found = chapa.get(decodeURIComponent(req.url!.replace('/verify/', '')));
      answer(found ? { status: 'success', data: found } : { status: 'failed', message: 'not found' });
    });
  });
  await new Promise<void>((ready) => standIn.listen(0, '127.0.0.1', ready));
  const base = `http://127.0.0.1:${(standIn.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    CHAPA_URL: `${base}/start`,
    CHAPA_VERIFY_URL: `${base}/verify/`,
    CHAPA_SECRET_KEY: 'only-for-this-check',
    GMAIL_WEBHOOK_URL: `${base}/mail`,
    VERCEL: '1' // the app then does not open its usual port
  });

  // Loaded only now, so that everything below uses the settings above
  const { db, folios, notifications, payments, pool, reservations } = await import('../db/index.js');
  const { createReservation } = await import('../services/reservationService.js');
  const { addDays, hotelDay } = await import('../utils/hotelTime.js');
  // How a default export arrives depends on what runs this file
  const loaded = (await import('../server.js')).default as unknown as Express & { default?: Express };
  const app = loaded.default ?? loaded;

  const { hostname } = new URL(process.env.DATABASE_URL!);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw new Error('These checks only run against a database on this computer.');
  const guest = await db().query.guests.findFirst();
  const roomType = await db().query.roomTypes.findFirst();
  if (!guest || !roomType) throw new Error('Please fill the database first with "npm run seed".');

  const server = app.listen(0, '127.0.0.1');
  await new Promise((ready) => server.once('listening', ready));
  const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/public/chapa`;
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(api + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    return { status: res.status, data: (await res.json()) as any };
  };

  const booking = await createReservation({
    source: 'WEBSITE',
    guestId: guest._id,
    roomType,
    checkInDate: addDays(hotelDay(), 310),
    checkOutDate: addDays(hotelDay(), 312),
    adults: 1,
    children: 0,
    status: 'PENDING',
    paymentMethod: 'CHAPA'
  });
  const now = async () => (await db().query.reservations.findFirst({ where: eq(reservations._id, booking._id) }))!;
  const bill = async () => (await db().query.folios.findFirst({ where: eq(folios.reservationId, booking._id) }))!;

  try {
    const start = await call('/initialize', { bookingNumber: booking.bookingNumber, amount: 1 });
    const { txRef } = start.data;
    const owed = (await bill()).balance;
    check('a payment page is opened', start.status === 200 && start.data.checkoutUrl?.endsWith(txRef));
    check('the amount comes from the bill, not from the browser', owed > 1 && Number(chapa.get(txRef)?.amount) === owed);

    const early = await call(`/verify/${txRef}`);
    check('an unpaid payment does not confirm the booking', early.data.verified === false && (await now()).status === 'PENDING');

    await call('/webhook', { tx_ref: txRef, status: 'success' });
    check('a false message "paid" is not believed', (await now()).status === 'PENDING');

    Object.assign(chapa.get(txRef)!, { status: 'success', amount: '1' });
    check('too small an amount is refused', (await call(`/verify/${txRef}`)).data.verified === false && (await now()).status === 'PENDING');

    Object.assign(chapa.get(txRef)!, { amount: String(owed), currency: 'USD' });
    check('another currency is refused', (await call(`/verify/${txRef}`)).data.verified === false && (await now()).status === 'PENDING');

    // The webhook, the return page and an impatient guest, all in the same moment
    chapa.get(txRef)!.currency = 'ETB';
    await Promise.all([call('/webhook', { tx_ref: txRef }), call(`/verify/${txRef}`), call(`/verify/${txRef}`)]);
    const paid = await db().query.payments.findMany({ where: eq(payments.reservationId, booking._id) });
    const told = await db().query.notifications.findMany({ where: eq(notifications.referenceId, booking._id) });
    check('the booking is confirmed after a real payment', (await now()).status === 'CONFIRMED');
    check('the money is on the bill once', paid.length === 1 && paid[0].status === 'PAID' && (await bill()).balance === 0);
    check('staff and guest are told once', told.filter(({ type }) => type === 'PAYMENT_RECEIVED').length === 1 && mails === 1);

    const again = await call('/initialize', { bookingNumber: booking.bookingNumber });
    check('a paid booking cannot be paid again', again.status === 400);
    check('an unknown payment is not verified', (await call('/verify/tx-unknown')).data.verified === false);

    delete process.env.CHAPA_SECRET_KEY;
    const { ChapaService } = await import('../services/chapaService.js');
    const withoutKey = await ChapaService.initializeTransaction({ amount: 1, email: '', firstName: '', lastName: '' }).catch((error) => error);
    check('without a key no payment is started', withoutKey instanceof Error);
  } finally {
    await db().delete(notifications).where(eq(notifications.referenceId, booking._id));
    await db().delete(payments).where(eq(payments.reservationId, booking._id));
    await db().delete(folios).where(eq(folios.reservationId, booking._id));
    await db().delete(reservations).where(eq(reservations._id, booking._id));
    server.close();
    standIn.close();
    await pool.end();
  }
};

main()
  .catch((error) => {
    failed++;
    console.error(error?.cause ?? error);
  })
  .then(() => {
    console.log(failed === 0 ? '\nAll checks passed.' : `\n${failed} failed.`);
    process.exit(failed === 0 ? 0 : 1);
  });
