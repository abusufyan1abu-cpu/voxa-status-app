import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { generateDeviceIdentityKeys } from '@/crypto/voxaE2eeProtocol';
import { promptBiometricUnlock } from '@/services/biometricLock';
import { ApiError, apiRequest, voxaSecurityApi } from '@/services/apiClient';
import { socketService } from '@/services/socketClient';
import { keystore } from '@/storage/keystore';
import { initializeLocalDatabase, localDb } from '@/storage/sqlite';
import { UserProfile } from '@/types/models';
import {clearViewOnceCache} from '@/services/mediaService';

interface AuthContextValue {
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  isAppLocked: boolean;
  sessionRestoreError:boolean;
  restoreSession:()=>Promise<void>;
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
  sessionRestoreError:false,
  restoreSession:async()=>{},
  user: null,
  setAuthenticatedUser: () => {},
  refreshProfile: async () => {},
  unlockWithBiometrics: async () => true,
  logout: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isAppLocked, setIsAppLocked] = useState(false);
  const [sessionRestoreError,setSessionRestoreError]=useState(false);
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
    await AsyncStorage.setItem('voxa_profile', JSON.stringify(profile));
  };

  const unlockWithBiometrics = async (): Promise<boolean> => {
    const ok = await promptBiometricUnlock('Unlock VOXA');
    if (ok) {
      setIsAppLocked(false);
    }
    return ok;
  };

  const restoreSession=async()=>{
    try{
      await refreshProfile();
      await ensureAndPublishIdentityKeys();
      await socketService.connect();
      setSessionRestoreError(false);
    }catch{
      setSessionRestoreError(Boolean(await keystore.getRefreshToken()));
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await initializeLocalDatabase();
        await clearViewOnceCache();
        const lockEnabled = await keystore.isAppLockEnabled();
        if (lockEnabled && active) {
          setIsAppLocked(true);
        }
        const token = await keystore.getAccessToken();
        if (token) {
          const cached = await AsyncStorage.getItem('voxa_profile');
          if (cached && active) {
            const profile = JSON.parse(cached) as UserProfile;
            if (profile.id === await keystore.getUserId()) setUser(profile);
          }
          await refreshProfile();
          await ensureAndPublishIdentityKeys();
          await socketService.connect();
        }
      } catch (error) {
        if(active)setSessionRestoreError(Boolean(await keystore.getRefreshToken()));
        if (error instanceof ApiError && error.status === 401 && !await keystore.getRefreshToken()) {
          if (active) setUser(null);
          await AsyncStorage.removeItem('voxa_profile');
        }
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

  useEffect(() => {
    if (!user) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      void refreshProfile().then(ensureAndPublishIdentityKeys).then(() => socketService.connect()).catch(() => {});
    });
    return () => subscription.remove();
  }, [user?.id]);

  const setAuthenticatedUser = (profile: UserProfile) => {
    setUser(profile);
    void AsyncStorage.setItem('voxa_profile', JSON.stringify(profile));
    ensureAndPublishIdentityKeys();
    socketService.connect();
  };

  const logout = async () => {
    setSessionRestoreError(false);
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local revocation even when offline
    }
    socketService.disconnect();
    await keystore.clearSession();
    await AsyncStorage.removeItem('voxa_profile');
    await localDb.clearAllLocalData();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        isBootstrapping,
        isAuthenticated: Boolean(user),
        isAppLocked,
        sessionRestoreError,
        restoreSession,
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
