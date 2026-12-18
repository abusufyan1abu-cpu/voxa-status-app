import http from 'http';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { config } from './config/env.js';
import { checkDatabaseHealth } from './db/pool.js';
import { adminRouter } from './routes/adminRoutes.js';
import { authRouter } from './routes/authRoutes.js';
import { messagingRouter } from './routes/messagingRoutes.js';
import { settingsRouter } from './routes/settingsRoutes.js';
import { statusRouter } from './routes/statusRoutes.js';
import { whatsappWebhookRouter } from './routes/whatsappWebhookRoutes.js';
import { startBroadcastWorker } from './services/broadcastQueue.js';
import { initFirebasePushOnly } from './services/pushService.js';
import { createSocketServer } from './socket/socketServer.js';

const app = express();
app.set('trust proxy', 1);

app.use(helmet());
app.use(
  cors({
    origin: config.allowedOrigins,
    credentials: true,
  })
);
// Preserve the raw request body for Meta signature verification.
app.use('/api/v1/webhooks/whatsapp', express.raw({ type: 'application/json', limit: '2mb' }), whatsappWebhookRouter);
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
  });
});

// Public Google Play Account Deletion Info Endpoint
app.get('/account-deletion', (_req, res) => {
  res.type('text/plain').send(
    'VOXA Account Deletion: Open the VOXA Android app -> Settings -> Account -> Delete Account to immediately delete your account, profile, sessions, and contact records.'
  );
});

app.use('/api/v1/auth/whatsapp-otp', otpLimiter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1', settingsRouter);
app.use('/api/v1', statusRouter);
app.use('/api/v1', messagingRouter);
app.use('/api/admin', adminRouter);

const httpServer = http.createServer(app);
const io = createSocketServer(httpServer);

initFirebasePushOnly();
startBroadcastWorker(io);

httpServer.listen(config.port, () => {
  console.log(`VOXA backend listening on port ${config.port}`);
});
