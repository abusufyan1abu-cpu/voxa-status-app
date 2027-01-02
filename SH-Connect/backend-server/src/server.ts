import {hasSessionRevocationSchema,hasStatusEncryptionSchema} from './services/securityReadiness.js';
import {STATUS_PHOTO_MAX_BYTES,STATUS_VIDEO_MAX_BYTES,STATUS_VIDEO_MAX_DURATION_MS} from './services/statusMediaPolicy.js';
import {createSupportRouter} from './routes/supportRoutes.js';
import 'express-async-errors';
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
import {statusV2Router} from './routes/statusV2Routes.js';
import { initFirebasePushOnly,isPushConfigured } from './services/pushService.js';
import {startSharedRevocation} from './socket/sharedRevocation.js';
import {configureAppCheckMonitoring} from './middleware/appCheckMonitor.js';
import { createSocketServer } from './socket/socketServer.js';
import {startRetention} from './services/retentionService.js';
import {ingressGuard} from './middleware/trafficGuard.js';
import { callIceConfiguration, turnProvider } from './services/turnService.js';
import { checkRegisteredPush } from './services/pushDiagnostics.js';
import {requestDeadline} from './middleware/requestDeadline.js';
import {MEDIA_TRANSFER_TIMEOUT_MS,MEDIA_VIDEO_MAX_BYTES,ENCRYPTED_MEDIA_MAX_BYTES} from './services/mediaUploadPolicy.js';

const app = express();
let mediaStoreReady=false;
let sessionSchemaReady=false;
let statusEncryptionSchemaReady=false;
app.set('trust proxy', process.env.RENDER==='true'?1:false);

app.use(helmet());
app.disable('x-powered-by');
app.disable('etag');
app.use(requestDeadline);
app.use(ingressGuard());
app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
app.use(
  cors({
    origin: config.allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));

const appCheckMonitoring=configureAppCheckMonitoring();
if(appCheckMonitoring)app.use('/api/v1',appCheckMonitoring.middleware);

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', message: 'Too many OTP requests. Try again later.' },
});

let healthCheck:Promise<boolean>|null=null;
let lastHealth={at:0,ok:false};
app.get('/health', async (_req, res) => {
  if(Date.now()-lastHealth.at>5000&&!healthCheck)healthCheck=checkDatabaseHealth().then(async ok=>{mediaStoreReady=false;if(ok){try{const permission=await pool.query<{allowed:boolean}>("SELECT has_database_privilege(current_user,current_database(),'TEMP') AS allowed");mediaStoreReady=permission.rows[0]?.allowed===true;}catch{}}sessionSchemaReady=ok&&await hasSessionRevocationSchema(pool);statusEncryptionSchemaReady=ok&&await hasStatusEncryptionSchema(pool);lastHealth={at:Date.now(),ok};return ok;}).finally(()=>{healthCheck=null;});
  const dbOk=healthCheck?await healthCheck:lastHealth.ok;
  const statusEncryptionConfigured=process.env.ZEQU_STATUS_E2EE_ENABLED==='true'||process.env.ZEQU_STATUS_E2EE_SCHEMA==='true';
  const healthy=dbOk&&mediaStoreReady&&sessionSchemaReady&&(!statusEncryptionConfigured||statusEncryptionSchemaReady);
  res.status(healthy ? 200 : 503).json({
    service: 'voxa-backend',
    status: healthy ? 'ok' : 'degraded',
    authentication: 'email-only',
    clientFeatures: {statusViewerList:1,accountMetadata:1,supportMessages:isEmailConfigured()?1:0},
    mediaPolicy:{streamingReady:mediaStoreReady,videoMaxBytes:MEDIA_VIDEO_MAX_BYTES,encryptedMaxBytes:ENCRYPTED_MEDIA_MAX_BYTES},
    sessionRevocationSchemaReady:sessionSchemaReady,
    statusMediaPolicy:{photoMaxBytes:STATUS_PHOTO_MAX_BYTES,videoMaxBytes:STATUS_VIDEO_MAX_BYTES,videoMaxDurationMs:STATUS_VIDEO_MAX_DURATION_MS},
    statusEncryption:{version:2,schemaReady:statusEncryptionSchemaReady,publishingEnabled:statusEncryptionSchemaReady&&process.env.ZEQU_STATUS_E2EE_ENABLED==='true',legacyPublishingAllowed:process.env.ZEQU_STATUS_E2EE_REQUIRED!=='true'},
    revision:process.env.RENDER_GIT_COMMIT?.slice(0,12)??null,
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
app.use('/api/admin/login',rateLimit({windowMs:15*60*1000,max:10,standardHeaders:true,legacyHeaders:false,message:{message:'Too many administrator sign-in attempts. Please wait.'}}));
app.use('/api/v1', settingsRouter);
app.use('/api/v1', createSupportRouter());
app.use('/api/v1', statusRouter);
app.use('/api/v1', statusV2Router);
app.use('/api/v1', messagingRouter);
app.use('/api/admin', adminRouter);
app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  if(res.headersSent)return;
  const status=(error as {status?:number}).status;
  res.status(status===413?413:status===400?400:503).json({message:status===413?'Request is too large.':status===400?'Invalid request.':'Service temporarily unavailable. Please retry.'});
});

const httpServer = http.createServer(app);
httpServer.headersTimeout=15000;
httpServer.requestTimeout=MEDIA_TRANSFER_TIMEOUT_MS;
httpServer.keepAliveTimeout=5000;
httpServer.maxHeadersCount=100;
let sharedRevocation:ReturnType<typeof startSharedRevocation>|undefined;
const sharedRevocationEnabled=process.env.SOCKET_SHARED_REVOCATION==='true';
const io=createSocketServer(httpServer,()=>!sharedRevocationEnabled||sharedRevocation?.isReady()===true);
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
if(sharedRevocationEnabled)sharedRevocation=startSharedRevocation(io);
const stopRetention=startRetention();
try{const permission=await pool.query<{allowed:boolean}>("SELECT has_database_privilege(current_user,current_database(),'TEMP') AS allowed");mediaStoreReady=permission.rows[0]?.allowed===true;}catch{}
if(!mediaStoreReady)console.warn('Large media storage readiness check needs owner review.');

httpServer.listen(config.port, () => {
  console.log(`VOXA backend listening on port ${config.port}`);
  void checkRegisteredPush()
    .then(summary => console.info('Push registration diagnostic', summary))
    .catch(() => console.warn('Push registration diagnostic unavailable.'));
  // Non-blocking startup verification. Never log credentials, provider URLs or errors.
  if (turnProvider()) {
    void callIceConfiguration('server-startup', true)
      .then(() => console.info('TURN credential provider check passed.'))
      .catch(() => console.warn('TURN credential provider check failed.'));
  }
});

let shuttingDown=false;
async function shutdown(){
 if(shuttingDown)return;shuttingDown=true;
 const deadline=setTimeout(()=>process.exit(1),12000);deadline.unref();
 stopRetention();appCheckMonitoring?.close();
 try{await io.close();await sharedRevocation?.close();await pool.end();}
 finally{clearTimeout(deadline);}
}
process.once('SIGTERM',()=>void shutdown().catch(()=>{process.exitCode=1;}));
process.once('SIGINT',()=>void shutdown().catch(()=>{process.exitCode=1;}));
