import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@/context/ThemeContext';

interface Props {
  route: { params?: { doc?: 'privacy' | 'terms' | 'support' } };
}

export const LegalScreen: React.FC<Props> = ({ route }) => {
  const { theme } = useAppTheme();
  const doc = route.params?.doc || 'privacy';

  const content =
    doc === 'terms'
      ? {
          title: 'VOXA Terms and Conditions',
          body: 'VOXA is provided as a one-time paid application with lifetime feature access, zero subscriptions, zero advertisements, and zero per-message charges. Users must comply with anti-spam and recipient-consent policies when sending business broadcasts.',
        }
      : doc === 'support'
      ? {
          title: 'Help & Support',
          body: 'Contact your organization administrator or VOXA support team for account recovery, WhatsApp OTP configuration, or server connectivity assistance.',
        }
      : {
          title: 'VOXA Privacy Policy',
          body: 'VOXA stores your verified mobile number, private recovery email, and messages on your independent VOXA backend infrastructure. Email addresses are never publicly exposed. You may delete your account and associated personal data at any time from Settings > Delete Account.',
        };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>{content.title}</Text>
        <Text style={[styles.body, { color: theme.colors.textSecondary }]}>{content.body}</Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 16 },
  card: { padding: 18, borderRadius: 14, borderWidth: 1 },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 10 },
  body: { fontSize: 14, lineHeight: 22 },
});
