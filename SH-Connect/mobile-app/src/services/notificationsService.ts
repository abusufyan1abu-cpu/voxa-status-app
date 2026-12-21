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
  onOpen: (data:Record<string,unknown>) => void
): Promise<() => void> {
  if (!getApps().length) return () => {};
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('shc-messages', {
      name: 'VOXA Messages',
      importance: Notifications.AndroidImportance.HIGH,
      sound:'default',
      lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE,
    });
    await Notifications.setNotificationChannelAsync('shc-calls', {
      name: 'VOXA Calls',
      importance: Notifications.AndroidImportance.MAX,
      sound:'default',
      vibrationPattern:[0,500,500,500],
      lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }

  const permission=await Notifications.requestPermissionsAsync();
  const saveToken=async(fcmToken:string)=>{
    const deviceId=await keystore.getDeviceId();
    if(deviceId)await apiRequest('/api/v1/devices/push-token',{
      method:'PUT',body:JSON.stringify({deviceId,fcmToken}),
    });
  };
  if(permission.granted){
    try{await saveToken(await messaging().getToken());}catch{}
  }
  const unsubscribeRefresh=messaging().onTokenRefresh(token=>{void saveToken(token).catch(()=>{});});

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
    onOpen(remoteMessage.data??{});
  });
  const localResponse=Notifications.addNotificationResponseReceivedListener(response=>{
    onOpen(response.notification.request.content.data);
  });
  const initial=await messaging().getInitialNotification();
  if(initial)onOpen(initial.data??{});

  return () => {
    unsubscribeOnMessage();
    unsubscribeOpened();
    unsubscribeRefresh();
    localResponse.remove();
  };
}
