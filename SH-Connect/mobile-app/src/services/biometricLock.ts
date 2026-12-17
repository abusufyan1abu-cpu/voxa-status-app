import * as LocalAuthentication from 'expo-local-authentication';
import { keystore } from '@/storage/keystore';

export async function checkBiometricCapability(): Promise<{ available: boolean }> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  return { available: level !== LocalAuthentication.SecurityLevel.NONE };
}

export async function promptBiometricUnlock(promptMessage: string): Promise<boolean> {
  const { success } = await authenticateWithBiometrics(promptMessage);
  return success;
}

export async function authenticateWithBiometrics(promptMessage = 'Unlock VOXA'): Promise<{
  success: boolean;
  error?: string;
}> {
  const { available } = await checkBiometricCapability();
  if (!available) {
    return {
      success: false,
      error: 'Fingerprint or device biometric authentication is not configured on this phone.',
    };
  }

  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    fallbackLabel: 'Use Device PIN',
    disableDeviceFallback: false,
  });

  return { success: result.success, error: result.success ? undefined : 'Authentication canceled' };
}

export async function enableAppLock(enable: boolean): Promise<boolean> {
  if (enable) {
    const res = await authenticateWithBiometrics();
    if (!res.success) return false;
  }
  await keystore.setAppLockEnabled(enable);
  return true;
}
