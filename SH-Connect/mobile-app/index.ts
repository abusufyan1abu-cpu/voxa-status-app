import { registerRootComponent } from 'expo';
import App from './App';
import messaging from '@react-native-firebase/messaging';
import {getApps} from '@react-native-firebase/app';
import {callAudio} from './src/services/callAudio';

// FCM displays notification payloads while Android suspends the UI.
if(getApps().length)messaging().setBackgroundMessageHandler(async message=>{
  const data=message.data;
  if(data?.type==='call-cancel'&&typeof data.callId==='string'){callAudio?.cancelIncoming(data.callId);return;}
  if(data&&(data.type==='call'||data.type==='group-call')&&typeof data.callId==='string'){
    const expires=Number(data.expiresAt);
    if(Number.isFinite(expires)&&expires>Date.now())await callAudio?.incoming(data.callId,data.type,expires).catch(()=>{});
  }
});

registerRootComponent(App);
