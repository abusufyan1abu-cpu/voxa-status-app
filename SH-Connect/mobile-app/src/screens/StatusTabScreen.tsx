import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type TextInput as NativeTextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { ResizeMode, Video as Player } from 'expo-av';
import { ArrowLeft, Camera, ChevronDown, ImagePlus, Palette, Pencil, Plus, Send, Trash2, Type, Users, Video, X } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { envConfig } from '@/config/env';
import { apiRequest } from '@/services/apiClient';
import { keystore } from '@/storage/keystore';
import { loadStatusAudience, StatusAudience, StatusAudiencePicker, statusAudienceLabel } from '@/components/StatusAudiencePicker';
import { StatusItem } from '@/types/models';

type Composer = { type: 'text' } | { type: 'image' | 'video'; asset: ImagePicker.ImagePickerAsset };
const statusColors = ['#52697B', '#36675B', '#665480', '#8A4659', '#385D8A', '#3F454B'];

export const StatusTabScreen: React.FC = () => {
  const { theme } = useAppTheme();
  const { user } = useAuth();
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [composer, setComposer] = useState<Composer | null>(null);
  const [caption, setCaption] = useState('');
  const [audience, setAudience] = useState<StatusAudience | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [preview, setPreview] = useState<StatusItem | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [feedError, setFeedError] = useState('');
  const [audienceError, setAudienceError] = useState('');
  const [colorIndex, setColorIndex] = useState(0);
  const textRef = useRef<NativeTextInput>(null);
  const publishingRef = useRef(false);

  useEffect(() => {
    if (composer?.type !== 'text' || privacyOpen) return;
    const timer = setTimeout(() => textRef.current?.focus(), 180);
    return () => clearTimeout(timer);
  }, [composer?.type, privacyOpen]);

  const loadStatuses = useCallback(async () => {
    try {
      const result = await apiRequest<{statuses: StatusItem[]}>('/api/v1/status');
      setStatuses(result.statuses);
      setFeedError('');
    } catch (err) { setFeedError((err as Error).message); }
  }, []);

  const refreshAudience = useCallback(async () => {
    setAudience(null);
    setAudienceError('');
    try { setAudience(await loadStatusAudience()); }
    catch (err) { setAudienceError((err as Error).message); }
  }, []);

  useFocusEffect(useCallback(() => { void loadStatuses(); }, [loadStatuses]));
  useEffect(() => {
    if (!preview?.mediaUrl) return;
    let active = true;
    setToken(null);
    keystore.getAccessToken().then(value=>{ if (active) setToken(value); }).catch(()=>{});
    return () => { active=false; };
  }, [preview]);

  function startComposer(next: Composer) {
    setMenuOpen(false);
    setCaption('');
    setColorIndex(0);
    setComposer(next);
    void refreshAudience();
  }

  async function chooseMedia(type: 'image' | 'video', camera = false) {
    if (picking) return;
    Keyboard.dismiss();
    setMenuOpen(false);
    setPicking(true);
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        Alert.alert('Camera access', 'Allow camera access in Android settings to take a status photo.');
        return;
      }
      const picker = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await picker({
        mediaTypes:[type === 'image' ? 'images' : 'videos'],
        quality:1,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      if (asset.fileSize && asset.fileSize > 20 * 1024 * 1024) {
        Alert.alert('File too large', 'Choose a file up to 20 MB.');
        return;
      }
      startComposer({type,asset});
    } catch (err) { Alert.alert('Could not open media', (err as Error).message); }
    finally { setPicking(false); }
  }

  async function shareStatus() {
    if (!composer || !audience || publishingRef.current || (composer.type==='text' && !caption.trim())) return;
    if (audience.scope === 'only_with' && !audience.ids.length) return;
    publishingRef.current = true;
    setPublishing(true);
    const expectedAudience = JSON.stringify([audience.scope,[...audience.ids].sort()]);
    try {
      let body: string | FormData;
      if (composer.type === 'text') {
        body = JSON.stringify({ mediaType:'text', textContent:caption.trim(), backgroundColor:statusColors[colorIndex], expectedAudience });
      } else {
        const { asset, type } = composer;
        const form = new FormData();
        form.append('mediaType', type);
        form.append('textContent', caption.trim());
        form.append('expectedAudience', expectedAudience);
        form.append('file', { uri:asset.uri, name:asset.fileName || (type==='image'?'status.jpg':'status.mp4'),
          type:asset.mimeType || (type==='image'?'image/jpeg':'video/mp4') } as unknown as Blob);
        body = form;
      }
      await apiRequest('/api/v1/status', { method:'POST', body });
      setComposer(null);
      setCaption('');
      await loadStatuses();
    } catch (err) {
      Alert.alert('Status was not shared', (err as Error).message);
      if ((err as {status?:number}).status===409) await refreshAudience();
    } finally { publishingRef.current=false; setPublishing(false); }
  }

  async function deleteStatus(id: string) {
    try { await apiRequest(`/api/v1/status/${id}`, {method:'DELETE'}); await loadStatuses(); }
    catch (err) { Alert.alert('Delete failed', (err as Error).message); }
  }

  const { background, border, surface, emerald, textPrimary, textMuted, danger } = theme.colors;
  const ink = { color:textPrimary };
  const closed = () => { if (!publishingRef.current) { Keyboard.dismiss(); setComposer(null); setPrivacyOpen(false); } };
  const focusText = () => {
    if (composer?.type === 'text' && !privacyOpen) requestAnimationFrame(() => textRef.current?.focus());
  };
  const openPrivacy = () => { Keyboard.dismiss(); setPrivacyOpen(true); };
  const editorBackground = composer?.type === 'text' ? statusColors[colorIndex] : '#080B10';
  const mediaSource = preview && preview.mediaUrl === `/api/v1/status/${preview.id}/media` && token
    ? { uri:envConfig.apiBaseUrl+preview.mediaUrl, headers:{Authorization:`Bearer ${token}`} }
    : null;
  const cannotShare = !audience || publishing || (composer?.type==='text' && !caption.trim()) ||
    (audience.scope==='only_with' && !audience.ids.length);
  const friendUpdates=statuses.filter(item=>item.userId!==user?.id)
    .filter((item,index,items)=>items.findIndex(other=>other.userId===item.userId)===index);
  const myLatest=statuses.find(item=>item.userId===user?.id);
  const openStatus=(item:StatusItem)=>{
    setToken(null);setPreview(item);
    void apiRequest('/api/v1/status/'+item.id+'/view',{method:'POST'}).then(()=>{
      setStatuses(previous=>previous.map(status=>status.id===item.id?{...status,viewed:true}:status));
    }).catch(()=>{});
  };

  return <View style={[styles.container,{backgroundColor:background}]}>
    <View style={styles.header}>
      <Text style={[styles.heading,ink]}>Add Status</Text>
      <Pressable onPress={()=>setMenuOpen(open=>!open)} disabled={picking} accessibilityLabel="Status options"
        accessibilityRole="button" accessibilityState={{expanded:menuOpen}} style={[styles.icon,{backgroundColor:surface}]}>
        <Plus color={textPrimary} size={24}/>
      </Pressable>
    </View>
    <View style={styles.ownStatus}>
    <Pressable onPress={()=>setMenuOpen(open=>!open)} disabled={picking} accessibilityRole="button"
      accessibilityLabel="Add status" accessibilityState={{expanded:menuOpen}} style={styles.ownStatusMain}>
      <View style={[styles.statusAvatar,{backgroundColor:surface,borderColor:emerald}]}>
        {user?.avatarUrl?<Image source={{uri:user.avatarUrl}} style={styles.avatarImage}/>:
          <Text style={{color:emerald,fontSize:22,fontWeight:'700'}}>{user?.fullName?.slice(0,1)||'V'}</Text>}
        <View style={[styles.addBadge,{backgroundColor:emerald}]}><Plus size={15} color="#fff"/></View>
      </View>
      <View style={{flex:1,gap:4}}>
        <Text style={[styles.name,ink]}>Add Status</Text>
        <Text style={{color:textMuted}}>Current mood?</Text>
      </View>
    </Pressable>
      <Pressable onPress={()=>chooseMedia('image',true)} disabled={picking} accessibilityLabel="Take status photo"
        style={[styles.quickAction,{backgroundColor:surface}]}><Camera color={textPrimary} size={21}/></Pressable>
      <Pressable onPress={()=>startComposer({type:'text'})} disabled={picking} accessibilityLabel="Write text status"
        style={[styles.quickAction,{backgroundColor:surface}]}><Pencil color={textPrimary} size={21}/></Pressable>
    </View>
    {myLatest&&<View style={{flexDirection:'row',paddingHorizontal:18,alignItems:'center'}}>
      <Pressable onPress={()=>openStatus(myLatest)} style={{flex:1,minHeight:40,justifyContent:'center'}}>
        <Text style={{color:emerald}}>View my updates</Text>
      </Pressable>
      <Pressable onPress={()=>deleteStatus(myLatest.id)} accessibilityLabel="Delete my latest status"><Trash2 color={danger} size={18}/></Pressable>
    </View>}
    <Text style={{color:textMuted,fontSize:14,fontWeight:'600',paddingHorizontal:18,paddingTop:12}}>Recent Updates</Text>
    {menuOpen && <View style={[styles.menu,{backgroundColor:surface,borderColor:border}]}>
      <Pressable style={styles.menuItem} onPress={()=>startComposer({type:'text'})}><Type size={19} color={emerald} /><Text style={ink}>Text</Text></Pressable>
      <Pressable style={styles.menuItem} onPress={()=>chooseMedia('image')}><Camera size={19} color={emerald} /><Text style={ink}>Photo</Text></Pressable>
      <Pressable style={styles.menuItem} onPress={()=>chooseMedia('video')}><Video size={19} color={emerald}/><Text style={ink}>Video</Text></Pressable>
    </View>}
    <FlatList data={friendUpdates} keyExtractor={item=>item.id} contentContainerStyle={styles.feed}
      ListEmptyComponent={<Text style={[styles.empty,{color:textMuted}]}>{feedError || 'No status updates yet.'}</Text>}
      renderItem={({item})=><View style={[styles.card,{backgroundColor:surface,borderColor:border}]}>
        <Pressable style={{flex:1,flexDirection:'row',gap:12,alignItems:'center'}} onPress={()=>openStatus(item)}>
          <View style={[styles.statusAvatar,{borderColor:item.viewed?textMuted:emerald,backgroundColor:surface}]}>
            {item.authorAvatar?<Image source={{uri:item.authorAvatar}} style={styles.avatarImage}/>:
              <Text style={{color:emerald,fontSize:20,fontWeight:'700'}}>{item.authorName.slice(0,1)}</Text>}
          </View>
          <View style={styles.item}>
          <Text style={[styles.name,ink]}>{item.authorName}</Text>
          <Text style={{color:textMuted}}>{new Date(item.createdAt).toLocaleString()} · {item.viewCount} views</Text>
          {item.textContent ? <Text style={ink}>{item.textContent}</Text>:null}
          {item.mediaType!=='text' && <Text style={{color:emerald}}>{item.mediaType==='image'?'View photo':'View video'}</Text>}
          </View>
        </Pressable>
        {item.userId===user?.id && <Pressable onPress={()=>deleteStatus(item.id)} accessibilityLabel="Delete status"><Trash2 size={18} color={danger}/></Pressable>}
      </View>} />
    <Modal visible={Boolean(composer)} animationType="slide" onShow={focusText} onRequestClose={privacyOpen?()=>setPrivacyOpen(false):closed}>
      <SafeAreaView edges={['top','bottom','left','right']} style={[styles.container,{backgroundColor:privacyOpen?background:editorBackground}]}>
      {privacyOpen ? <StatusAudiencePicker onBack={()=>setPrivacyOpen(false)}
        onSaved={next=>{setAudience(next);setAudienceError('');setPrivacyOpen(false);}}/> :
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.container}>
          <View style={styles.editorHeader}>
            <Pressable onPress={closed} disabled={publishing} accessibilityLabel="Back" style={styles.editorTool}><X color="#FFFFFF" size={25}/></Pressable>
            {composer?.type==='text' ?
              <Pressable onPress={()=>setColorIndex(index=>(index+1)%statusColors.length)} disabled={publishing}
                accessibilityLabel="Change status background" style={styles.editorTool}><Palette color="#FFFFFF" size={23}/></Pressable> :
              <Pressable onPress={()=>chooseMedia(composer?.type==='video'?'video':'image')} disabled={publishing||picking}
                accessibilityLabel="Choose another status file" style={styles.editorTool}><ImagePlus color="#FFFFFF" size={23}/></Pressable>}
          </View>
          <View style={styles.editorStage}>
            {composer?.type==='image' && <Image style={styles.editorMedia} source={{uri:composer.asset.uri}} resizeMode="contain" accessibilityLabel="Status photo preview"/>}
            {composer?.type==='video' && <Player style={styles.editorMedia} source={{uri:composer.asset.uri}} useNativeControls resizeMode={ResizeMode.CONTAIN}/>}
            {composer?.type==='text' && <TextInput ref={textRef} style={[styles.statusText,{fontSize:caption.length>220?23:32}]} value={caption} onChangeText={setCaption}
              placeholder="Type a status" placeholderTextColor="#D5DEE5" selectionColor="#FFFFFF" cursorColor="#FFFFFF"
              accessibilityLabel="Status text" multiline maxLength={700} autoFocus editable={!publishing}/>}
          </View>
          <View style={[styles.footer,{backgroundColor:composer?.type==='text'?'rgba(0,0,0,0.18)':'#080B10'}]}>
            {composer?.type!=='text' && <TextInput style={styles.caption}
              value={caption} onChangeText={setCaption} placeholder="Add a caption…" placeholderTextColor="#C4CDD5"
              accessibilityLabel="Status caption" selectionColor="#FFFFFF" multiline maxLength={700} editable={!publishing}/>}
            {composer?.type==='text' && <View style={styles.editorModes}>
              {(['video','image','text'] as const).map(type=><Pressable key={type} disabled={publishing||picking}
                accessibilityRole="tab" accessibilityState={{selected:composer?.type===type}}
                accessibilityLabel={(type==='image'?'Photo':type==='video'?'Video':'Text')+' status mode'}
                onPress={()=>{if(type!=='text')void chooseMedia(type);}}
                style={[styles.mode,composer?.type===type&&styles.modeSelected]}>
                <Text style={{color:composer?.type===type?'#FFFFFF':'#B7C5CF',fontWeight:'700'}}>{type==='image'?'PHOTO':type.toUpperCase()}</Text>
              </Pressable>)}
            </View>}
            {audienceError ? <View style={styles.audienceError}>
              <Text accessibilityRole="alert" style={{color:'#FFD3D3',flex:1}}>{audienceError}</Text>
              <Pressable onPress={()=>void refreshAudience()} accessibilityLabel="Retry status audience"><Text style={{color:'#FFFFFF'}}>Retry</Text></Pressable>
            </View>:null}
            <View style={styles.actions}>
            <Pressable onPress={openPrivacy} disabled={publishing} style={styles.audience} accessibilityLabel="Choose status audience">
              <Users size={17} color="#C9F7E8"/><Text numberOfLines={2} style={styles.audienceText}>{audience ? 'Status ('+statusAudienceLabel(audience)+')':'Choose who can see'}</Text><ChevronDown size={16} color="#C9F7E8"/>
            </Pressable>
            <Pressable onPress={shareStatus} disabled={cannotShare} accessibilityLabel="Share status" accessibilityState={{disabled:cannotShare}}
              style={[styles.sendStatus,{opacity:cannotShare?0.45:1}]}>{publishing?<ActivityIndicator color="#FFFFFF"/>:<Send size={23} color="#FFFFFF"/>}</Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>}
      </SafeAreaView>
    </Modal>
    <Modal visible={Boolean(preview)} animationType="fade" onRequestClose={()=>setPreview(null)}>
      <View style={[styles.container,{backgroundColor:preview?.mediaType==='text'?(/^#[a-f0-9]{6}$/i.test(preview.backgroundColor??'')?preview.backgroundColor!:statusColors[0]):background}]}>
        <View style={styles.header}><Pressable onPress={()=>setPreview(null)} accessibilityLabel="Back"><ArrowLeft color={preview?.mediaType==='text'?'#FFFFFF':emerald}/></Pressable><Text style={[styles.heading,preview?.mediaType==='text'?{color:'#FFFFFF'}:ink]}>{preview?.authorName}</Text><View /></View>
        <ScrollView contentContainerStyle={styles.preview}>
          {mediaSource && preview?.mediaType==='image' && <Image source={mediaSource} style={styles.media} resizeMode="contain"/>}
          {mediaSource && preview?.mediaType==='video' && <Player source={mediaSource} style={styles.media} useNativeControls resizeMode={ResizeMode.CONTAIN}/>}
          {preview?.textContent ? <Text style={preview.mediaType==='text'?styles.viewedStatusText:ink}>{preview.textContent}</Text>:null}
        </ScrollView>
      </View>
    </Modal>
  </View>;
};

const styles=StyleSheet.create({
  container:{flex:1},
  header:{minHeight:62,paddingHorizontal:16,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  heading:{fontSize:23,fontWeight:'700'},
  icon:{width:42,height:42,borderRadius:21,alignItems:'center',justifyContent:'center'},
  menu:{position:'absolute',top:59,right:16,zIndex:10,elevation:6,borderWidth:1,borderRadius:12,minWidth:150,padding:6},
  ownStatus:{flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:18,paddingVertical:8},
  ownStatusMain:{flex:1,flexDirection:'row',alignItems:'center',gap:12},
  quickAction:{width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center'},
  statusAvatar:{width:56,height:56,borderRadius:28,borderWidth:2,alignItems:'center',justifyContent:'center'},
  avatarImage:{width:48,height:48,borderRadius:24},
  addBadge:{position:'absolute',right:-3,bottom:-3,width:23,height:23,borderRadius:12,alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'#fff'},
  menuItem:{minHeight:46,flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:13},
  feed:{padding:14},
  empty:{marginTop:40,textAlign:'center'},
  card:{borderWidth:1,borderRadius:12,marginBottom:10,padding:12,flexDirection:'row',alignItems:'center',gap:14},
  item:{flex:1,gap:5},
  name:{fontSize:16,fontWeight:'700'},
  preview:{flexGrow:1,padding:16,gap:14,justifyContent:'center'},
  media:{height:300,width:'100%'},
  editorHeader:{minHeight:64,paddingHorizontal:16,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  editorTool:{width:44,height:44,borderRadius:22,backgroundColor:'rgba(0,0,0,0.25)',justifyContent:'center',alignItems:'center'},
  editorStage:{flex:1,minHeight:0,justifyContent:'center'},
  editorMedia:{width:'100%',height:'100%'},
  statusText:{flex:1,marginHorizontal:20,minHeight:100,textAlign:'center',textAlignVertical:'center',fontWeight:'600',color:'#FFFFFF',backgroundColor:'transparent',borderWidth:0},
  viewedStatusText:{color:'#FFFFFF',fontSize:28,textAlign:'center',fontWeight:'600'},
  caption:{minHeight:46,maxHeight:110,borderWidth:1,borderColor:'#3A414B',backgroundColor:'#151A21',color:'#FFFFFF',borderRadius:24,paddingHorizontal:17,paddingVertical:11},
  footer:{padding:12,gap:10},
  editorModes:{flexDirection:'row',justifyContent:'center',gap:10},
  mode:{minHeight:36,paddingHorizontal:15,justifyContent:'center',borderRadius:18},
  modeSelected:{backgroundColor:'rgba(255,255,255,0.15)'},
  audienceError:{flexDirection:'row',alignItems:'center',gap:12},
  actions:{flexDirection:'row',alignItems:'center',gap:12},
  audience:{flex:1,flexDirection:'row',alignItems:'center',gap:8,minHeight:44,borderRadius:24,paddingHorizontal:13,paddingVertical:8,backgroundColor:'#164B40'},
  audienceText:{color:'#D5F9ED',flex:1,fontSize:13,fontWeight:'600'},
  sendStatus:{width:50,height:50,borderRadius:25,alignItems:'center',justifyContent:'center',backgroundColor:'#087462'},
});
