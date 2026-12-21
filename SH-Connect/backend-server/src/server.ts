import http from 'http';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { config, isEmailConfigured } from './config/env.js';
import { checkDatabaseHealth, pool } from './db/pool.js';
import { applySchema } from './db/applySchema.js';
import { adminRouter } from './routes/adminRoutes.js';
import { authRouter } from './routes/authRoutes.js';
import { messagingRouter } from './routes/messagingRoutes.js';
import { settingsRouter } from './routes/settingsRoutes.js';
import { statusRouter } from './routes/statusRoutes.js';
import { initFirebasePushOnly,isPushConfigured } from './services/pushService.js';
import { createSocketServer } from './socket/socketServer.js';
import {startRetention} from './services/retentionService.js';

const app = express();
app.set('trust proxy', 1);

app.use(helmet());
app.use(
  cors({
    origin: config.allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', message: 'Too many OTP requests. Try again later.' },
});

app.get('/health', async (_req, res) => {
  const dbOk = await checkDatabaseHealth();
  res.status(dbOk ? 200 : 503).json({
    service: 'voxa-backend',
    status: dbOk ? 'ok' : 'degraded',
    authentication: 'email-only',
    emailConfigured: isEmailConfigured(),
    pushConfigured: isPushConfigured(),
  });
});

// Public Google Play Account Deletion Info Endpoint
app.get('/account-deletion', (_req, res) => {
  res.type('text/plain').send(
    'VOXA Account Deletion: Open the VOXA Android app -> Settings -> Account -> Delete Account to immediately delete your account, profile, sessions, and contact records.'
  );
});

app.use('/api/v1/auth/email-otp/request', otpLimiter);
app.use('/api/v1/auth/email-otp/verify', rateLimit({
  windowMs: 15 * 60 * 1000, max: 60, legacyHeaders: false, standardHeaders: true,
  message: { message: 'Too many attempts. Please wait and try again.' },
}));
app.use('/api/v1/auth', authRouter);
app.use('/api/v1', settingsRouter);
app.use('/api/v1', statusRouter);
app.use('/api/v1', messagingRouter);
app.use('/api/admin', adminRouter);

const httpServer = http.createServer(app);
const io = createSocketServer(httpServer);
app.set('io', io);

if (process.env.VOXA_DATABASE_SCHEMA_FILE) {
  try {
    await applySchema(pool, process.env.VOXA_DATABASE_SCHEMA_FILE);
    console.info('VOXA database schema is ready');
  } catch (error) {
    const code = (error as { code?: string }).code;
    console.error('VOXA database schema setup failed', { code: /^[A-Z0-9_]{3,24}$/.test(code ?? '') ? code : 'UNKNOWN' });
    process.exit(1);
  }
}

initFirebasePushOnly();
startRetention();

httpServer.listen(config.port, () => {
  console.log(`VOXA backend listening on port ${config.port}`);
});
