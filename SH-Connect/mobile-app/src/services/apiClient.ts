import { parsePhoneNumberFromString, CountryCode } from 'libphonenumber-js';
import { envConfig } from '@/config/env';
import type { PublicPreKeyBundle } from '@/crypto/voxaE2eeProtocol';
import { keystore } from '@/storage/keystore';
import { ConnectedDeviceSession } from '@/types/models';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function timedFetch(url:string,options:RequestInit={}):Promise<Response>{
  const controller=new AbortController();
  const abort=()=>controller.abort();
  if(options.signal?.aborted)controller.abort();
  options.signal?.addEventListener('abort',abort);
  const timer=setTimeout(abort,options.body instanceof FormData?120000:20000);
  try{return await fetch(url,{...options,signal:controller.signal});}
  finally{clearTimeout(timer);options.signal?.removeEventListener('abort',abort);}
}

export function normalizePhoneE164(rawPhone: string, countryCode: CountryCode): string | null {
  const parsed = parsePhoneNumberFromString(rawPhone.trim(), countryCode);
  if (!parsed || !parsed.isValid()) {
    return null;
  }
  return parsed.number;
}

let refreshInProgress: Promise<string | null> | null = null;

export function refreshAccessToken(): Promise<string | null> {
  if (!refreshInProgress) refreshInProgress = requestNewAccessToken().finally(() => { refreshInProgress = null; });
  return refreshInProgress;
}

async function requestNewAccessToken(): Promise<string | null> {
  const refreshToken = await keystore.getRefreshToken();
  const deviceId = await keystore.getDeviceId();
  if (!refreshToken || !deviceId || !envConfig.isConfigured) {
    return null;
  }

  const res = await timedFetch(`${envConfig.apiBaseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken, deviceId }),
  });

  if (!res.ok) {
    if (res.status === 401 && await keystore.getRefreshToken() === refreshToken) {
      await keystore.clearSession();
    }
    return null;
  }

  const data = (await res.json()) as {
    accessToken: string;
    refreshToken: string;
    userId: string;
    deviceId: string;
  };
  if (await keystore.getRefreshToken() !== refreshToken) return keystore.getAccessToken();
  await keystore.saveSession(data);
  return data.accessToken;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  requireAuth = true
): Promise<T> {
  if (!envConfig.isConfigured) {
    throw new ApiError(
      'Backend server URL is not configured. Set EXPO_PUBLIC_API_BASE_URL in .env to connect to your independent VOXA server.',
      503,
      'BACKEND_NOT_CONFIGURED'
    );
  }

  const headers: Record<string, string> = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...((options.headers as Record<string, string>) || {}),
  };

  if (requireAuth) {
    const token = await keystore.getAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let response = await timedFetch(`${envConfig.apiBaseUrl}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && requireAuth) {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      headers.Authorization = `Bearer ${nextToken}`;
      response = await timedFetch(`${envConfig.apiBaseUrl}${path}`, {
        ...options,
        headers,
      });
    }
  }

  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};

  if (!response.ok) {
    throw new ApiError(
      payload.message || 'Request failed on VOXA server',
      response.status,
      payload.code || 'REQUEST_FAILED'
    );
  }

  return payload as T;
}

export const voxaSecurityApi = {
  uploadPreKeyBundle(payload: {
    identityDhPubB64: string;
    identitySignPubB64: string;
    signedPreKeyId: number;
    signedPreKeyPubB64: string;
    signedPreKeySigB64: string;
    oneTimePreKeys: Array<{ id: number; pubB64: string }>;
  }) {
    return apiRequest<{ uploaded: boolean }>('/api/v1/keys/bundle', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  fetchPeerPreKeyBundle(peerUserId: string) {
    return apiRequest<{ bundle: PublicPreKeyBundle }>(`/api/v1/keys/bundle/${peerUserId}`);
  },

  listConnectedSessions() {
    return apiRequest<{ sessions: ConnectedDeviceSession[] }>('/api/v1/auth/sessions');
  },

  revokeDeviceSession(deviceId: string) {
    return apiRequest<{ revoked: boolean }>(`/api/v1/auth/sessions/${deviceId}`, {
      method: 'DELETE',
    });
  },

  revokeAllLinkedDevices() {
    return apiRequest<{ revokedAllLinked: boolean }>('/api/v1/devices/linked-all', {
      method: 'DELETE',
    });
  },

  approveQrDeviceLink(challengeId: string, challengeToken: string) {
    return apiRequest<{ approved: boolean; linkedDeviceId: string; deviceName: string }>(
      '/api/v1/devices/link-approve',
      {
        method: 'POST',
        body: JSON.stringify({ challengeId, challengeToken, biometricVerifiedAtClient: true }),
      }
    );
  },

  checkUsernameAvailability(username: string) {
    return apiRequest<{ available: boolean }>(`/api/v1/account/username-check/${encodeURIComponent(username)}`);
  },

  updateUsername(username: string) {
    return apiRequest<{ updated: boolean }>('/api/v1/account/username', {
      method: 'PATCH',
      body: JSON.stringify({ username }),
    });
  },

  updatePassword(newPassword: string, currentPassword?: string) {
    return apiRequest<{ passwordConfigured: boolean }>('/api/v1/account/password', {
      method: 'PUT',
      body: JSON.stringify({ newPassword, currentPassword }),
    });
  },

  updateTwoStepPin(enabled: boolean, pin?: string, currentPin?: string) {
    return apiRequest<{ twoStepEnabled: boolean }>('/api/v1/account/two-step-pin', {
      method: 'PUT',
      body: JSON.stringify({ enabled, pin, currentPin }),
    });
  },

  getPrivacySettings() {
    return apiRequest<{ settings: Record<string, unknown>; exceptions: Array<Record<string, unknown>> }>(
      '/api/v1/privacy'
    );
  },

  updatePrivacySettings(patch: Record<string, unknown>) {
    return apiRequest<{ updated: boolean }>('/api/v1/privacy', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  applyDefaultTimerToExisting(timerSeconds: number) {
    return apiRequest<{ updatedChats: number }>('/api/v1/privacy/default-timer/apply-existing', {
      method: 'POST',
      body: JSON.stringify({ timerSeconds, confirmed: true }),
    });
  },

  deleteMessageForEveryone(messageId: string) {
    return apiRequest<{ deletedForEveryone: boolean }>(`/api/v1/messages/${messageId}/for-everyone`, {
      method: 'DELETE',
    });
  },

  openViewOnceMessage(messageId: string) {
    return apiRequest<{ opened: boolean;downloadToken:string }>(`/api/v1/messages/${messageId}/view-once-open`, {
      method: 'POST',
    });
  },

  updateBackupMetadata(patch: Record<string, unknown>) {
    return apiRequest<{ updated: boolean }>('/api/v1/backups/metadata', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },
};
