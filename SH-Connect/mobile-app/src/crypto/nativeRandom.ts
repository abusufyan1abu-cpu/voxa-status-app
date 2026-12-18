import { getRandomValues } from 'expo-crypto';

// Load before the crypto libraries capture globalThis.crypto on Android.
if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', {
    value: { getRandomValues }, configurable: true,
  });
} else if (typeof globalThis.crypto.getRandomValues !== 'function') {
  Object.defineProperty(globalThis.crypto, 'getRandomValues', {
    value: getRandomValues, configurable: true,
  });
}
