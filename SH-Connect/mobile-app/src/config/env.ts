export interface AppEnvironmentConfig {
  apiBaseUrl: string;
  websocketUrl: string;
  mediaServerUrl: string;
  stunServerUrl: string;
  turnServerUrl: string;
  envLabel: string;
  isConfigured: boolean;
}

const rawApiUrl = process.env.EXPO_PUBLIC_API_BASE_URL || '';
const rawWsUrl = process.env.EXPO_PUBLIC_WEBSOCKET_URL || '';
const rawMediaUrl = process.env.EXPO_PUBLIC_MEDIA_SERVER_URL || '';
const rawStunUrl = process.env.EXPO_PUBLIC_STUN_SERVER_URL || '';
const rawTurnUrl = process.env.EXPO_PUBLIC_TURN_SERVER_URL || '';

const isPlaceholder = (value: string) =>
  !value || value.includes('your-voxa-server.com');

export const envConfig: AppEnvironmentConfig = {
  apiBaseUrl: rawApiUrl.replace(/\/+$/, ''),
  websocketUrl: rawWsUrl.replace(/\/+$/, ''),
  mediaServerUrl: rawMediaUrl.replace(/\/+$/, ''),
  stunServerUrl: rawStunUrl,
  turnServerUrl: rawTurnUrl,
  envLabel: process.env.EXPO_PUBLIC_ENV_LABEL || 'unconfigured',
  isConfigured: !isPlaceholder(rawApiUrl) && !isPlaceholder(rawWsUrl),
};
