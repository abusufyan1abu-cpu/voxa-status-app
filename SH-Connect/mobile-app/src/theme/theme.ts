export type ThemeMode = 'light' | 'dark';

export interface AppTheme {
  mode: ThemeMode;
  colors: {
    navy: string;
    navyElevated: string;
    emerald: string;
    emeraldMuted: string;
    white: string;
    background: string;
    surface: string;
    surfaceSecondary: string;
    border: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    incomingBubble: string;
    outgoingBubble: string;
    danger: string;
    warning: string;
    success: string;
  };
}

export const lightTheme: AppTheme = {
  mode: 'light',
  colors: {
    navy: '#0B1F3A',
    navyElevated: '#132D52',
    emerald: '#059669',
    emeraldMuted: '#ECFDF5',
    white: '#FFFFFF',
    background: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceSecondary: '#F1F5F9',
    border: '#E2E8F0',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#64748B',
    incomingBubble: '#FFFFFF',
    outgoingBubble: '#0B1F3A',
    danger: '#DC2626',
    warning: '#D97706',
    success: '#059669',
  },
};

export const darkTheme: AppTheme = {
  mode: 'dark',
  colors: {
    navy: '#0B1F3A',
    navyElevated: '#163156',
    emerald: '#10B981',
    emeraldMuted: '#064E3B',
    white: '#FFFFFF',
    background: '#09111E',
    surface: '#0F1C2E',
    surfaceSecondary: '#16263D',
    border: '#1E324D',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    incomingBubble: '#16263D',
    outgoingBubble: '#065F46',
    danger: '#EF4444',
    warning: '#F59E0B',
    success: '#10B981',
  },
};
