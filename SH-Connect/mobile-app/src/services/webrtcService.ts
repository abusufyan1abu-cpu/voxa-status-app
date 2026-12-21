import {
  mediaDevices,
  MediaStream,
  RTCIceCandidate,
  RTCPeerConnection,
  RTCSessionDescription,
} from 'react-native-webrtc';
import { envConfig } from '@/config/env';
import { socketService } from './socketClient';

export interface IceServerCredential {
  urls: string | string[];
  username?: string;
  credential?: string;
}

class WebRtcCallService {
  private peerConnection: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private isFrontCamera = true;

  getIceServers(turnCredentials?: IceServerCredential[]): IceServerCredential[] {
    if (turnCredentials && turnCredentials.length > 0) {
      return turnCredentials;
    }
    const servers: IceServerCredential[] = [];
    if (envConfig.stunServerUrl) {
      servers.push({ urls: envConfig.stunServerUrl });
    }
    if (envConfig.turnServerUrl) {
      servers.push({ urls: envConfig.turnServerUrl });
    }
    return servers;
  }

  async startLocalMedia(videoEnabled: boolean): Promise<MediaStream> {
    this.isFrontCamera=true;
    this.localStream = await mediaDevices.getUserMedia({
      audio: true,
      video: videoEnabled
        ? {
            facingMode: this.isFrontCamera ? 'user' : 'environment',
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          }
        : false,
    });
    return this.localStream;
  }

  createPeerConnection(
    callId: string,
    peerUserId: string,
    turnCredentials: IceServerCredential[] | undefined,
    onRemoteStream: (stream: MediaStream) => void,
    iceTransportPolicy: 'all' | 'relay' = 'all'
  ): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceTransportPolicy,
      iceServers: this.getIceServers(turnCredentials),
    }) as RTCPeerConnection & {
      addEventListener(type: 'icecandidate', handler: (event: { candidate: RTCIceCandidate | null }) => void): void;
      addEventListener(type: 'track', handler: (event: { streams: MediaStream[] }) => void): void;
    };

    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        pc.addTrack(track, this.localStream as MediaStream);
      });
    }

    pc.addEventListener('icecandidate', (event) => {
      if (event.candidate) {
        socketService.emitCallSignal({
          type: 'ice-candidate',
          callId,
          targetUserId: peerUserId,
          candidate: event.candidate,
        });
      }
    });

    pc.addEventListener('track', (event) => {
      if (event.streams && event.streams[0]) {
        this.remoteStream = event.streams[0];
        onRemoteStream(event.streams[0]);
      }
    });

    this.peerConnection = pc;
    return pc;
  }

  async createOffer(callId: string, peerUserId: string): Promise<void> {
    if (!this.peerConnection) return;
    const offer = await this.peerConnection.createOffer({});
    await this.peerConnection.setLocalDescription(offer);
    await socketService.sendCallOffer({
      type: 'offer',
      callId,
      targetUserId: peerUserId,
      sdp: { type: offer.type, sdp: offer.sdp },
    });
  }

  async handleOffer(
    callId: string,
    peerUserId: string,
    sdp: RTCSessionDescription
  ): Promise<void> {
    if (!this.peerConnection) return;
    await this.peerConnection.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await this.peerConnection.createAnswer();
    await this.peerConnection.setLocalDescription(answer);
    socketService.emitCallSignal({
      type: 'answer',
      callId,
      targetUserId: peerUserId,
      sdp: { type: answer.type, sdp: answer.sdp },
    });
  }

  async handleAnswer(sdp: RTCSessionDescription): Promise<void> {
    if (!this.peerConnection) return;
    await this.peerConnection.setRemoteDescription(new RTCSessionDescription(sdp));
  }

  async addIceCandidate(candidate: RTCIceCandidate): Promise<void> {
    if (!this.peerConnection) return;
    await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
  }

  setMuted(muted: boolean): void {
    this.localStream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
  }

  setCameraEnabled(enabled: boolean): void {
    this.localStream?.getVideoTracks().forEach((track) => {
      track.enabled = enabled;
    });
  }

  switchCamera(): void {
    this.isFrontCamera = !this.isFrontCamera;
    this.localStream?.getVideoTracks().forEach((track) => {
      const switchable = track as unknown as { _switchCamera?: () => void };
      if (typeof switchable._switchCamera === 'function') {
        switchable._switchCamera();
      }
    });
  }

  endCall(): void {
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.remoteStream?.getTracks().forEach((t) => t.stop());
    this.peerConnection?.close();
    this.localStream = null;
    this.remoteStream = null;
    this.peerConnection = null;
  }
}

export const webrtcCallService = new WebRtcCallService();
