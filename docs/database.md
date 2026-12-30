# Database

The hotel system keeps its data in PostgreSQL (14 or newer) and reads and writes it with [Drizzle ORM](https://orm.drizzle.team). This page explains how the data is laid out and how to work with it.

## Where things are

| What | Where |
| :--- | :--- |
| Tables, fixed lists of values and rules | `backend/src/db/schema.ts` |
| What can be loaded together with a row | `backend/src/db/relations.ts` |
| Connection, transactions and the room lock | `backend/src/db/client.ts` |
| Migrations, one file per change | `backend/drizzle/` |

## Commands

Run these in `backend/`. They use `DATABASE_URL` from `backend/.env`.

| Command | What it does |
| :--- | :--- |
| `npm run db:migrate` | Creates the tables or brings them up to date. Safe to run again. |
| `npm run db:generate` | Writes a new migration after a change in `schema.ts`. |
| `npm run seed` | **Deletes everything** and fills in a demo hotel. Refuses a database that is not on this computer. |
| `npm run test:availability` | Checks that a room is never booked twice and that room charges reach the bill. Local database only. |
| `npm run db:copy-from-mongo` | Copies the data of the old MongoDB database, see below. |

## How the data fits together

```
room_types ──< rooms
                 │
guests ──< reservations ──── stays ──< stay_rooms        (which rooms, from when to when)
                 │             │
                 │             ├──< guest_service_requests ─── housekeeping_tasks, maintenance_tickets
                 │             └──< restaurant_orders ──< order_items >── menu_items
                 │
               folios ──< folio_items
                 └──< payments ──< refunds
```

- **The reservation is the centre.** It has at most one stay and at most one bill (folio); both point to it.
- **The bill is the record of the money.** `folios` keeps the totals of its lines and payments, worked out again after every change. `reservations.pricing` holds the agreed price a night and a copy of the totals for lists.
- **Other tables:** `users`, `hotel_settings` (one row), `cashier_shifts`, `night_audits`, `restaurant_categories`, `restaurant_tables`, `audit_logs` and `notifications`.

## Conventions

- Keys are text. New ones are UUIDs; records copied from MongoDB kept their old id. The key is called `_id` in the code and the API, and `id` in the tables.
- A column that points to another table ends in `Id` (`guestId`). When the row itself is loaded, it has the name without it (`guest`).
- Names are camelCase in the code and snake_case in the tables.
- Money is `numeric(12,2)` in birr.
- Stay dates are calendar days (`date`). Everything else is an exact moment (`timestamptz`). The hotel day follows Addis Ababa time, see `backend/src/utils/hotelTime.ts`.

## Rules the database itself enforces

- A room has at most one guest in house, and a staff member at most one open cashier shift.
- A booking has one stay and one bill, and ends after it begins.
- A refund is never more than the payment.
- Booking, bill, payment, room and order numbers are unique, and nothing can point to a record that does not exist.

## Writing code that changes data

- Use `transaction(async () => { … })` when several changes belong together. Every `db()` inside it, also in the services it calls, uses the same transaction.
- Use `changeRoomPlan(async () => { … })` for anything that gives a guest a room or moves one. Only one runs at a time, so two people never get the same room.
- Inside either, wait for one query before starting the next, and never send emails or call Chapa.

## Moving from MongoDB

1. Create an empty PostgreSQL database and put its address in `backend/.env` as `DATABASE_URL`. Keep `MONGODB_URI` there for now.
2. `npm run db:migrate`
3. `npm run db:copy-from-mongo -- --check` lists problems and writes nothing.
4. Stop taking bookings, so nothing new is written to MongoDB.
5. `npm run db:copy-from-mongo` copies everything, compares the counts and the money totals of both databases, and keeps nothing if they differ.
6. Start the new version, check a few bookings and bills, then take `MONGODB_URI` out.

MongoDB is only read, so the old version keeps working until you switch. If records point to a guest, room or booking that was deleted, the copy stops and lists them; add `-- --leave-out-broken` to copy the rest.
