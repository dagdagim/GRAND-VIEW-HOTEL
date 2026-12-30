import { Response } from 'express';
import { HotelSettings, AuditLog, Notification } from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { HttpError, sendError } from '../utils/http.js';

export const getHotelSettings = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    let settings = await HotelSettings.findOne();
    if (!settings) {
      settings = await HotelSettings.create({});
    }
    res.json({ settings });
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
    const settings = (await HotelSettings.findOne()) || new HotelSettings();
    const sent = (path: string) => path.split('.').reduce((value: any, key) => value?.[key], req.body);

    // Set field by field, so a form that sends part of a section does not wipe the rest of it
    for (const path of TEXT_FIELDS) {
      const value = sent(path);
      if (typeof value === 'string') settings.set(path, value.trim());
    }
    for (const path of RATE_FIELDS) {
      const value = sent(path);
      if (value === undefined) continue;
      const rate = Number(value);
      if (!(rate >= 0 && rate <= 1)) throw new HttpError(400, 'Tax and service charge must be between 0% and 100%.');
      settings.set(path, rate);
    }
    for (const path of COUNT_FIELDS) {
      const value = sent(path);
      if (value === undefined) continue;
      const count = Number(value);
      if (!Number.isInteger(count) || count < 0) throw new HttpError(400, 'Hours and nights must be whole numbers, 0 or more.');
      settings.set(path, count);
    }
    if (!settings.hotelName) throw new HttpError(400, 'Please fill in the hotel name.');
    await settings.save();

    await logAuditAction(req, 'UPDATE_SETTINGS', 'HotelSettings', String(settings._id), 'Updated hotel settings');
    res.json({ message: 'Hotel settings were saved.', settings });
  } catch (error) {
    sendError(res, error);
  }
};

export const listAuditLogs = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { resource, action, limit = 100 } = req.query;
    const filter: any = {};
    if (resource && resource !== 'ALL') filter.resource = resource;
    if (action && action !== 'ALL') filter.action = action;

    const logs = await AuditLog.find(filter)
      .populate('user', 'name email role')
      .sort({ createdAt: -1 })
      .limit(Number(limit));

    res.json({ logs });
  } catch (error) {
    sendError(res, error);
  }
};

/** Alerts for a staff member's role. The super admin sees everything. */
const visibleTo = (req: AuthenticatedRequest) => {
  const role = req.user?.role;
  if (role === 'SUPER_ADMIN') return {};
  return { $or: [{ targetRoles: role === 'HOUSEKEEPER' ? 'HOUSEKEEPING' : role }, { targetRoles: { $size: 0 } }] };
};

export const listNotifications = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [notifications, unreadCount] = await Promise.all([
      Notification.find(visibleTo(req)).sort({ createdAt: -1 }).limit(50),
      Notification.countDocuments({ isRead: false, ...visibleTo(req) })
    ]);
    res.json({ unreadCount, notifications });
  } catch (error) {
    sendError(res, error);
  }
};

export const markNotificationAsRead = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    await Notification.updateOne({ _id: req.params.id, ...visibleTo(req) }, { isRead: true });
    res.json({ message: 'Marked as read' });
  } catch (error) {
    sendError(res, error);
  }
};

export const markAllNotificationsAsRead = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    await Notification.updateMany({ isRead: false, ...visibleTo(req) }, { isRead: true });
    res.json({ message: 'All marked as read' });
  } catch (error) {
    sendError(res, error);
  }
};
