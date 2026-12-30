import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { auditLogs, db, User, UserRole, users } from '../db/index.js';
import { jwtSecret } from '../config/secrets.js';

export interface AuthenticatedRequest extends Request {
  user?: User;
}


export const authenticate = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. No token provided.' });
      return;
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, jwtSecret()) as { id: string; email: string; role: UserRole };

    const user = await db().query.users.findFirst({ where: eq(users._id, String(decoded.id)) });
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'User not found or account is deactivated.' });
      return;
    }

    req.user = user;
    next();
  } catch (err) {
    if (err instanceof jwt.JsonWebTokenError) {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }
    // The database did not answer. That must not sign anybody out.
    console.error('[Auth] The account could not be checked:', err);
    res.status(503).json({ error: 'The system is busy. Please try again in a moment.' });
  }
};

export const authorize = (...allowedRoles: UserRole[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized. Please login.' });
      return;
    }

    if (req.user.role === 'SUPER_ADMIN') {
      return next(); // Super admin has full clearance
    }

    // HOUSEKEEPER is the older name of the HOUSEKEEPING role
    const role = req.user.role === 'HOUSEKEEPER' ? 'HOUSEKEEPING' : req.user.role;
    if (!allowedRoles.includes(role)) {
      res.status(403).json({ error: 'Your role does not have access to this. Please ask a manager.' });
      return;
    }

    next();
  };
};

export const logAuditAction = async (
  req: AuthenticatedRequest,
  action: string,
  resource: string,
  resourceId?: string,
  details?: string
): Promise<void> => {
  try {
    await db()
      .insert(auditLogs)
      .values({
        userId: req.user?._id,
        userName: req.user?.name || 'System / Public',
        action,
        resource,
        resourceId,
        details,
        ipAddress: req.ip || req.socket.remoteAddress
      });
  } catch (e) {
    console.error('Audit logging failed:', e);
  }
};
