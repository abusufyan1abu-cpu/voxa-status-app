import './nativeRandom';
import { ed25519, x25519 } from '@noble/curves/ed25519';
import { gcm } from '@noble/ciphers/aes';
import { randomBytes } from '@noble/ciphers/webcrypto';
import { hkdf } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';

const INFO_X3DH = new TextEncoder().encode('VOXA_X3DH_V1');
const INFO_RATCHET = new TextEncoder().encode('VOXA_DOUBLE_RATCHET_V1');
const MAX_SKIP = 100;

export function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface DeviceIdentityState {
  identityDhPrivB64: string;
  identityDhPubB64: string;
  identitySignPrivB64: string;
  identitySignPubB64: string;
  signedPreKeyId: number;
  signedPreKeyPrivB64: string;
  signedPreKeyPubB64: string;
  signedPreKeySigB64: string;
  oneTimePreKeys: Array<{ id: number; privB64: string; pubB64: string }>;
}

export interface PublicPreKeyBundle {
  userId: string;
  deviceId: string;
  identityDhPubB64: string;
  identitySignPubB64: string;
  signedPreKeyId: number;
  signedPreKeyPubB64: string;
  signedPreKeySigB64: string;
  oneTimePreKey?: { id: number; pubB64: string } | null;
}

export interface RatchetSessionState {
  peerUserId: string;
  peerDeviceId: string;
  peerIdentityDhPubB64: string;
  rootKeyB64: string;
  sendChainKeyB64: string | null;
  recvChainKeyB64: string | null;
  dhSendPrivB64: string;
  dhSendPubB64: string;
  dhRecvPubB64: string | null;
  sendCount: number;
  recvCount: number;
  prevSendCount: number;
  consumedCounters: string[];
  skippedMessageKeys: Record<string, string>;
  verified: boolean;
}

export interface EncryptedMessageEnvelope {
  version: 1;
  senderIdentityDhPubB64: string;
  ephemeralPubB64?: string;
  usedOneTimePreKeyId?: number | null;
  dhRatchetPubB64: string;
  n: number;
  pn: number;
  ivB64: string;
  ciphertextB64: string;
}

export function generateDeviceIdentityKeys(oneTimeCount = 25): DeviceIdentityState {
  const idDhPriv = x25519.utils.randomPrivateKey();
  const idDhPub = x25519.getPublicKey(idDhPriv);

  const idSignPriv = ed25519.utils.randomPrivateKey();
  const idSignPub = ed25519.getPublicKey(idSignPriv);

  const spkPriv = x25519.utils.randomPrivateKey();
  const spkPub = x25519.getPublicKey(spkPriv);
  const spkSig = ed25519.sign(spkPub, idSignPriv);

  const oneTimePreKeys = Array.from({ length: oneTimeCount }, (_, idx) => {
    const priv = x25519.utils.randomPrivateKey();
    const pub = x25519.getPublicKey(priv);
    return {
      id: idx + 1,
      privB64: toBase64(priv),
      pubB64: toBase64(pub),
    };
  });

  return {
    identityDhPrivB64: toBase64(idDhPriv),
    identityDhPubB64: toBase64(idDhPub),
    identitySignPrivB64: toBase64(idSignPriv),
    identitySignPubB64: toBase64(idSignPub),
    signedPreKeyId: 1,
    signedPreKeyPrivB64: toBase64(spkPriv),
    signedPreKeyPubB64: toBase64(spkPub),
    signedPreKeySigB64: toBase64(spkSig),
    oneTimePreKeys,
  };
}

function kdfRoot(rootKey: Uint8Array, dhOut: Uint8Array): { nextRoot: Uint8Array; chainKey: Uint8Array } {
  const derived = hkdf(sha256, dhOut, rootKey, INFO_RATCHET, 64);
  return {
    nextRoot: derived.slice(0, 32),
    chainKey: derived.slice(32, 64),
  };
}

