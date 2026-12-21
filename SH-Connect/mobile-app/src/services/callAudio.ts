import { NativeModules, Platform } from 'react-native';

type CallControls = {
  start: (video: boolean) => void;
  speaker: (enabled: boolean) => void;
  stop: () => void;
  ring: () => void;
  stopRinging: () => void;
  secureWindow: (enabled: boolean) => void;
  openDocument: (uri: string, mime: string) => Promise<void>;
};
export const callAudio = NativeModules.VoxaCall as CallControls | undefined;
