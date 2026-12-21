import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, type TextInput as NativeTextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AtSign, ChevronRight, Info, Link as LinkIcon, Mail, Pencil, Phone, Plus, Trash2, UserRound, X } from 'lucide-react-native';
import { BubbleInput as TextInput } from '@/components/BubbleInput';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/apiClient';
import { chooseProfilePhoto } from '@/services/profilePhoto';
import type { UserProfile } from '@/types/models';

type LinkEntry = { title: string; url: string };
type Field = 'fullName' | 'bio' | 'username' | 'links' | 'photo';
type ProfilePatch = Partial<Pick<UserProfile, 'fullName' | 'bio' | 'username' | 'avatarUrl' | 'links'>>;
const titles: Record<Field, string> = {
  fullName: 'Name', bio: 'About', username: 'Username', links: 'Links', photo: 'Profile photo',
};

export const ProfileScreen: React.FC = () => {
  const { theme: { colors } } = useAppTheme();
  const { user, refreshProfile } = useAuth();
  const [profile, setProfile] = useState(user);
  const [editor, setEditor] = useState<Field | null>(null);
  const [draft, setDraft] = useState('');
  const [draftLinks, setDraftLinks] = useState<LinkEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const savingRef = useRef(false);
  const fieldRef = useRef<NativeTextInput>(null);
  const busy = saving || picking;

  useEffect(() => { if (user) setProfile(user); }, [user]);

  function openEditor(field: Field) {
    if (busy) return;
    setDraft(field === 'fullName' ? profile?.fullName ?? '' : field === 'bio' ? profile?.bio ?? '' : profile?.username ?? '');
    setDraftLinks(profile?.links?.length ? profile.links.map(link => ({ ...link })) : [{ title: '', url: '' }]);
    setEditor(field);
  }

  function closeEditor() {
    if (busy) return;
    Keyboard.dismiss();
    setEditor(null);
  }

  async function savePatch(patch: ProfilePatch) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const result = await apiRequest<{updated:boolean;linksSaved?:boolean}>('/api/v1/profile/me', { method: 'PATCH', body: JSON.stringify(patch) });
      if (patch.links !== undefined && !result.linksSaved) throw new Error('The VOXA server needs its profile-links update before links can be saved.');
      setProfile(current => current ? { ...current, ...patch } : current);
      Keyboard.dismiss();
      setEditor(null);
      // The server has confirmed the save; refresh failure must not discard it locally.
      await refreshProfile().catch(() => {});
    } catch (error) {
      Alert.alert('Profile was not saved', (error as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function saveEditor() {
    if (editor === 'links') {
      const links = draftLinks.filter(link => link.title.trim() || link.url.trim()).map(link => ({
        title: link.title.trim(),
        url: /^(https?:\/\/)/i.test(link.url.trim()) ? link.url.trim() : 'https://' + link.url.trim(),
      }));
      if (links.some(link => !/^https?:\/\/[^\s/]+(?:[^\s]*)$/i.test(link.url) || link.url.length > 2048 || link.title.length > 60)) {
        Alert.alert('Check your links', 'Enter a valid website address for every link.');
        return;
      }
      await savePatch({ links });
      return;
    }
    const value = draft.trim();
    if (editor === 'fullName') {
      if (value.length < 2 || value.length > 120) { Alert.alert('Name', 'Enter a name between 2 and 120 characters.'); return; }
      await savePatch({ fullName: value });
    } else if (editor === 'bio') {
      await savePatch({ bio: value });
    } else if (editor === 'username') {
      const username = value.toLowerCase();
      if (!/^[a-z0-9_]{3,40}$/.test(username)) { Alert.alert('Username', 'Use 3–40 letters, numbers or underscores.'); return; }
      await savePatch({ username });
    }
  }

  async function changePhoto() {
    if (busy) return;
    setPicking(true);
    try {
      const photo = await chooseProfilePhoto();
      if (photo) await savePatch({ avatarUrl: photo });
    } catch (error) {
      Alert.alert('Profile photo', (error as Error).message);
    } finally { setPicking(false); }
  }

  const row = (label: string, value: string, Icon: typeof UserRound, action?: () => void) => {
    const content = <>
      <Icon size={21} color={colors.textSecondary} />
      <View style={styles.rowBody}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
        <Text selectable={!action} style={[styles.value, { color: colors.textPrimary }]}>{value}</Text>
      </View>
      {action && <Pencil size={17} color={colors.emerald} />}
    </>;
    return action
      ? <Pressable accessibilityRole="button" accessibilityLabel={'Edit ' + label.toLowerCase()} disabled={busy} onPress={action} style={styles.row}>{content}</Pressable>
      : <View style={styles.row}>{content}</View>;
  };

  return <View style={[styles.container, { backgroundColor: colors.surface }]}>
    <ScrollView contentContainerStyle={styles.body}>
      <View style={styles.photoArea}>
        <Pressable onPress={() => openEditor('photo')} disabled={busy} accessibilityRole="button" accessibilityLabel="Edit profile photo"
          style={[styles.avatar, { backgroundColor: colors.surfaceSecondary }]}>
          {profile?.avatarUrl ? <Image source={{ uri: profile.avatarUrl }} style={styles.photo} /> :
            <Text style={{ color: colors.emerald, fontSize: 48, fontWeight: '700' }}>{(profile?.fullName || 'V').slice(0, 1).toUpperCase()}</Text>}
        </Pressable>
        <Pressable onPress={() => openEditor('photo')} disabled={busy} accessibilityLabel="Profile photo options" style={styles.editPhoto}>
          <Text style={{ color: colors.emerald, fontWeight: '700' }}>Edit</Text>
        </Pressable>
      </View>
      {row('Name', profile?.fullName || 'Add your name', UserRound, () => openEditor('fullName'))}
      {row('About', profile?.bio || 'Add something about yourself', Info, () => openEditor('bio'))}
      {row('Phone', profile?.phoneE164 || 'Not set', Phone)}
      <View style={styles.linksRow}>
        <LinkIcon size={21} color={colors.textSecondary} />
        <View style={styles.rowBody}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>Links</Text>
          {(profile?.links ?? []).map((link, index) => <Pressable key={index} accessibilityRole="link" accessibilityLabel={'Open ' + (link.title || link.url)}
            style={styles.link} onPress={() => {
              if (!/^https?:\/\//i.test(link.url)) return;
              void Linking.openURL(link.url).catch(() => Alert.alert('Could not open link', 'No browser is available for this link.'));
            }}>
            <Text style={{ color: colors.emerald }}>{link.title || link.url}</Text>
          </Pressable>)}
          <Pressable onPress={() => openEditor('links')} disabled={busy} accessibilityLabel="Edit links" style={styles.link}>
            <Text style={{ color: colors.emerald }}>{profile?.links?.length ? 'Edit links' : 'Add links'}</Text>
          </Pressable>
        </View>
        <ChevronRight size={17} color={colors.textMuted} />
      </View>
      <Text style={[styles.sectionTitle, { color: colors.textSecondary, borderTopColor: colors.border }]}>Account information</Text>
      {row('Username', '@' + (profile?.username || ''), AtSign, () => openEditor('username'))}
      {row('Recovery email · private', profile?.email || 'Not set', Mail)}
    </ScrollView>
    <Modal visible={editor !== null} transparent animationType="slide" onRequestClose={closeEditor}
      onShow={() => { if (editor && editor !== 'photo' && editor !== 'links') requestAnimationFrame(() => fieldRef.current?.focus()); }}>
      <SafeAreaView style={styles.modalArea} edges={['top', 'bottom', 'left', 'right']}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalLayout}>
          <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{editor ? titles[editor] : ''}</Text>
              <Pressable onPress={closeEditor} disabled={busy} accessibilityLabel="Cancel profile edit" style={styles.iconButton}><X size={23} color={colors.textPrimary} /></Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetBody}>
              {editor === 'photo' ? <>
                <Pressable accessibilityRole="button" accessibilityLabel="Choose profile photo" disabled={busy} onPress={changePhoto} style={styles.photoOption}>
                  <Pencil size={21} color={colors.emerald}/><Text style={{color:colors.textPrimary}}>Choose photo</Text>
                </Pressable>
                {profile?.avatarUrl && <Pressable accessibilityRole="button" accessibilityLabel="Remove profile photo" disabled={busy} onPress={() => void savePatch({avatarUrl:null})} style={styles.photoOption}>
                  <Trash2 size={21} color={colors.danger}/><Text style={{color:colors.danger}}>Remove photo</Text>
                </Pressable>}
              </> : editor === 'links' ? <>
                {draftLinks.map((link,index)=><View key={index} style={[styles.linkEditor,{borderColor:colors.border}]}>
                  <TextInput value={link.title} onChangeText={title=>setDraftLinks(current=>current.map((item,i)=>i===index?{...item,title}:item))}
                    placeholder="Title (optional)" accessibilityLabel={'Link '+(index+1)+' title'} maxLength={60} editable={!busy}/>
                  <TextInput value={link.url} onChangeText={url=>setDraftLinks(current=>current.map((item,i)=>i===index?{...item,url}:item))}
                    placeholder="https://example.com" accessibilityLabel={'Link '+(index+1)+' URL'} keyboardType="url" autoCapitalize="none"
                    autoCorrect={false} maxLength={2048} editable={!busy}/>
                  <Pressable onPress={()=>setDraftLinks(current=>current.filter((_,i)=>i!==index))} disabled={busy}
                    accessibilityLabel={'Remove link '+(index+1)} style={styles.removeLink}><Trash2 size={17} color={colors.danger}/><Text style={{color:colors.danger}}>Remove</Text></Pressable>
                </View>)}
                {draftLinks.length<5&&<Pressable disabled={busy} onPress={()=>setDraftLinks(current=>[...current,{title:'',url:''}])} accessibilityLabel="Add another link" style={styles.photoOption}>
                  <Plus color={colors.emerald} size={20}/><Text style={{color:colors.emerald}}>Add link</Text>
                </Pressable>}
              </> : editor && <TextInput ref={fieldRef} accessibilityLabel={titles[editor]+' field'} value={draft} onChangeText={setDraft}
                autoFocus editable={!busy} multiline={editor==='bio'} maxLength={editor==='bio'?500:editor==='fullName'?120:40}
                autoCapitalize={editor==='username'?'none':'sentences'} autoCorrect={editor!=='username'}
                style={editor==='bio'?{minHeight:110,textAlignVertical:'top'}:undefined}/>}
            </ScrollView>
            {editor !== 'photo' && <Pressable onPress={()=>void saveEditor()} disabled={busy} accessibilityLabel="Save profile field"
              style={[styles.saveButton,{backgroundColor:colors.emerald,opacity:busy?0.6:1}]}>
              {saving?<ActivityIndicator color="#FFFFFF"/>:<Text style={{color:'#FFFFFF',fontWeight:'700'}}>Save</Text>}
            </Pressable>}
            {editor==='photo'&&busy&&<ActivityIndicator color={colors.emerald} style={{marginBottom:16}}/>}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  </View>;
};

const styles=StyleSheet.create({
  container:{flex:1},
  body:{flexGrow:1,paddingHorizontal:22,paddingBottom:28},
  photoArea:{alignItems:'center',paddingTop:25,paddingBottom:16},
  avatar:{width:142,height:142,borderRadius:71,alignItems:'center',justifyContent:'center',overflow:'hidden'},
  photo:{width:'100%',height:'100%'},
  editPhoto:{minHeight:46,minWidth:70,alignItems:'center',justifyContent:'center',marginTop:6},
  row:{minHeight:82,flexDirection:'row',alignItems:'center',gap:20,paddingVertical:15},
  rowBody:{flex:1,gap:6},
  label:{fontSize:13},
  value:{fontSize:16,lineHeight:23},
  linksRow:{minHeight:82,flexDirection:'row',alignItems:'flex-start',gap:20,paddingTop:20,paddingBottom:12},
  link:{minHeight:34,justifyContent:'center'},
  sectionTitle:{fontSize:12,fontWeight:'700',paddingTop:22,marginTop:24,borderTopWidth:StyleSheet.hairlineWidth},
  modalArea:{flex:1,backgroundColor:'rgba(0,0,0,0.28)'},
  modalLayout:{flex:1,justifyContent:'flex-end'},
  sheet:{borderTopLeftRadius:26,borderTopRightRadius:26,paddingHorizontal:20,paddingTop:8,paddingBottom:16,maxHeight:'88%'},
  sheetHeader:{minHeight:54,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  sheetTitle:{fontSize:20,fontWeight:'700'},
  sheetBody:{paddingBottom:12,gap:12},
  iconButton:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  saveButton:{minHeight:46,borderRadius:23,alignItems:'center',justifyContent:'center',marginTop:8},
  photoOption:{minHeight:52,flexDirection:'row',gap:14,alignItems:'center'},
  linkEditor:{borderWidth:StyleSheet.hairlineWidth,borderRadius:18,padding:12,gap:10},
  removeLink:{minHeight:40,flexDirection:'row',alignItems:'center',gap:8,alignSelf:'flex-end'},
});
