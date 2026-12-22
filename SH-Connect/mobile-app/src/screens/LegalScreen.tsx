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
          body: 'This VOXA version is provided for testing. It does not include a payment or subscription flow. Use the service lawfully and respect other people’s consent, privacy and contact preferences. Do not send spam, abusive content or disruptive traffic. Messaging and calling depend on internet connectivity, device permissions and server availability. You can delete your account from Settings > Account > Delete Account.',
        }
      : doc === 'support'
      ? {
          title: 'Help & Support',
          body: 'Contact your organization administrator or VOXA support team for account recovery, email codes, or server connectivity assistance.',
        }
      : {
          title: 'VOXA Privacy Policy',
          body: 'VOXA uses your email for sign-in and stores the phone number you enter as self-reported unless separately verified. Your sign-in email is not shown in public profiles. Contact matching and saved contacts are used for discovery and conversations. Private message content is encrypted on your device; the server temporarily holds encrypted delivery copies. Undelivered message copies expire after 7 days. Delivered copies are cleared by scheduled cleanup after the delivery grace period. Status updates expire after 24 hours. Temporary encrypted media is removed at its scheduled expiry. Chats and downloaded media can remain on your own devices until you remove them.\n\nGoogle Firebase handles notification delivery; Mailjet handles email codes; Render hosts the backend. These providers may retain operational records under their own policies. If you open a map, the requested map area is sent to OpenStreetMap. VOXA’s security and administration audit records are retained for up to 90 days; expired email-code records are removed after a short cleanup period. Reports are retained for up to 90 days. Private conversation content is not attached to group reports automatically.\n\nYou can clear your local chat history, manage permissions and delete your account from Settings > Account > Delete Account. Account deletion cannot erase copies already saved by other participants or in your phone gallery.',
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
