import { registerRootComponent } from 'expo';
import App from './App';
import messaging from '@react-native-firebase/messaging';
import {getApps} from '@react-native-firebase/app';

// FCM displays notification payloads while Android suspends the UI.
if(getApps().length)messaging().setBackgroundMessageHandler(async()=>{});

registerRootComponent(App);
