import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';

interface Props {
  navigation: {
    goBack: () => void;
  };
}

export const CreateGroupScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useAppTheme();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [onlyAdminsCanSend, setOnlyAdminsCanSend] = useState(false);

  const handleCreateGroup = async () => {
    if (!name.trim()) {
      Alert.alert('Group Name Required', 'Enter a group name.');
      return;
    }
    try {
      await apiRequest('/api/v1/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          onlyAdminsCanSend,
          memberIds: [],
        }),
      });
      navigation.goBack();
    } catch (err) {
      Alert.alert('Create Group', (err as Error).message);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>New Business Group</Text>
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
          Supports up to 1,000 members per group enforced on the backend server.
        </Text>

        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Group name"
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
          value={description}
          onChangeText={setDescription}
          placeholder="Group description (optional)"
          placeholderTextColor={theme.colors.textMuted}
          multiline
          style={[
            styles.textarea,
            {
              borderColor: theme.colors.border,
              color: theme.colors.textPrimary,
              backgroundColor: theme.colors.surfaceSecondary,
            },
          ]}
        />

        <TouchableOpacity
          onPress={() => setOnlyAdminsCanSend((v) => !v)}
          style={[styles.toggleRow, { borderColor: theme.colors.border }]}
        >
          <Text style={{ color: theme.colors.textPrimary, fontWeight: '600' }}>
            Only administrators can send messages
          </Text>
          <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>
            {onlyAdminsCanSend ? 'ON' : 'OFF'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleCreateGroup}
          style={[styles.button, { backgroundColor: theme.colors.emerald }]}
        >
          <Text style={styles.buttonText}>Create Group</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 16 },
  card: { padding: 18, borderRadius: 14, borderWidth: 1 },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  subtitle: { fontSize: 13, lineHeight: 19, marginBottom: 16 },
  input: { height: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, marginBottom: 12 },
  textarea: { minHeight: 84, borderWidth: 1, borderRadius: 10, padding: 14, marginBottom: 12, textAlignVertical: 'top' },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    marginBottom: 16,
  },
  button: { height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