function kdfChain(chainKey: Uint8Array): { nextChainKey: Uint8Array; messageKey: Uint8Array } {
  const messageKey = hmac(sha256, chainKey, new Uint8Array([0x01]));
  const nextChainKey = hmac(sha256, chainKey, new Uint8Array([0x02]));
  return { nextChainKey, messageKey };
}

export function establishInitiatorSession(
  myIdentity: DeviceIdentityState,
  peerBundle: PublicPreKeyBundle
): {
  session: RatchetSessionState;
  ephemeralPubB64: string;
  usedOneTimePreKeyId: number | null;
} {
  const sigValid = ed25519.verify(
    fromBase64(peerBundle.signedPreKeySigB64),
    fromBase64(peerBundle.signedPreKeyPubB64),
    fromBase64(peerBundle.identitySignPubB64)
  );
  if (!sigValid) {
    throw new Error('Recipient signed prekey signature verification failed.');
  }

  const ephPriv = x25519.utils.randomPrivateKey();
  const ephPub = x25519.getPublicKey(ephPriv);
  const myIdPriv = fromBase64(myIdentity.identityDhPrivB64);
  const peerIdPub = fromBase64(peerBundle.identityDhPubB64);
  const peerSpkPub = fromBase64(peerBundle.signedPreKeyPubB64);

  const dh1 = x25519.getSharedSecret(myIdPriv, peerSpkPub);
  const dh2 = x25519.getSharedSecret(ephPriv, peerIdPub);
  const dh3 = x25519.getSharedSecret(ephPriv, peerSpkPub);

  let ikm: Uint8Array;
  let usedOtkId: number | null = null;
  if (peerBundle.oneTimePreKey) {
    const dh4 = x25519.getSharedSecret(ephPriv, fromBase64(peerBundle.oneTimePreKey.pubB64));
    ikm = new Uint8Array(dh1.length + dh2.length + dh3.length + dh4.length);
    ikm.set(dh1, 0);
    ikm.set(dh2, 32);
    ikm.set(dh3, 64);
    ikm.set(dh4, 96);
    usedOtkId = peerBundle.oneTimePreKey.id;
  } else {
    ikm = new Uint8Array(dh1.length + dh2.length + dh3.length);
    ikm.set(dh1, 0);
    ikm.set(dh2, 32);
    ikm.set(dh3, 64);
  }

  const initialSecret = hkdf(sha256, ikm, new Uint8Array(32), INFO_X3DH, 32);

  // Initialize Double Ratchet sending step against peer's signed prekey
  const ratchetPriv = x25519.utils.randomPrivateKey();
  const ratchetPub = x25519.getPublicKey(ratchetPriv);
  const dhRatchet = x25519.getSharedSecret(ratchetPriv, peerSpkPub);
  const { nextRoot, chainKey } = kdfRoot(initialSecret, dhRatchet);

  return {
    ephemeralPubB64: toBase64(ephPub),
    usedOneTimePreKeyId: usedOtkId,
    session: {
      peerUserId: peerBundle.userId,
      peerDeviceId: peerBundle.deviceId,
      peerIdentityDhPubB64: peerBundle.identityDhPubB64,
      rootKeyB64: toBase64(nextRoot),
      sendChainKeyB64: toBase64(chainKey),
      recvChainKeyB64: null,
      dhSendPrivB64: toBase64(ratchetPriv),
      dhSendPubB64: toBase64(ratchetPub),
      dhRecvPubB64: peerBundle.signedPreKeyPubB64,
      sendCount: 0,
      recvCount: 0,
      prevSendCount: 0,
      consumedCounters: [],
      skippedMessageKeys: {},
      verified: false,
    },
  };
}

