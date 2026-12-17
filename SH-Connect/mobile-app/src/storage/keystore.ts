import * as SecureStore from 'expo-secure-store';
import { DeviceIdentityState } from '@/crypto/voxaE2eeProtocol';

const KEYS = {
  ACCESS_TOKEN: 'voxa_access_token',
  REFRESH_TOKEN: 'voxa_refresh_token',
  DEVICE_ID: 'voxa_device_id',
  USER_ID: 'voxa_user_id',
  E2EE_IDENTITY: 'voxa_e2ee_identity_private_v1',
  APP_LOCK_ENABLED: 'voxa_biometric_lock_enabled',
};

export const keystore = {
  async saveSession(tokens: {
    accessToken: string;
    refreshToken: string;
    userId: string;
    deviceId: string;
  }): Promise<void> {
    await Promise.all([
      SecureStore.setItemAsync(KEYS.ACCESS_TOKEN, tokens.accessToken),
      SecureStore.setItemAsync(KEYS.REFRESH_TOKEN, tokens.refreshToken),
      SecureStore.setItemAsync(KEYS.USER_ID, tokens.userId),
      SecureStore.setItemAsync(KEYS.DEVICE_ID, tokens.deviceId),
    ]);
  },

  async saveIdentityKeys(identity: DeviceIdentityState): Promise<void> {
    // Private X25519/Ed25519 keys stay strictly in Android Keystore; never uploaded
    await SecureStore.setItemAsync(KEYS.E2EE_IDENTITY, JSON.stringify(identity));
  },

  async getIdentityKeys(): Promise<DeviceIdentityState | null> {
    const raw = await SecureStore.getItemAsync(KEYS.E2EE_IDENTITY);
    return raw ? (JSON.parse(raw) as DeviceIdentityState) : null;
  },

  async setAppLockEnabled(enabled: boolean): Promise<void> {
    await SecureStore.setItemAsync(KEYS.APP_LOCK_ENABLED, enabled ? '1' : '0');
  },

  async isAppLockEnabled(): Promise<boolean> {
    return (await SecureStore.getItemAsync(KEYS.APP_LOCK_ENABLED)) === '1';
  },

  async getAccessToken(): Promise<string | null> {
    return SecureStore.getItemAsync(KEYS.ACCESS_TOKEN);
  },

  async getRefreshToken(): Promise<string | null> {
    return SecureStore.getItemAsync(KEYS.REFRESH_TOKEN);
  },

  async getDeviceId(): Promise<string | null> {
    return SecureStore.getItemAsync(KEYS.DEVICE_ID);
  },

  async getUserId(): Promise<string | null> {
    return SecureStore.getItemAsync(KEYS.USER_ID);
  },

  async clearSession(): Promise<void> {
    await Promise.all([
      SecureStore.deleteItemAsync(KEYS.ACCESS_TOKEN),
      SecureStore.deleteItemAsync(KEYS.REFRESH_TOKEN),
      SecureStore.deleteItemAsync(KEYS.USER_ID),
    ]);
  },
};
