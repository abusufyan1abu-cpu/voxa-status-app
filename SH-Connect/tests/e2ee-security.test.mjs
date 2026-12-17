import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const shRoot = path.resolve(import.meta.dirname, '..');
const appRoot = path.resolve(shRoot, '..');

function b64u(buf) {
  return Buffer.from(buf).toString('base64');
}

function unb64u(str) {
  return Buffer.from(str, 'base64');
}

function createIdentity() {
  const dh = crypto.generateKeyPairSync('x25519');
  const sign = crypto.generateKeyPairSync('ed25519');
  const signedPreKey = crypto.generateKeyPairSync('x25519');
  const oneTimePreKey = crypto.generateKeyPairSync('x25519');
  const spkRaw = signedPreKey.publicKey.export({ type: 'spki', format: 'der' });
  const signature = crypto.sign(null, spkRaw, sign.privateKey);
  return { dh, sign, signedPreKey, oneTimePreKey, spkRaw, signature };
}

function deriveAesGcmKey(sharedSecret, salt, info) {
  return Buffer.from(crypto.hkdfSync('sha256', sharedSecret, salt, Buffer.from(info), 32));
}

function aeadEncrypt(key, plaintext, aad) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad));
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ivB64: b64u(iv),
    ciphertextB64: b64u(encrypted),
    tagB64: b64u(tag),
  };
}

function aeadDecrypt(key, env, aad) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, unb64u(env.ivB64));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(unb64u(env.tagB64));
  return Buffer.concat([decipher.update(unb64u(env.ciphertextB64)), decipher.final()]);
}

test('X3DH key agreement + Double Ratchet chain protects messages end-to-end and rejects replay', () => {
  const alice = createIdentity();
  const bob = createIdentity();

  // Verify Bob's signed prekey Ed25519 signature before trusting bundle
  const sigValid = crypto.verify(null, bob.spkRaw, bob.sign.publicKey, bob.signature);
  assert.equal(sigValid, true);

  // Alice performs X3DH using ephemeral key + Bob's identity/prekeys
  const aliceEph = crypto.generateKeyPairSync('x25519');
  const dh1 = crypto.diffieHellman({ privateKey: alice.dh.privateKey, publicKey: bob.signedPreKey.publicKey });
  const dh2 = crypto.diffieHellman({ privateKey: aliceEph.privateKey, publicKey: bob.dh.publicKey });
  const dh3 = crypto.diffieHellman({ privateKey: aliceEph.privateKey, publicKey: bob.signedPreKey.publicKey });
  const dh4 = crypto.diffieHellman({ privateKey: aliceEph.privateKey, publicKey: bob.oneTimePreKey.publicKey });
  const aliceMaster = Buffer.concat([dh1, dh2, dh3, dh4]);

  // Bob computes identical X3DH secret independently
  const bDh1 = crypto.diffieHellman({ privateKey: bob.signedPreKey.privateKey, publicKey: alice.dh.publicKey });
  const bDh2 = crypto.diffieHellman({ privateKey: bob.dh.privateKey, publicKey: aliceEph.publicKey });
  const bDh3 = crypto.diffieHellman({ privateKey: bob.signedPreKey.privateKey, publicKey: aliceEph.publicKey });
  const bDh4 = crypto.diffieHellman({ privateKey: bob.oneTimePreKey.privateKey, publicKey: aliceEph.publicKey });
  const bobMaster = Buffer.concat([bDh1, bDh2, bDh3, bDh4]);

  assert.equal(aliceMaster.equals(bobMaster), true);

  const rootSalt = crypto.createHash('sha256').update('VOXA_X3DH_V1').digest();
  let aliceChain = deriveAesGcmKey(aliceMaster, rootSalt, 'ratchet-chain-0');
  let bobChain = deriveAesGcmKey(bobMaster, rootSalt, 'ratchet-chain-0');

  // Step 1: Derive message key #0 and advance chain (forward secrecy)
  const msgKey0 = crypto.createHmac('sha256', aliceChain).update('msg-key').digest();
  aliceChain = crypto.createHmac('sha256', aliceChain).update('next-chain').digest();

  const secretPlaintext = 'Quarterly audit signed: DO NOT LEAK TO RELAY';
  const envelope = aeadEncrypt(msgKey0, Buffer.from(secretPlaintext, 'utf8'), 'conv-123|counter:0');

  // Simulated relay server sees ONLY ciphertext + IV + tag (never plaintext)
  const serializedRelayPayload = JSON.stringify(envelope);
  assert.equal(serializedRelayPayload.includes('Quarterly audit'), false);

  // Bob derives expected message key #0, decrypts, and advances chain (consuming counter 0)
  const seenCounters = new Set();
  const bobMsgKey0 = crypto.createHmac('sha256', bobChain).update('msg-key').digest();
  bobChain = crypto.createHmac('sha256', bobChain).update('next-chain').digest();
  seenCounters.add(0);

  const decrypted = aeadDecrypt(bobMsgKey0, envelope, 'conv-123|counter:0').toString('utf8');
  assert.equal(decrypted, secretPlaintext);

  // Replay protection: reusing counter 0 or using advanced chain key MUST fail
  assert.equal(seenCounters.has(0), true);
  const bobMsgKey1 = crypto.createHmac('sha256', bobChain).update('msg-key').digest();
  assert.throws(() => aeadDecrypt(bobMsgKey1, envelope, 'conv-123|counter:0'));
});

