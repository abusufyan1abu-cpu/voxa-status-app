import crypto from 'crypto';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

if (process.env.NODE_ENV === 'production') {
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'OTP_HMAC_SECRET']) {
    if ((process.env[key] || '').length < 32) throw new Error(`Set ${key} to a stable secret of at least 32 characters.`);
  }
}

const runtimeJwtAccessSecret =
  process.env.JWT_ACCESS_SECRET || crypto.randomBytes(32).toString('hex');
const runtimeJwtRefreshSecret =
  process.env.JWT_REFRESH_SECRET || crypto.randomBytes(32).toString('hex');
const runtimeOtpHmacSecret =
  process.env.OTP_HMAC_SECRET || crypto.randomBytes(32).toString('hex');

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  apiBaseUrl: process.env.API_BASE_URL || 'http://localhost:4000',
  websocketUrl: process.env.WEBSOCKET_URL || 'ws://localhost:4000',
  mediaServerUrl: process.env.MEDIA_SERVER_URL || 'http://localhost:4000/media',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  databaseUrl: process.env.DATABASE_URL || '',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  stunServerUrl: process.env.STUN_SERVER_URL || '',
  turnServerUrl: process.env.TURN_SERVER_URL || '',
  turnSharedSecret: process.env.TURN_SHARED_SECRET || '',
  jwtAccessSecret: runtimeJwtAccessSecret,
  jwtRefreshSecret: runtimeJwtRefreshSecret,
  otpHmacSecret: runtimeOtpHmacSecret,
  meta: {
    wabaId: process.env.META_WABA_ID || '',
    phoneNumberId: process.env.META_PHONE_NUMBER_ID || '',
    accessToken: process.env.META_ACCESS_TOKEN || '',
    authTemplateName: process.env.META_AUTH_TEMPLATE_NAME || '',
    appSecret: process.env.META_APP_SECRET || '',
    webhookVerifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN || '',
  },
  brevoApiKey: process.env.BREVO_API_KEY || '',
  mailjetApiKey: process.env.MAILJET_API_KEY || '',
  mailjetSecretKey: process.env.MAILJET_SECRET_KEY || '',
  emailFrom: process.env.EMAIL_FROM || process.env.SMTP_FROM || '',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'no-reply@voxa.local',
  },
  firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '',
  mediaStorageDir: path.resolve(process.cwd(), process.env.MEDIA_STORAGE_DIR || '../media-storage/uploads'),
  backupDir: path.resolve(process.cwd(), process.env.BACKUP_DIR || '../database/backups'),
  adminUsername: process.env.ADMIN_USERNAME || 'owner',
  adminPasscode: process.env.ADMIN_PASSCODE || '',
};

export function isMetaWhatsAppConfigured(): boolean {
  return Boolean(
    config.meta.phoneNumberId &&
      config.meta.accessToken &&
      config.meta.authTemplateName
  );
}

export function isSmtpConfigured(): boolean {
  return Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);
}

export function isEmailConfigured(): boolean {
  if (config.mailjetApiKey || config.mailjetSecretKey) {
    return Boolean(config.mailjetApiKey && config.mailjetSecretKey && config.emailFrom);
  }
  return config.brevoApiKey ? Boolean(config.emailFrom) : isSmtpConfigured();
}