export function establishResponderSession(
  myIdentity: DeviceIdentityState,
  peerUserId: string,
  peerDeviceId: string,
  envelope: EncryptedMessageEnvelope
): RatchetSessionState {
  if (!envelope.ephemeralPubB64) {
    throw new Error('Missing X3DH ephemeral key on initial message.');
  }
  const peerIdPub = fromBase64(envelope.senderIdentityDhPubB64);
  const peerEphPub = fromBase64(envelope.ephemeralPubB64);
  const myIdPriv = fromBase64(myIdentity.identityDhPrivB64);
  const mySpkPriv = fromBase64(myIdentity.signedPreKeyPrivB64);

  const dh1 = x25519.getSharedSecret(mySpkPriv, peerIdPub);
  const dh2 = x25519.getSharedSecret(myIdPriv, peerEphPub);
  const dh3 = x25519.getSharedSecret(mySpkPriv, peerEphPub);

  let ikm: Uint8Array;
  if (envelope.usedOneTimePreKeyId) {
    const otk = myIdentity.oneTimePreKeys.find((k) => k.id === envelope.usedOneTimePreKeyId);
    if (!otk) {
      throw new Error('Referenced one-time prekey not found or already consumed.');
    }
    const dh4 = x25519.getSharedSecret(fromBase64(otk.privB64), peerEphPub);
    ikm = new Uint8Array(128);
    ikm.set(dh1, 0);
    ikm.set(dh2, 32);
    ikm.set(dh3, 64);
    ikm.set(dh4, 96);
  } else {
    ikm = new Uint8Array(96);
    ikm.set(dh1, 0);
    ikm.set(dh2, 32);
    ikm.set(dh3, 64);
  }

  const initialSecret = hkdf(sha256, ikm, new Uint8Array(32), INFO_X3DH, 32);
  return {
    peerUserId,
    peerDeviceId,
    peerIdentityDhPubB64: envelope.senderIdentityDhPubB64,
    rootKeyB64: toBase64(initialSecret),
    sendChainKeyB64: null,
    recvChainKeyB64: null,
    dhSendPrivB64: myIdentity.signedPreKeyPrivB64,
    dhSendPubB64: myIdentity.signedPreKeyPubB64,
    dhRecvPubB64: null,
    sendCount: 0,
    recvCount: 0,
    prevSendCount: 0,
    consumedCounters: [],
    skippedMessageKeys: {},
    verified: false,
  };
}

export function ratchetEncrypt(
  session: RatchetSessionState,
  myIdentityDhPubB64: string,
  plaintext: Uint8Array,
  associatedData: Uint8Array,
  initialHandshake?: { ephemeralPubB64: string; usedOneTimePreKeyId: number | null }
): { nextSession: RatchetSessionState; envelope: EncryptedMessageEnvelope } {
  let activeSession = { ...session };
  if (!activeSession.sendChainKeyB64) {
    if (!activeSession.dhRecvPubB64) {
      throw new Error('Cannot send before peer ratchet key is known.');
    }
    const nextPriv = x25519.utils.randomPrivateKey();
    const nextPub = x25519.getPublicKey(nextPriv);
    const dhOut = x25519.getSharedSecret(nextPriv, fromBase64(activeSession.dhRecvPubB64));
    const { nextRoot, chainKey } = kdfRoot(fromBase64(activeSession.rootKeyB64), dhOut);
    activeSession = {
      ...activeSession,
      prevSendCount: activeSession.sendCount,
      sendCount: 0,
      dhSendPrivB64: toBase64(nextPriv),
      dhSendPubB64: toBase64(nextPub),
      rootKeyB64: toBase64(nextRoot),
      sendChainKeyB64: toBase64(chainKey),
    };
  }

  const { nextChainKey, messageKey } = kdfChain(fromBase64(activeSession.sendChainKeyB64!));
  const iv = randomBytes(12);
  const cipher = gcm(messageKey, iv, associatedData);
  const ciphertext = cipher.encrypt(plaintext);

  const envelope: EncryptedMessageEnvelope = {
    version: 1,
    senderIdentityDhPubB64: myIdentityDhPubB64,
    ephemeralPubB64: initialHandshake?.ephemeralPubB64,
    usedOneTimePreKeyId: initialHandshake?.usedOneTimePreKeyId ?? undefined,
    dhRatchetPubB64: activeSession.dhSendPubB64,
    n: activeSession.sendCount,
    pn: activeSession.prevSendCount,
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(ciphertext),
  };

  return {
    envelope,
    nextSession: {
      ...activeSession,
      sendChainKeyB64: toBase64(nextChainKey),
      sendCount: activeSession.sendCount + 1,
    },
  };
}

