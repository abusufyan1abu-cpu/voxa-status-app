import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  Modal,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { chooseProfilePhoto } from '@/services/profilePhoto';
import { CountryCode, getCountries, getCountryCallingCode } from 'libphonenumber-js';
import { VoxaLogo } from '@/components/VoxaLogo';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { envConfig } from '@/config/env';
import { apiRequest, ApiError, normalizePhoneE164 } from '@/services/apiClient';
import { keystore } from '@/storage/keystore';
import { UserProfile } from '@/types/models';

type RegistrationStep = 'email' | 'email_otp' | 'profile';

// Keep registration available for every country supported by libphonenumber-js.
// The dial code is generated from the library so it stays aligned with E.164 validation.
const names = (() => {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }); }
  catch { return undefined; }
})();
const COUNTRY_OPTIONS: Array<{ code: CountryCode; dial: string; label: string }> = getCountries()
  .map((code) => ({
    code,
    dial: `+${getCountryCallingCode(code)}`,
    label: `${names?.of(code) || code} · ${code} (+${getCountryCallingCode(code)})`,
  }))
  .sort((a, b) => a.label.localeCompare(b.label));

export const RegistrationScreen: React.FC = () => {
  const { theme } = useAppTheme();
  const { setAuthenticatedUser } = useAuth();

  const [step, setStep] = useState<RegistrationStep>('email');
  const [countryIndex, setCountryIndex] = useState(() => COUNTRY_OPTIONS.findIndex(c => c.code === 'AE'));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [rawPhone, setRawPhone] = useState('');
  const [verificationSessionId, setVerificationSessionId] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);

  const [email, setEmail] = useState('');
  const [showSecurity, setShowSecurity] = useState(false);
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [emailOtp, setEmailOtp] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUri, setAvatarUri] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useEffect(() => {
    if (step === 'email') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!loading) {
        setStep('email');
        setPassword('');
        setPin('');
        setShowSecurity(false);
        setErrorBanner(null);
      }
      return true;
    });
    return () => subscription.remove();
  }, [step, loading]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = setInterval(() => {
      setResendSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendSeconds]);

  const selectedCountry = COUNTRY_OPTIONS[countryIndex];

  const handleRequestEmailOtp = async () => {
    setErrorBanner(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail.includes('@') || !trimmedEmail.includes('.')) {
      setErrorBanner('Enter a valid email address to sign in.');
      return;
    }

    setLoading(true);
    try {
      const result = await apiRequest<{verificationSessionId: string}>(
        '/api/v1/auth/email-otp/request',
        {
          method: 'POST',
          body: JSON.stringify({
            email: trimmedEmail,
          }),
        },
        false
      );
      if (!result.verificationSessionId) throw new Error('The server is being updated. Please retry shortly.');
      setVerificationSessionId(result.verificationSessionId);
      setEmail(trimmedEmail);
      setEmailOtp('');
      setResendSeconds(60);
      setStep('email_otp');
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorBanner(apiErr.message || 'Could not send an email code. Try again shortly.');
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
      const result = await apiRequest<
        | { existingAccount: true; accessToken: string; refreshToken: string; deviceId: string; user: UserProfile }
        | { existingAccount: false; verificationSessionId: string }
      >(
        '/api/v1/auth/email-otp/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            verificationSessionId,
            email: email.trim().toLowerCase(),
            otpCode: emailOtp.trim(),
            password: showSecurity && password ? password : undefined,
            twoStepPin: showSecurity && pin ? pin : undefined,
          }),
        },
        false
      );
      if (result.existingAccount) {
        await keystore.saveSession({
          accessToken: result.accessToken, refreshToken: result.refreshToken,
          userId: result.user.id, deviceId: result.deviceId,
        });
        setAuthenticatedUser(result.user);
        return;
      }
      if (!result.verificationSessionId) throw new Error('Please update the server and request a fresh code.');
      setVerificationSessionId(result.verificationSessionId);
      setPassword('');
      setPin('');
      setStep('profile');
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.code === 'EXTRA_SECURITY') {
        setShowSecurity(true);
        setEmailOtp('');
      }
      setErrorBanner(apiErr.message || 'Email OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePickAvatar = async () => {
    try {
      const selected = await chooseProfilePhoto();
      if (selected) setAvatarUri(selected);
    } catch (error) { Alert.alert('Profile photo', (error as Error).message); }
  };

  const handleCompleteRegistration = async () => {
    setErrorBanner(null);
    const normalizedPhone = normalizePhoneE164(rawPhone, selectedCountry.code);
    if (!normalizedPhone) {
      setErrorBanner('Enter a valid phone number and check your country code.');
      return;
    }
    if (fullName.trim().length < 2 || !/^[a-z0-9_]{3,40}$/i.test(username.trim())) {
      setErrorBanner('Enter your full name and a username of 3–40 letters, numbers or underscores.');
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
            avatarUrl: avatarUri ?? undefined,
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
    <ScrollView keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.scrollContent, { backgroundColor: theme.colors.background }]}
    >
      <View style={styles.header}>
        <VoxaLogo size={56} />
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>VOXA</Text>
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
          Sign in or create an account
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
            The VOXA server address is missing.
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

      {step === 'email' && (
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.stepLabel, { color: theme.colors.emerald }]}>Step 1 of 3 · Email</Text>
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
            Enter your email address
          </Text>
          <Text style={[styles.helperText, { color: theme.colors.textSecondary }]}>
            We’ll email you a six-digit code. If you already have an account, the code signs you in.
          </Text>

          <TextInput
            value={email}
            editable={!loading}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="name@example.com"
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
          <Text style={[styles.stepLabel, { color: theme.colors.emerald }]}>Step 2 of 3 · Confirm Email</Text>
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

          <TouchableOpacity onPress={() => setShowSecurity(!showSecurity)} style={styles.linkButton}>
            <Text style={{color: theme.colors.emerald}}>{showSecurity ? 'Hide extra security' : 'Have a VOXA password or PIN?'}</Text>
          </TouchableOpacity>
          {showSecurity && <>
            <TextInput secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="VOXA password, if enabled"
              value={password} onChangeText={setPassword} placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, {color: theme.colors.textPrimary, borderColor: theme.colors.border}]}/>
            <TextInput secureTextEntry keyboardType="number-pad" maxLength={6} placeholder="Two-step PIN, if enabled"
              value={pin} onChangeText={setPin} placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, {color: theme.colors.textPrimary, borderColor: theme.colors.border}]}/>
          </>}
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
          <TouchableOpacity disabled={loading || resendSeconds > 0} onPress={handleRequestEmailOtp} style={styles.linkButton}>
            <Text style={{color: theme.colors.emerald}}>{resendSeconds > 0 ? 'Resend in ' + resendSeconds + 's' : 'Send a new code'}</Text>
          </TouchableOpacity>
          <TouchableOpacity disabled={loading} onPress={() => { setStep('email'); setPassword(''); setPin(''); setShowSecurity(false); setErrorBanner(null); }} style={styles.linkButton}>
            <Text style={{color: theme.colors.textSecondary}}>Change email</Text>
          </TouchableOpacity>
        </View>
      )}

      {step === 'profile' && (
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.stepLabel, { color: theme.colors.emerald }]}>Step 3 of 3 · Profile</Text>
          <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>Complete your profile</Text>
          <Text style={[styles.helperText, {color: theme.colors.textSecondary}]}>
            Email verified. People who have your number can find your VOXA profile. Your phone number is not verified or used to sign in.
          </Text>
          <TouchableOpacity
            style={[styles.input, { borderColor: theme.colors.border, justifyContent: 'center' }]}
            onPress={() => { setSearch(""); setPickerOpen(true); }}
          >
            <Text style={{ color: theme.colors.textPrimary }}>{selectedCountry.label}  ▾</Text>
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


          <Modal visible={pickerOpen} onRequestClose={() => setPickerOpen(false)} animationType="slide">
            <View style={{flex: 1, padding: 20, paddingTop: 44, backgroundColor: theme.colors.surface}}>
              <TouchableOpacity style={styles.linkButton} onPress={() => setPickerOpen(false)}>
                <Text style={{color: theme.colors.emerald}}>Close country list</Text>
              </TouchableOpacity>
              <TextInput value={search} onChangeText={setSearch} placeholder="Country or dial code"
                placeholderTextColor={theme.colors.textMuted} style={[styles.input, {borderColor: theme.colors.border, color: theme.colors.textPrimary}]}/>
              <FlatList keyboardShouldPersistTaps="handled" keyExtractor={item => item.code}
                data={COUNTRY_OPTIONS.filter(c => c.label.toLowerCase().includes(search.trim().toLowerCase()))}
                renderItem={({item}) => (
                  <TouchableOpacity style={{paddingVertical: 14}} onPress={() => { setCountryIndex(COUNTRY_OPTIONS.indexOf(item)); setPickerOpen(false); }}>
                    <Text style={{fontSize: 16, color: theme.colors.textPrimary}}>{item.label}</Text>
                  </TouchableOpacity>
                )}/>
            </View>
          </Modal>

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
          <TouchableOpacity disabled={loading} style={styles.linkButton} onPress={() => {setStep('email'); setErrorBanner(null);}}>
            <Text style={{color: theme.colors.emerald}}>Start again with a new email code</Text>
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
