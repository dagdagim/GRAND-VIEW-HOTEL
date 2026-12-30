import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { IUser, User, UserRole } from '../models/index.js';
import { jwtSecret } from '../config/secrets.js';
import { HttpError, sendError } from '../utils/http.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';

const ROLES: UserRole[] = ['SUPER_ADMIN', 'HOTEL_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING', 'MAINTENANCE', 'RESTAURANT_STAFF'];

/** Staff details without the password. */
const publicStaff = (user: IUser) => {
  const { password, ...staff } = user.toObject();
  return staff;
};

/** Only a super admin may create a super admin or change one's account. */
const assertMayManage = (req: AuthenticatedRequest, role: string): void => {
  if (role === 'SUPER_ADMIN' && req.user?.role !== 'SUPER_ADMIN') {
    throw new HttpError(403, 'Only a super admin can manage super admin accounts.');
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Invalid credentials or inactive account.' });
      return;
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    user.lastLogin = new Date();
    await user.save();

    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role, name: user.name },
      jwtSecret(),
      { expiresIn: '7d' }
    );

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        avatar: user.avatar
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const getMe = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    res.json({
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
        phone: req.user.phone,
        avatar: req.user.avatar
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const listStaff = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const staff = await User.find().select('-password').sort({ createdAt: -1 });
    res.json({
      status: 'success',
      data: { staff },
      staff
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Active staff for "assign to" lists: names and roles only, so every department can use it. */
export const listStaffDirectory = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const staff = await User.find({ isActive: true }).select('name role').sort({ name: 1 });
    res.json({ staff });
  } catch (error) {
    sendError(res, error);
  }
};

export const createStaff = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { password, role } = req.body;
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').toLowerCase().trim();
    const phone = String(req.body.phone || '').trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Please fill in a name and a valid email address.');
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'The password must have at least 8 characters.');
    if (!ROLES.includes(role)) throw new HttpError(400, 'Please choose a role.');
    assertMayManage(req, role);
    if (await User.exists({ email })) throw new HttpError(400, 'A staff member with this email already exists.');

    const user = await User.create({ name, email, password, role, phone });
    await logAuditAction(req, 'CREATE_STAFF', 'User', String(user._id), `Added ${user.name} as ${user.role}`);
    res.status(201).json({ status: 'success', message: `${user.name} was added.`, data: { staff: publicStaff(user) } });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateStaffStatus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { isActive, role } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) throw new HttpError(404, 'Staff member not found.');
    assertMayManage(req, user.role);
    if (String(user._id) === String(req.user?._id)) throw new HttpError(400, 'You cannot change your own access.');

    if (typeof isActive === 'boolean') user.isActive = isActive;
    if (role) {
      if (!ROLES.includes(role)) throw new HttpError(400, 'Please choose a role.');
      assertMayManage(req, role);
      user.role = role;
    }
    await user.save();

    await logAuditAction(req, 'UPDATE_STAFF', 'User', String(user._id), `${user.name}: ${user.role}, ${user.isActive ? 'active' : 'switched off'}`);
    res.json({ status: 'success', message: `${user.name} was updated.`, data: { staff: publicStaff(user) } });
  } catch (error) {
    sendError(res, error);
  }
};