export function ratchetDecrypt(
  session: RatchetSessionState,
  envelope: EncryptedMessageEnvelope,
  associatedData: Uint8Array
): { nextSession: RatchetSessionState; plaintext: Uint8Array } {
  const replayKey = `${envelope.dhRatchetPubB64}:${envelope.n}`;
  if (session.consumedCounters.includes(replayKey)) {
    throw new Error('Replay attack detected: message counter already consumed.');
  }

  const nextSkipped = { ...session.skippedMessageKeys };
  if (nextSkipped[replayKey]) {
    const mk = fromBase64(nextSkipped[replayKey]);
    delete nextSkipped[replayKey];
    const plaintext = gcm(mk, fromBase64(envelope.ivB64), associatedData).decrypt(
      fromBase64(envelope.ciphertextB64)
    );
    return {
      plaintext,
      nextSession: {
        ...session,
        skippedMessageKeys: nextSkipped,
        consumedCounters: [...session.consumedCounters.slice(-500), replayKey],
      },
    };
  }

  let working = { ...session, skippedMessageKeys: nextSkipped };

  if (envelope.dhRatchetPubB64 !== working.dhRecvPubB64) {
    // Advance previous receiving chain for skipped messages if any
    if (working.recvChainKeyB64 && working.dhRecvPubB64) {
      let ck = fromBase64(working.recvChainKeyB64);
      let cnt = working.recvCount;
      while (cnt < envelope.pn) {
        if (cnt - working.recvCount > MAX_SKIP) throw new Error('Too many skipped messages.');
        const step = kdfChain(ck);
        working.skippedMessageKeys[`${working.dhRecvPubB64}:${cnt}`] = toBase64(step.messageKey);
        ck = step.nextChainKey;
        cnt += 1;
      }
    }

    // DH Ratchet step
    const dhRecvOut = x25519.getSharedSecret(
      fromBase64(working.dhSendPrivB64),
      fromBase64(envelope.dhRatchetPubB64)
    );
    const { nextRoot, chainKey } = kdfRoot(fromBase64(working.rootKeyB64), dhRecvOut);
    working = {
      ...working,
      rootKeyB64: toBase64(nextRoot),
      recvChainKeyB64: toBase64(chainKey),
      sendChainKeyB64: null,
      dhRecvPubB64: envelope.dhRatchetPubB64,
      recvCount: 0,
    };
  }

  if (!working.recvChainKeyB64) {
    throw new Error('Receiving chain not initialized.');
  }

  let ck = fromBase64(working.recvChainKeyB64);
  let cnt = working.recvCount;
  while (cnt < envelope.n) {
    if (cnt - working.recvCount > MAX_SKIP) {
      throw new Error('Too many skipped messages in chain.');
    }
    const step = kdfChain(ck);
    working.skippedMessageKeys[`${envelope.dhRatchetPubB64}:${cnt}`] = toBase64(step.messageKey);
    ck = step.nextChainKey;
    cnt += 1;
  }

  const { nextChainKey, messageKey } = kdfChain(ck);
  const plaintext = gcm(messageKey, fromBase64(envelope.ivB64), associatedData).decrypt(
    fromBase64(envelope.ciphertextB64)
  );

  return {
    plaintext,
    nextSession: {
      ...working,
      recvChainKeyB64: toBase64(nextChainKey),
      recvCount: envelope.n + 1,
      consumedCounters: [...working.consumedCounters.slice(-500), replayKey],
    },
  };
}

// Client-side AES-256-GCM Attachment Encryption (media server never receives plaintext or fileKey)
export function encryptAttachmentBytes(plainBytes: Uint8Array): {
  encryptedBytes: Uint8Array;
  fileKeyB64: string;
  ivB64: string;
  ciphertextSha256Hex: string;
} {
  const fileKey = randomBytes(32);
  const iv = randomBytes(12);
  const encryptedBytes = gcm(fileKey, iv).encrypt(plainBytes);
  const digest = sha256(encryptedBytes);
  const hex = Array.from(digest)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    encryptedBytes,
    fileKeyB64: toBase64(fileKey),
    ivB64: toBase64(iv),
    ciphertextSha256Hex: hex,
  };
}

