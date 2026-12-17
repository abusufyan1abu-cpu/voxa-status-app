import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { VoxaLogo } from '@/components/VoxaLogo';
import { useAppTheme } from '@/context/ThemeContext';

export const SplashScreen: React.FC = () => {
  const { theme } = useAppTheme();

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.navy }]}>
      <VoxaLogo size={88} />
      <Text style={styles.brandName}>VOXA</Text>
      <Text style={styles.subtitle}>Business &amp; Personal Communication</Text>
      <ActivityIndicator size="small" color={theme.colors.emerald} style={styles.loader} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  brandName: {
    marginTop: 20,
    fontSize: 28,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
    color: '#CBD5E1',
  },
  loader: {
    marginTop: 28,
  },
});
