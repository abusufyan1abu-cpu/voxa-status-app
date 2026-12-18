import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { CountryCode, getCountries, getCountryCallingCode } from 'libphonenumber-js';
import { VoxaLogo } from '@/components/VoxaLogo';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { envConfig } from '@/config/env';
import { apiRequest, ApiError, normalizePhoneE164 } from '@/services/apiClient';
import { keystore } from '@/storage/keystore';
import { UserProfile } from '@/types/models';

type RegistrationStep = 'phone' | 'whatsapp_otp' | 'email' | 'email_otp' | 'profile';

// Keep registration available for every country supported by libphonenumber-js.
// The dial code is generated from the library so it stays aligned with E.164 validation.
const COUNTRY_OPTIONS: Array<{ code: CountryCode; dial: string; label: string }> = getCountries()
  .map((code) => ({
    code,
    dial: `+${getCountryCallingCode(code)}`,
    label: `${code} (+${getCountryCallingCode(code)})`,
  }))
  .sort((a, b) => a.label.localeCompare(b.label));

export const RegistrationScreen: React.FC = () => {
  const { theme } = useAppTheme();
  const { setAuthenticatedUser } = useAuth();

  const [step, setStep] = useState<RegistrationStep>('phone');
  const [countryIndex, setCountryIndex] = useState(0);
  const [rawPhone, setRawPhone] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [verificationSessionId, setVerificationSessionId] = useState('');
  const [whatsappOtp, setWhatsappOtp] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);

  const [email, setEmail] = useState('');
  const [emailOtp, setEmailOtp] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUri, setAvatarUri] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = setInterval(() => {
      setResendSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendSeconds]);

  const selectedCountry = COUNTRY_OPTIONS[countryIndex];

  const handleRequestWhatsAppOtp = async () => {
    setErrorBanner(null);
    const e164 = normalizePhoneE164(rawPhone, selectedCountry.code);
    if (!e164) {
      setErrorBanner('Enter a valid mobile phone number for the selected country.');
      return;
    }

    setLoading(true);
    try {
      const result = await apiRequest<{
        verificationSessionId: string;
        expiresInSeconds: number;
      }>(
        '/api/v1/auth/whatsapp-otp/request',
        {
          method: 'POST',
          body: JSON.stringify({ phoneE164: e164 }),
        },
        false
      );
      setNormalizedPhone(e164);
      setVerificationSessionId(result.verificationSessionId);
      setResendSeconds(60);
      setStep('whatsapp_otp');
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.code === 'META_NOT_CONFIGURED' || apiErr.code === 'BACKEND_NOT_CONFIGURED') {
        setErrorBanner(
          'Real WhatsApp OTP delivery is not configured yet. Set Meta WhatsApp Cloud API credentials on your VOXA backend server.'
        );
      } else {
        setErrorBanner(apiErr.message || 'Unable to send WhatsApp verification code.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyWhatsAppOtp = async () => {
    setErrorBanner(null);
    if (whatsappOtp.trim().length !== 6) {
      setErrorBanner('Enter the 6-digit OTP received in WhatsApp.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        existingAccount: boolean;
        accessToken?: string;
        refreshToken?: string;
        deviceId?: string;
        user?: UserProfile;
      }>(
        '/api/v1/auth/whatsapp-otp/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            verificationSessionId,
            phoneE164: normalizedPhone,
            otpCode: whatsappOtp.trim(),
          }),
        },
        false
      );

      if (res.existingAccount && res.accessToken && res.refreshToken && res.user && res.deviceId) {
        await keystore.saveSession({
          accessToken: res.accessToken,
          refreshToken: res.refreshToken,
          userId: res.user.id,
          deviceId: res.deviceId,
        });
        setAuthenticatedUser(res.user);
        return;
      }

      setStep('email');
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorBanner(apiErr.message || 'Invalid or expired WhatsApp OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestEmailOtp = async () => {
    setErrorBanner(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail.includes('@') || !trimmedEmail.includes('.')) {
      setErrorBanner('Enter a valid email address for account recovery and notifications.');
      return;
    }

    setLoading(true);
    try {
      await apiRequest(
        '/api/v1/auth/email-otp/request',
        {
          method: 'POST',
          body: JSON.stringify({
            verificationSessionId,
            email: trimmedEmail,
          }),
        },
        false
      );
      setStep('email_otp');
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorBanner(apiErr.message || 'SMTP email delivery is not configured on backend.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    setErrorBanner(null);
    if (emailOtp.trim().length !== 6) {
      setErrorBanner('Enter the 6-digit verification code sent to your email.');
      return;
    }

    setLoading(true);
    try {
      await apiRequest(
        '/api/v1/auth/email-otp/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            verificationSessionId,
            email: email.trim().toLowerCase(),
            otpCode: emailOtp.trim(),
          }),
        },
        false
      );
      setStep('profile');
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorBanner(apiErr.message || 'Email OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePickAvatar = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', 'Allow photo library access to choose a profile picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      setAvatarUri(result.assets[0].uri);
    }
  };

  const handleCompleteRegistration = async () => {
    setErrorBanner(null);
    if (!fullName.trim() || username.trim().length < 3) {
      setErrorBanner('Full name and a unique username (min 3 characters) are required.');
      return;
    }

    setLoading(true);
    try {
      const result = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        deviceId: string;
        user: UserProfile;
      }>(
        '/api/v1/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            verificationSessionId,
            phoneE164: normalizedPhone,
            email: email.trim().toLowerCase(),
            fullName: fullName.trim(),
            username: username.trim().toLowerCase(),
            bio: bio.trim(),
            avatarUri,
            devicePlatform: 'android',
          }),
        },
        false
      );

      await keystore.saveSession({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        userId: result.user.id,
        deviceId: result.deviceId,
      });
      setAuthenticatedUser(result.user);
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorBanner(apiErr.message || 'Could not complete registration.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.scrollContent, { backgroundColor: theme.colors.background }]}
    >
      <View style={styles.header}>
        <VoxaLogo size={56} />
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>VOXA</Text>
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
          Account Registration &amp; Verification
        </Text>
      </View>

      {!envConfig.isConfigured && (
        <View
          style={[
            styles.noticeBox,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.warning },
          ]}
        >
          <Text style={[styles.noticeTitle, { color: theme.colors.warning }]}>
            Backend Server Awaiting Configuration
          </Text>
          <Text style={[styles.noticeText, { color: theme.colors.textSecondary }]}>
            Set EXPO_PUBLIC_API_BASE_URL in .env to connect to your independent VOXA backend
            with Meta WhatsApp Cloud API credentials.
          </Text>
        </View>
      )}

      {errorBanner && (
        <View
          style={[
            styles.noticeBox,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.danger },
          ]}
        >
          <Text style={[styles.noticeText, { color: theme.colors.danger }]}>{errorBanner}</Text>
        </View>
      )}

      {step === 'phone' && (
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.stepLabel, { color: theme.colors.emerald }]}>Step 1 of 4 · WhatsApp Number</Text>
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
            Verify your WhatsApp mobile number
          </Text>
          <Text style={[styles.helperText, { color: theme.colors.textSecondary }]}>
            VOXA delivers a 6-digit verification code directly to your WhatsApp account via
            Meta WhatsApp Business Cloud API.
          </Text>

          <TouchableOpacity
            style={[styles.input, { borderColor: theme.colors.border, justifyContent: 'center' }]}
            onPress={() => setCountryIndex((prev) => (prev + 1) % COUNTRY_OPTIONS.length)}
          >
            <Text style={{ color: theme.colors.textPrimary }}>{selectedCountry.label}</Text>
          </TouchableOpacity>

          <TextInput
            value={rawPhone}
            onChangeText={setRawPhone}
            keyboardType="phone-pad"
            placeholder="Mobile phone number"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                backgroundColor: theme.colors.surfaceSecondary,
              },
            ]}
          />

          <TouchableOpacity
            disabled={loading}
            onPress={handleRequestWhatsAppOtp}
            style={[styles.primaryButton, { backgroundColor: theme.colors.emerald }]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Send WhatsApp OTP</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {step === 'whatsapp_otp' && (
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.stepLabel, { color: theme.colors.emerald }]}>Step 2 of 4 · WhatsApp Code</Text>
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
            Enter WhatsApp OTP sent to {normalizedPhone}
          </Text>
          <Text style={[styles.helperText, { color: theme.colors.textSecondary }]}>
            Code expires in 5 minutes. Single-use verification.
          </Text>

          <TextInput
            value={whatsappOtp}
            onChangeText={setWhatsappOtp}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="6-digit OTP"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                backgroundColor: theme.colors.surfaceSecondary,
                letterSpacing: 6,
                textAlign: 'center',
                fontSize: 20,
              },
            ]}
          />

          <TouchableOpacity
            disabled={loading}
            onPress={handleVerifyWhatsAppOtp}
            style={[styles.primaryButton, { backgroundColor: theme.colors.emerald }]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Verify Mobile Number</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            disabled={resendSeconds > 0 || loading}
            onPress={handleRequestWhatsAppOtp}
            style={styles.linkButton}
          >
            <Text style={{ color: resendSeconds > 0 ? theme.colors.textMuted : theme.colors.emerald }}>
              {resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : 'Resend WhatsApp OTP'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {step === 'email' && (
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.stepLabel, { color: theme.colors.emerald }]}>Step 3 of 4 · Email Verification</Text>
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
            Verify your recovery email address
          </Text>
          <Text style={[styles.helperText, { color: theme.colors.textSecondary }]}>
            Your email remains private by default and is used strictly for account recovery and
            security notifications.
          </Text>

          <TextInput
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="name@company.com"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                backgroundColor: theme.colors.surfaceSecondary,
              },
            ]}
          />

          <TouchableOpacity
            disabled={loading}
            onPress={handleRequestEmailOtp}
            style={[styles.primaryButton, { backgroundColor: theme.colors.emerald }]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Send Email Verification Code</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {step === 'email_otp' && (
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.stepLabel, { color: theme.colors.emerald }]}>Step 3 of 4 · Confirm Email</Text>
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
            Enter code sent to {email}
          </Text>

          <TextInput
            value={emailOtp}
            onChangeText={setEmailOtp}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="6-digit Email OTP"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                backgroundColor: theme.colors.surfaceSecondary,
                textAlign: 'center',
              },
            ]}
          />

          <TouchableOpacity
            disabled={loading}
            onPress={handleVerifyEmailOtp}
            style={[styles.primaryButton, { backgroundColor: theme.colors.emerald }]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Verify Email</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {step === 'profile' && (
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.stepLabel, { color: theme.colors.emerald }]}>Step 4 of 4 · Business Profile</Text>
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>Complete your profile</Text>

          <TouchableOpacity onPress={handlePickAvatar} style={styles.avatarPicker}>
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatarPreview} />
            ) : (
              <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>
                + Upload Optional Profile Photo
              </Text>
            )}
          </TouchableOpacity>

          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Full name"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                backgroundColor: theme.colors.surfaceSecondary,
              },
            ]}
          />

          <TextInput
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            placeholder="Unique username (e.g. s_hassan)"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                backgroundColor: theme.colors.surfaceSecondary,
              },
            ]}
          />

          <TextInput
            value={bio}
            onChangeText={setBio}
            placeholder="About / Bio (optional)"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                backgroundColor: theme.colors.surfaceSecondary,
              },
            ]}
          />

          <TouchableOpacity
            disabled={loading}
            onPress={handleCompleteRegistration}
            style={[styles.primaryButton, { backgroundColor: theme.colors.navy }]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Finish &amp; Open VOXA</Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    padding: 20,
    justifyContent: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginTop: 12,
  },
  subtitle: {
    fontSize: 14,
    marginTop: 4,
  },
  noticeBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  noticeTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  noticeText: {
    fontSize: 13,
    lineHeight: 19,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
  },
  stepLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  helperText: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 16,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    marginBottom: 12,
    fontSize: 15,
  },
  primaryButton: {
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  linkButton: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  avatarPicker: {
    height: 72,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  avatarPreview: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
});
