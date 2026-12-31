import type { RequestHandler } from 'express';
import { getAppCheck } from 'firebase-admin/app-check';
import { WorkSlots } from './trafficGuard.js';

type Outcome = 'missing' | 'verified' | 'rejected' | 'busy';

export function createAppCheckMonitor(
  allowedAppIds: ReadonlySet<string>,
  verifyToken = (token: string) => getAppCheck().verifyToken(token),
  onOutcome: (outcome: Outcome) => void,
): RequestHandler {
  const work = new WorkSlots(2, 1);
  return (req, _res, next) => {
    const token = req.get('X-Firebase-AppCheck');
    if (!token) onOutcome('missing');
    else if (token.length > 4096) onOutcome('rejected');
    else {
      const release = work.enter(req.ip ?? 'unknown');
      if (!release) onOutcome('busy');
      else void Promise.resolve().then(() => verifyToken(token)).then(
        result => onOutcome(allowedAppIds.has(result.appId) ? 'verified' : 'rejected'),
        () => onOutcome('rejected'),
      ).finally(release);
    }
    next();
  };
}

export function configureAppCheckMonitoring(): { middleware: RequestHandler; close: () => void } | undefined {
  if (process.env.APP_CHECK_MONITOR !== 'true') return;
  const allowedAppIds = new Set((process.env.APP_CHECK_ANDROID_APP_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean));
  if (!allowedAppIds.size) {
    console.warn('App Check monitoring skipped: no Android app ID configured.');
    return;
  }
  const counts: Record<Outcome, number> = { missing: 0, verified: 0, rejected: 0, busy: 0 };
  const timer = setInterval(() => {
    if (Object.values(counts).some(Boolean)) console.info('App Check monitoring', { ...counts });
    for (const key of Object.keys(counts) as Outcome[]) counts[key] = 0;
  }, 60000);
  timer.unref();
  return {
    middleware: createAppCheckMonitor(allowedAppIds, undefined, outcome => counts[outcome]++),
    close: () => clearInterval(timer),
  };
}
