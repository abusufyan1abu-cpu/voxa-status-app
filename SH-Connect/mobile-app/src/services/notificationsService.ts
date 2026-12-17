import messaging from '@react-native-firebase/messaging';
import { getApps } from '@react-native-firebase/app';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { apiRequest } from './apiClient';
import { keystore } from '@/storage/keystore';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function registerPushNotifications(
  onNavigateConversation: (conversationId: string, type: string) => void
): Promise<() => void> {
  if (!getApps().length) return () => {};
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('shc-messages', {
      name: 'VOXA Messages',
      importance: Notifications.AndroidImportance.HIGH,
    });
    await Notifications.setNotificationChannelAsync('shc-calls', {
      name: 'VOXA Calls',
      importance: Notifications.AndroidImportance.MAX,
    });
  }

  const authStatus = await messaging().requestPermission();
  const enabled =
    authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
    authStatus === messaging.AuthorizationStatus.PROVISIONAL;

  if (enabled) {
    try {
      const fcmToken = await messaging().getToken();
      const deviceId = await keystore.getDeviceId();
      if (fcmToken && deviceId) {
        await apiRequest('/api/v1/devices/push-token', {
          method: 'PUT',
          body: JSON.stringify({ deviceId, fcmToken }),
        });
      }
    } catch {
      // Backend may not be configured yet during initial offline setup
    }
  }

  const unsubscribeOnMessage = messaging().onMessage(async (remoteMessage) => {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: remoteMessage.notification?.title || 'VOXA',
        body: remoteMessage.notification?.body || 'New notification',
        data: remoteMessage.data || {},
      },
      trigger: null,
    });
  });

  const unsubscribeOpened = messaging().onNotificationOpenedApp((remoteMessage) => {
    const convId = remoteMessage.data?.conversationId;
    const type = remoteMessage.data?.type;
    if (typeof convId === 'string') {
      onNavigateConversation(convId, typeof type === 'string' ? type : 'message');
    }
  });

  return () => {
    unsubscribeOnMessage();
    unsubscribeOpened();
  };
}
