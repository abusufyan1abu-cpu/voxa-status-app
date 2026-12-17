import React, { createContext, useContext, useEffect, useState } from 'react';
import { generateDeviceIdentityKeys } from '@/crypto/voxaE2eeProtocol';
import { promptBiometricUnlock } from '@/services/biometricLock';
import { apiRequest, voxaSecurityApi } from '@/services/apiClient';
import { socketService } from '@/services/socketClient';
import { keystore } from '@/storage/keystore';
import { initializeLocalDatabase, localDb } from '@/storage/sqlite';
import { UserProfile } from '@/types/models';

interface AuthContextValue {
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  isAppLocked: boolean;
  user: UserProfile | null;
  setAuthenticatedUser: (user: UserProfile) => void;
  refreshProfile: () => Promise<void>;
  unlockWithBiometrics: () => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  isBootstrapping: true,
  isAuthenticated: false,
  isAppLocked: false,
  user: null,
  setAuthenticatedUser: () => {},
  refreshProfile: async () => {},
  unlockWithBiometrics: async () => true,
  logout: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isAppLocked, setIsAppLocked] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);

  const ensureAndPublishIdentityKeys = async () => {
    let identity = await keystore.getIdentityKeys();
    if (!identity) {
      identity = generateDeviceIdentityKeys(25);
      await keystore.saveIdentityKeys(identity);
    }
    try {
      await voxaSecurityApi.uploadPreKeyBundle({
        identityDhPubB64: identity.identityDhPubB64,
        identitySignPubB64: identity.identitySignPubB64,
        signedPreKeyId: identity.signedPreKeyId,
        signedPreKeyPubB64: identity.signedPreKeyPubB64,
        signedPreKeySigB64: identity.signedPreKeySigB64,
        oneTimePreKeys: identity.oneTimePreKeys.map((k) => ({ id: k.id, pubB64: k.pubB64 })),
      });
    } catch {
      // Retries automatically next time backend is reachable
    }
  };

  const refreshProfile = async () => {
    const profile = await apiRequest<UserProfile>('/api/v1/profile/me');
    setUser(profile);
  };

  const unlockWithBiometrics = async (): Promise<boolean> => {
    const ok = await promptBiometricUnlock('Unlock VOXA');
    if (ok) {
      setIsAppLocked(false);
    }
    return ok;
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await initializeLocalDatabase();
        const lockEnabled = await keystore.isAppLockEnabled();
        if (lockEnabled && active) {
          setIsAppLocked(true);
        }
        const token = await keystore.getAccessToken();
        if (token) {
          await refreshProfile();
          await ensureAndPublishIdentityKeys();
          await socketService.connect();
        }
      } catch {
        // Token invalid or backend offline
      } finally {
        if (active) {
          setIsBootstrapping(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const setAuthenticatedUser = (profile: UserProfile) => {
    setUser(profile);
    ensureAndPublishIdentityKeys();
    socketService.connect();
  };

  const logout = async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local revocation even when offline
    }
    socketService.disconnect();
    await keystore.clearSession();
    await localDb.clearAllLocalData();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        isBootstrapping,
        isAuthenticated: Boolean(user),
        isAppLocked,
        user,
        setAuthenticatedUser,
        refreshProfile,
        unlockWithBiometrics,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
