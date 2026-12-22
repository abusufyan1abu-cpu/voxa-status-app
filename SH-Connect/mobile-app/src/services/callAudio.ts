import { NativeModules, Platform } from 'react-native';

type CallControls = {
  start: (video: boolean) => void;
  speaker: (enabled: boolean) => void;
  stop: () => void;
  ring: () => void;
  stopRinging: () => void;
  incoming: (callId:string,kind:'call'|'group-call',expires:number)=>Promise<boolean>;
  cancelIncoming: (callId:string)=>void;
  notificationStatus: ()=>Promise<{enabled:boolean;fullScreenAllowed:boolean}>;
  incomingCallSettings: ()=>void;
  secureWindow: (enabled: boolean) => void;
  openDocument: (uri: string, mime: string) => Promise<void>;
};
export const callAudio = NativeModules.VoxaCall as CallControls | undefined;
const secureReasons=new Set<string>();
export function secureContent(reason:string,enabled:boolean){
  if(enabled)secureReasons.add(reason);else secureReasons.delete(reason);
  callAudio?.secureWindow(secureReasons.size>0);
}
