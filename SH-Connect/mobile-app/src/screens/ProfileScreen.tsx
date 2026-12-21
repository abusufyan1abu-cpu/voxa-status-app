import React, { useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/apiClient';
import { chooseProfilePhoto } from '@/services/profilePhoto';

export const ProfileScreen: React.FC = () => {
  const { theme } = useAppTheme();
  const { user, refreshProfile } = useAuth();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [saving, setSaving] = useState(false);
  const [avatar, setAvatar] = useState<string | null | undefined>(undefined);
  const photo = avatar === undefined ? user?.avatarUrl : avatar;

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiRequest('/api/v1/profile/me', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: username.trim().toLowerCase(),
          bio: bio.trim(),
          avatarUrl: avatar,
        }),
      });
      await refreshProfile();
      Alert.alert('Profile Updated', 'Your VOXA profile changes were saved.');
    } catch (err) {
      Alert.alert('Update Failed', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.headerCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <View style={[styles.avatarCircle, { backgroundColor: theme.colors.navy }]}>
          {photo ? <Image source={{uri: photo}} style={styles.photo}/> : <Text style={styles.avatarInitial}>
            {(user?.fullName || 'S').slice(0, 1).toUpperCase()}
          </Text>}
        </View>
        <TouchableOpacity disabled={saving} onPress={async () => {
          try {
            const selected = await chooseProfilePhoto();
            if (selected) setAvatar(selected);
          } catch (error) { Alert.alert('Profile photo', (error as Error).message); }
        }} style={styles.photoAction}>
          <Text style={{color:theme.colors.emerald, fontWeight:'700'}}>{photo ? 'Change profile photo' : 'Add profile photo'}</Text>
        </TouchableOpacity>
        {photo && <TouchableOpacity disabled={saving} onPress={() => setAvatar(null)} style={styles.photoAction}>
          <Text style={{color:theme.colors.danger}}>Remove photo</Text>
        </TouchableOpacity>}
        <Text style={[styles.displayName, { color: theme.colors.textPrimary }]}>
          {user?.fullName || 'VOXA User'}
        </Text>
        <Text style={[styles.username, { color: theme.colors.emerald }]}>
          @{user?.username || 'username'}
        </Text>
        <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
          Contact number (unverified): {user?.phoneE164 || 'Not connected'}
        </Text>
        <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
          Private Recovery Email: {user?.email || 'Not set'} (Hidden from other users)
        </Text>
      </View>

      <View style={[styles.formCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>Display Name</Text>
        <TextInput
          value={fullName}
          onChangeText={setFullName}
          style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary }]}
        />

        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>Unique Username</Text>
        <TextInput
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary }]}
        />

        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>About / Bio</Text>
        <TextInput
          value={bio}
          onChangeText={setBio}
          style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary }]}
        />

        <TouchableOpacity
          disabled={saving}
          onPress={handleSave}
          style={[styles.saveBtn, { backgroundColor: theme.colors.emerald }]}
        >
          <Text style={styles.saveBtnText}>{saving ? 'Saving...' : 'Save Profile'}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 16 },
  headerCard: { alignItems: 'center', padding: 20, borderRadius: 14, borderWidth: 1, marginBottom: 14 },
  avatarCircle: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  photo: { width: 76, height: 76, borderRadius: 38 },
  photoAction: { minHeight: 40, justifyContent: 'center' },
  avatarInitial: { color: '#FFFFFF', fontSize: 30, fontWeight: '700' },
  displayName: { fontSize: 20, fontWeight: '700', marginTop: 12 },
  username: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  meta: { fontSize: 12, marginTop: 6 },
  formCard: { padding: 16, borderRadius: 14, borderWidth: 1 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: { height: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, marginBottom: 14 },
  saveBtn: { height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  saveBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
});