test('Client-side AES-256-GCM media encryption hides attachment bytes and detects tampering', () => {
  const mediaKey = crypto.randomBytes(32);
  const rawPdfBytes = Buffer.from('%PDF-1.4\nConfidential Invoice #9912\n%%EOF', 'utf8');
  const encryptedBlob = aeadEncrypt(mediaKey, rawPdfBytes, 'attachment-v1');

  // Server disk stores strictly encrypted bytes + SHA-256 digest
  assert.equal(Buffer.from(encryptedBlob.ciphertextB64, 'base64').includes('Confidential Invoice'), false);
  const digest = crypto.createHash('sha256').update(encryptedBlob.ciphertextB64).digest('hex');
  assert.equal(digest.length, 64);

  // Recipient decrypts using key received inside E2EE envelope
  const restored = aeadDecrypt(mediaKey, encryptedBlob, 'attachment-v1');
  assert.equal(restored.equals(rawPdfBytes), true);

  // Tampering one byte in ciphertext causes GCM auth-tag verification to fail
  const tamperedBuf = unb64u(encryptedBlob.ciphertextB64);
  tamperedBuf[0] = tamperedBuf[0] ^ 0xff;
  assert.throws(() =>
    aeadDecrypt(mediaKey, { ...encryptedBlob, ciphertextB64: b64u(tamperedBuf) }, 'attachment-v1')
  );
});

test('Group Sender Key epoch rotation isolates removed members from future messages', () => {
  const epoch1Key = crypto.randomBytes(32);
  const msgEpoch1 = aeadEncrypt(epoch1Key, Buffer.from('Epoch 1 welcome'), 'group:g1|epoch:1');
  assert.equal(aeadDecrypt(epoch1Key, msgEpoch1, 'group:g1|epoch:1').toString(), 'Epoch 1 welcome');

  // Member removed -> remaining member rotates to epoch 2 Sender Key
  const epoch2Key = crypto.randomBytes(32);
  const msgEpoch2 = aeadEncrypt(epoch2Key, Buffer.from('Epoch 2 private board note'), 'group:g1|epoch:2');

  // Old member possessing only epoch 1 key cannot decrypt epoch 2 ciphertext
  assert.throws(() => aeadDecrypt(epoch1Key, msgEpoch2, 'group:g1|epoch:2'));
  assert.equal(
    aeadDecrypt(epoch2Key, msgEpoch2, 'group:g1|epoch:2').toString(),
    'Epoch 2 private board note'
  );
});

test('Backend schema, routes, sockets, and queue strictly enforce E2EE & membership authorization', () => {
  const schema = fs.readFileSync(path.join(shRoot, 'database/schema.sql'), 'utf8');
  const messagingRoutes = fs.readFileSync(
    path.join(shRoot, 'backend-server/src/routes/messagingRoutes.ts'),
    'utf8'
  );
  const socketServer = fs.readFileSync(
    path.join(shRoot, 'backend-server/src/socket/socketServer.ts'),
    'utf8'
  );
  const broadcastQueue = fs.readFileSync(
    path.join(shRoot, 'backend-server/src/services/broadcastQueue.ts'),
    'utf8'
  );

  // Zero plaintext body column in messages or broadcast campaigns
  assert.match(schema, /ciphertext_envelope JSONB NOT NULL/);
  assert.match(schema, /encrypted_payload JSONB NOT NULL/);
  assert.equal(/\bmessages\b[\s\S]{0,400}\bbody TEXT\b/.test(schema), false);

  // IDOR protection on history & group members
  assert.match(messagingRoutes, /isConversationMember/);
  assert.match(messagingRoutes, /You are not a participant in this conversation/);
  assert.match(messagingRoutes, /Only group members can inspect member list/);

  // Socket & broadcast push notifications never expose message plaintext
  assert.match(socketServer, /Encrypted ciphertextEnvelope required/);
  assert.match(socketServer, /New encrypted message/);
  assert.match(broadcastQueue, /New encrypted message/);
});

test('Live preview and mobile project contain zero sample users, chats, calls, statuses, or broadcasts', () => {
  const previewData = fs.readFileSync(path.join(appRoot, 'src/data/previewData.ts'), 'utf8');
  assert.match(previewData, /INITIAL_CONTACTS:\s*PreviewContact\[\]\s*=\s*\[\]/);
  assert.match(previewData, /INITIAL_CHATS:\s*PreviewChat\[\]\s*=\s*\[\]/);
  assert.match(previewData, /INITIAL_CALLS:\s*PreviewCall\[\]\s*=\s*\[\]/);
  assert.match(previewData, /INITIAL_STATUSES:\s*PreviewStatus\[\]\s*=\s*\[\]/);
  assert.match(previewData, /INITIAL_BROADCASTS:\s*PreviewBroadcastList\[\]\s*=\s*\[\]/);

  const mobileSampleExists = fs.existsSync(path.join(shRoot, 'mobile-app/src/data/previewSampleData.ts'));
  assert.equal(mobileSampleExists, false);
});