export function decryptAttachmentBytes(
  encryptedBytes: Uint8Array,
  fileKeyB64: string,
  ivB64: string,
  expectedSha256Hex: string
): Uint8Array {
  const digest = sha256(encryptedBytes);
  const actualHex = Array.from(digest)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (actualHex !== expectedSha256Hex) {
    throw new Error('Attachment integrity check failed.');
  }
  return gcm(fromBase64(fileKeyB64), fromBase64(ivB64)).decrypt(encryptedBytes);
}

// Deterministic 60-digit Safety Number for QR / Contact Identity Verification
export function computeSafetyNumber(identityPubAB64: string, identityPubBB64: string): {
  formatted: string;
  qrPayload: string;
} {
  const sorted = [identityPubAB64, identityPubBB64].sort();
  const digest = sha256(new TextEncoder().encode(`${sorted[0]}:${sorted[1]}`));
  const digits: string[] = [];
  for (let i = 0; i < 12; i++) {
    const val = ((digest[i * 2] << 8) | digest[(i * 2 + 1) % digest.length]) % 100000;
    digits.push(val.toString().padStart(5, '0'));
  }
  return {
    formatted: digits.join(' '),
    qrPayload: `voxa://verify?fp=${digits.join('')}`,
  };
}

// Group Sender Key (rotated on membership add/remove for forward secrecy)
export interface GroupSenderKeyState {
  keyId: number;
  chainKeyB64: string;
  iteration: number;
}

export function createGroupSenderKey(keyId = 1): GroupSenderKeyState {
  return {
    keyId,
    chainKeyB64: toBase64(randomBytes(32)),
    iteration: 0,
  };
}

export function encryptWithGroupSenderKey(
  senderKey: GroupSenderKeyState,
  plaintext: Uint8Array,
  groupAad: Uint8Array
): {
  nextSenderKey: GroupSenderKeyState;
  payload: { keyId: number; iteration: number; ivB64: string; ciphertextB64: string };
} {
  const { nextChainKey, messageKey } = kdfChain(fromBase64(senderKey.chainKeyB64));
  const iv = randomBytes(12);
  const ciphertext = gcm(messageKey, iv, groupAad).encrypt(plaintext);
  return {
    nextSenderKey: {
      keyId: senderKey.keyId,
      chainKeyB64: toBase64(nextChainKey),
      iteration: senderKey.iteration + 1,
    },
    payload: {
      keyId: senderKey.keyId,
      iteration: senderKey.iteration,
      ivB64: toBase64(iv),
      ciphertextB64: toBase64(ciphertext),
    },
  };
}

export function decryptWithGroupSenderKey(
  senderKey: GroupSenderKeyState,
  payload: { keyId: number; iteration: number; ivB64: string; ciphertextB64: string },
  groupAad: Uint8Array
): { nextSenderKey: GroupSenderKeyState; plaintext: Uint8Array } {
  if (payload.keyId !== senderKey.keyId || payload.iteration < senderKey.iteration) {
    throw new Error('Stale or replayed group sender key iteration.');
  }
  let ck = fromBase64(senderKey.chainKeyB64);
  let iter = senderKey.iteration;
  while (iter < payload.iteration) {
    ck = kdfChain(ck).nextChainKey;
    iter += 1;
  }
  const { nextChainKey, messageKey } = kdfChain(ck);
  const plaintext = gcm(messageKey, fromBase64(payload.ivB64), groupAad).decrypt(
    fromBase64(payload.ciphertextB64)
  );
  return {
    plaintext,
    nextSenderKey: {
      keyId: senderKey.keyId,
      chainKeyB64: toBase64(nextChainKey),
      iteration: payload.iteration + 1,
    },
  };
}
