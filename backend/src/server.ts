import dns from 'node:dns';
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { pool } from './db/index.js';
import apiRoutes from './routes/index.js';

const app = express();
const PORT = process.env.PORT || 5000;

// Behind the Vercel/Render proxy: use the visitor's address, which the rate limits rely on
app.set('trust proxy', 1);

// Middleware
app.use(helmet({
  crossOriginResourcePolicy: false
}));
app.use(cors({
  origin: true, // Allow frontend dev server and public visitors
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Mount API routes
app.use('/api', apiRoutes);

// Root route & Health check
app.get('/', (req: Request, res: Response) => {
  res.json({
    status: 'OK',
    service: 'Grand View Hotel PMS & Booking Engine API',
    timestamp: new Date()
  });
});

app.get('/api/health', async (req: Request, res: Response) => {
  // Also says whether the database answers, so a monitor notices when it does not
  const database = await pool.query('select 1').then(
    () => 'OK',
    () => 'UNAVAILABLE'
  );
  res.status(database === 'OK' ? 200 : 503).json({
    status: database,
    service: 'Grand View Hotel PMS & Booking Engine API',
    timestamp: new Date()
  });
});

// 404 Handler
app.use((req: Request, res: Response) => {
  res.status(404).json({ error: `Cannot ${req.method} ${req.originalUrl}` });
});

// Centralized Error Handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('[Server Error]:', err);
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    error: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' ? { stack: err.stack } : {})
  });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`[Server] Hotel PMS Backend running on http://localhost:${PORT}`);
    pool.query('select 1 from hotel_settings limit 1').catch((error) => {
      console.error(
        error.code === '42P01'
          ? '[Database] The tables are missing. Please run "npm run db:migrate" first.'
          : `[Database] No answer from PostgreSQL: ${error.message || error.code}`
      );
    });
  });
}

export default app;
