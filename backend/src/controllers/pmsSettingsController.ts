import { Response } from 'express';
import { and, arrayContains, desc, eq, or, SQL, sql } from 'drizzle-orm';
import { auditLogs, db, hotelSettings, notifications } from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { getSettings } from '../services/settingsService.js';
import { HttpError, sendError } from '../utils/http.js';

export const getHotelSettings = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    res.json({ settings: await getSettings() });
  } catch (error) {
    sendError(res, error);
  }
};

const TEXT_FIELDS = [
  'hotelName',
  'legalName',
  'tagline',
  'description',
  'wifiSsid',
  'wifiPassword',
  'address.street',
  'address.city',
  'address.subCity',
  'address.country',
  'contact.phone',
  'contact.email',
  'contact.website',
  'contact.supportEmail',
  'operational.checkInTime',
  'operational.checkOutTime',
  'operational.bookingPolicy',
  'operational.cancellationPolicy'
];
const COUNT_FIELDS = ['cancellation.freeHours', 'cancellation.lateFeeNights', 'cancellation.noShowFeeNights'];
const RATE_FIELDS = ['finance.taxRate', 'finance.serviceChargeRate'];

export const updateHotelSettings = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const settings: Record<string, any> = await getSettings();
    const sent = (path: string) => path.split('.').reduce((value: any, key) => value?.[key], req.body);

    const set = (path: string, value: unknown) => {
      const [section, key] = path.split('.');
      if (key) settings[section] = { ...settings[section], [key]: value };
      else settings[section] = value;
    };

    // Set field by field, so a form that sends part of a section does not wipe the rest of it
    for (const path of TEXT_FIELDS) {
      const value = sent(path);
      if (typeof value === 'string') set(path, value.trim());
    }
    for (const path of RATE_FIELDS) {
      const value = sent(path);
      if (value === undefined) continue;
      const rate = Number(value);
      if (!(rate >= 0 && rate <= 1)) throw new HttpError(400, 'Tax and service charge must be between 0% and 100%.');
      set(path, rate);
    }
    for (const path of COUNT_FIELDS) {
      const value = sent(path);
      if (value === undefined) continue;
      const count = Number(value);
      if (!Number.isInteger(count) || count < 0) throw new HttpError(400, 'Hours and nights must be whole numbers, 0 or more.');
      set(path, count);
    }
    if (!settings.hotelName) throw new HttpError(400, 'Please fill in the hotel name.');
    const { _id, createdAt, updatedAt, ...values } = settings;
    const [saved] = await db().update(hotelSettings).set(values).where(eq(hotelSettings._id, _id)).returning();

    await logAuditAction(req, 'UPDATE_SETTINGS', 'HotelSettings', _id, 'Updated hotel settings');
    res.json({ message: 'Hotel settings were saved.', settings: saved });
  } catch (error) {
    sendError(res, error);
  }
};

export const listAuditLogs = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { resource, action } = req.query;
    const logs = await db().query.auditLogs.findMany({
      where: and(
        resource && resource !== 'ALL' ? eq(auditLogs.resource, String(resource)) : undefined,
        action && action !== 'ALL' ? eq(auditLogs.action, String(action)) : undefined
      ),
      with: { user: { columns: { _id: true, name: true, email: true, role: true } } },
      orderBy: desc(auditLogs.createdAt),
      limit: Math.min(500, Math.max(1, Number(req.query.limit) || 100))
    });

    res.json({ logs });
  } catch (error) {
    sendError(res, error);
  }
};

/** Alerts for a staff member's role. The super admin sees everything. */
const visibleTo = (req: AuthenticatedRequest): SQL | undefined => {
  const role = req.user?.role;
  if (!role || role === 'SUPER_ADMIN') return undefined;
  return or(
    arrayContains(notifications.targetRoles, [role === 'HOUSEKEEPER' ? 'HOUSEKEEPING' : role]),
    sql`cardinality(${notifications.targetRoles}) = 0`
  );
};

export const listNotifications = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [alerts, unreadCount] = await Promise.all([
      db().select().from(notifications).where(visibleTo(req)).orderBy(desc(notifications.createdAt)).limit(50),
      db().$count(notifications, and(eq(notifications.isRead, false), visibleTo(req)))
    ]);
    res.json({ unreadCount, notifications: alerts });
  } catch (error) {
    sendError(res, error);
  }
};

export const markNotificationAsRead = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    await db()
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications._id, req.params.id), visibleTo(req)));
    res.json({ message: 'Marked as read' });
  } catch (error) {
    sendError(res, error);
  }
};

export const markAllNotificationsAsRead = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    await db()
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.isRead, false), visibleTo(req)));
    res.json({ message: 'All marked as read' });
  } catch (error) {
    sendError(res, error);
  }
};
