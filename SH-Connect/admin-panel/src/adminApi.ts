export interface AdminUser {
  id: string;
  username: string;
  fullName: string | null;
  email: string;
  phoneNumber: string;
  status: 'active' | 'suspended' | 'deleted';
  createdAt: string;
  registeredDevices: number;
}

export interface UserPage {
  users: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminOverview {
  serverStatus: string;
  databaseStatus: string;
  otpDeliveryStatus: string;
  callSignalingStatus: string;
  broadcastDelivery?: { engine: 'postgresql'; redisWorkerUsed: boolean };
  totalUsers: number;
  activeUsers: number;
  suspendedUsers?: number;
  connectedDevices: number;
  totalMessagesProcessed: number;
  generatedAt?: string;
  broadcastQueue: {
    status?: 'connected' | 'not_configured' | 'unavailable';
    waiting: number | null;
    active: number | null;
    failed: number | null;
  };
  system: { cpuLoad1m: number; memoryUsedPercent: number };
  abuseReports: Array<{
    id: string;
    reportedUserId: string;
    reportedUsername: string;
    reason: string;
    status: string;
    accountStatus?: AdminUser['status'];
    createdAt: string;
  }>;
}

export class AdminApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function adminRequest<T>(
  path: string,
  token?: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (options.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api/admin${path}`, {
    ...options,
    headers,
    cache: 'no-store',
    signal: options.signal ?? AbortSignal.timeout(120000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 404 && path.startsWith('/users?')
      ? 'The server is awaiting the user-management update.'
      : data.message || 'The server could not complete this request. Please retry.';
    throw new AdminApiError(message, response.status);
  }
  return data as T;
}
