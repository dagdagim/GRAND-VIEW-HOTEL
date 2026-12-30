import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { asc, desc, eq } from 'drizzle-orm';
import { db, User, UserRole, users } from '../db/index.js';
import { jwtSecret } from '../config/secrets.js';
import { HttpError, sendError } from '../utils/http.js';
import { hashPassword, isPassword } from '../utils/passwords.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';

const ROLES: UserRole[] = ['SUPER_ADMIN', 'HOTEL_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING', 'MAINTENANCE', 'RESTAURANT_STAFF'];

/** Staff details without the password. */
const publicStaff = ({ password, ...staff }: User) => staff;

const findByEmail = (email: string) => db().query.users.findFirst({ where: eq(users.email, email.toLowerCase().trim()) });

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

    const user = await findByEmail(email);
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Invalid credentials or inactive account.' });
      return;
    }

    if (!(await isPassword(password, user.password))) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    await db().update(users).set({ lastLogin: new Date() }).where(eq(users._id, user._id));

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
    const staff = (await db().select().from(users).orderBy(desc(users.createdAt), asc(users.name))).map(publicStaff);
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
    const staff = await db()
      .select({ _id: users._id, name: users.name, role: users.role })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(asc(users.name));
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
    if (await findByEmail(email)) throw new HttpError(400, 'A staff member with this email already exists.');

    const [user] = await db()
      .insert(users)
      .values({ name, email, password: await hashPassword(password), role, phone })
      .returning();
    await logAuditAction(req, 'CREATE_STAFF', 'User', user._id, `Added ${user.name} as ${user.role}`);
    res.status(201).json({ status: 'success', message: `${user.name} was added.`, data: { staff: publicStaff(user) } });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateStaffStatus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { isActive, role } = req.body;
    const target = eq(users._id, req.params.id);
    const current = await db().query.users.findFirst({ where: target });
    if (!current) throw new HttpError(404, 'Staff member not found.');
    assertMayManage(req, current.role);
    if (current._id === req.user?._id) throw new HttpError(400, 'You cannot change your own access.');
    if (role) {
      if (!ROLES.includes(role)) throw new HttpError(400, 'Please choose a role.');
      assertMayManage(req, role);
    }

    const [user] = await db()
      .update(users)
      .set({ isActive: typeof isActive === 'boolean' ? isActive : current.isActive, role: role || current.role })
      .where(target)
      .returning();

    await logAuditAction(req, 'UPDATE_STAFF', 'User', user._id, `${user.name}: ${user.role}, ${user.isActive ? 'active' : 'switched off'}`);
    res.json({ status: 'success', message: `${user.name} was updated.`, data: { staff: publicStaff(user) } });
  } catch (error) {
    sendError(res, error);
  }
};
