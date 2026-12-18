import crypto from 'crypto';
import { Router } from 'express';
import { config } from '../config/env.js';

export const whatsappWebhookRouter = Router();

// Meta calls this endpoint once when the webhook is registered.
whatsappWebhookRouter.get('/', (req, res) => {
  const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
  const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
  const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

  if (mode === 'subscribe' && token && config.meta.webhookVerifyToken && token === config.meta.webhookVerifyToken) {
    return res.status(200).type('text/plain').send(challenge);
  }

  return res.sendStatus(403);
});

// Meta sends message/status notifications here. Always acknowledge quickly;
// business processing can be added behind the acknowledgement later.
whatsappWebhookRouter.post('/', (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
  const signature = req.header('x-hub-signature-256');

  if (config.meta.appSecret && signature) {
    const expected = `sha256=${crypto.createHmac('sha256', config.meta.appSecret).update(rawBody).digest('hex')}`;
    const expectedBuffer = Buffer.from(expected);
    const receivedBuffer = Buffer.from(signature);
    if (expectedBuffer.length !== receivedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)) {
      return res.sendStatus(403);
    }
  }

  try {
    const payload = JSON.parse(rawBody.toString('utf8')) as { object?: string; entry?: unknown[] };
    console.log(JSON.stringify({ event: 'meta_whatsapp_webhook', object: payload.object, entries: payload.entry?.length ?? 0 }));
  } catch {
    return res.sendStatus(400);
  }

  return res.sendStatus(200);
});
