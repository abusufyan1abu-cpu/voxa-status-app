import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Modal, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Bell, ChevronRight, CopyPlus, Download, Image as ImageIcon, Info, Lock, LogOut, MoreHorizontal, Palette, Search, Share2, ShieldCheck, Timer, Trash2, UserPlus, Users } from 'lucide-react-native';
import { BubbleInput } from '@/components/BubbleInput';
import { SharedContent } from '@/components/SharedContent';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/apiClient';
import { chooseProfilePhoto } from '@/services/profilePhoto';
import { chooseChatWallpaper, loadChatPreferences, saveChatPreferences, type ChatPreferences } from '@/services/chatPreferences';
import { promptBiometricUnlock } from '@/services/biometricLock';
import { exportChat } from '@/services/chatExport';
import { localDb } from '@/storage/sqlite';
import type { Conversation, GroupMember, SyncedContact } from '@/types/models';

type GroupInfo = {
  name:string;description:string;avatar_url?:string|null;created_at?:string;
  role:'owner'|'admin'|'member';only_admins_can_send:boolean;only_admins_edit_info:boolean;only_admins_add_members:boolean;
};
type GroupEvent={id:string;type:string;createdAt:string;actorName?:string;targetName?:string};
type Props={
  route:{params:{conversation:Conversation}};
  navigation:{
    pop:(count?:number)=>void;
    navigate:(screen:string,params?:Record<string,unknown>)=>void;
    popTo?:(screen:string,params?:Record<string,unknown>)=>void;
    setOptions?:(options:Record<string,unknown>)=>void;
  };
};
export function GroupInfoScreen({route,navigation}:Props){
  const {conversation}=route.params;
  const {theme:{colors}}=useAppTheme();
  const {user}=useAuth();
  const [group,setGroup]=useState<GroupInfo>();
  const [members,setMembers]=useState<GroupMember[]>([]);
  const [contacts,setContacts]=useState<SyncedContact[]>([]);
  const [tab,setTab]=useState<'Members'|'Media'|'Settings'>('Members');
  const [query,setQuery]=useState('');
  const [adding,setAdding]=useState(false);
  const [events,setEvents]=useState<GroupEvent[]|null>(null);
  const [themeOpen,setThemeOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const [preferences,setPreferences]=useState<ChatPreferences>({locked:false,pattern:'plain'});
  const [timer,setTimer]=useState<number|null>(conversation.disappearingTtlSeconds??null);
  const [error,setError]=useState('');
  const path='/api/v1/groups/'+conversation.groupId;
  const isAdmin=group?.role==='owner'||group?.role==='admin';
  const editable=Boolean(group&&(isAdmin||!group.only_admins_edit_info));
  const canAdd=Boolean(group&&(isAdmin||!group.only_admins_add_members));
  const title=group?.name??conversation.title;

  const load=useCallback(async()=>{
    const [info,list]=await Promise.all([
      apiRequest<{group:GroupInfo}>(path),
      apiRequest<{members:GroupMember[]}>(path+'/members'),
    ]);
    setGroup(info.group);setMembers(list.members);setError('');
    navigation.setOptions?.({title:info.group.name});
    await localDb.upsertConversations([{...conversation,title:info.group.name,avatarUrl:info.group.avatar_url,
      onlyAdminsCanSend:info.group.only_admins_can_send,memberCount:list.members.length}]);
  },[path,conversation,navigation]);
  useFocusEffect(useCallback(()=>{
    void load().catch(err=>setError(err.message));
    void loadChatPreferences(conversation.id).then(setPreferences).catch(()=>{});
  },[load,conversation.id]));

  async function change(suffix:string,method='POST',body?:unknown){
    if(busyRef.current)return false;
    busyRef.current=true;setBusy(true);
    try{
      await apiRequest(path+suffix,{method,body:body===undefined?undefined:JSON.stringify(body)});
      await load();return true;
    }catch(err){Alert.alert('Group',(err as Error).message);return false;}
    finally{busyRef.current=false;setBusy(false);}
  }
  async function save(){
    if(!group)return;
    await change('','PATCH',{name:group.name.trim(),description:group.description,
      ...(isAdmin?{onlyAdminsCanSend:group.only_admins_can_send,onlyAdminsEditInfo:group.only_admins_edit_info,onlyAdminsAddMembers:group.only_admins_add_members}:{}),
    });
  }
  async function openContacts(){
    try{
      const result=await apiRequest<{contacts:SyncedContact[]}>('/api/v1/contacts');
      setContacts(result.contacts.filter(contact=>contact.registeredUserId&&!contact.isBlocked&&
        !members.some(member=>member.userId===contact.registeredUserId)));
      setAdding(true);
    }catch(err){Alert.alert('Add members',(err as Error).message);}
  }
  async function showEvents(){
    try{setEvents((await apiRequest<{events:GroupEvent[]}>(path+'/events')).events);}
    catch(err){Alert.alert('Member changes',(err as Error).message);}
  }
  function memberOptions(member:GroupMember){
    if(!isAdmin||member.role==='owner'||member.userId===user?.id){
      Alert.alert(member.fullName,'@'+member.username+' · '+(member.role==='member'?'Member':member.role==='owner'?'Owner':'Admin'));return;
    }
    Alert.alert(member.fullName,undefined,[
      {text:member.role==='admin'?'Remove admin role':'Make admin',onPress:()=>void change('/admins/'+member.userId,member.role==='admin'?'DELETE':'POST')},
      {text:'Remove member',style:'destructive',onPress:()=>Alert.alert('Remove member','Remove '+member.fullName+' from this group?',[
        {text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>void change('/members/'+member.userId,'DELETE')},
      ])},
      {text:'Cancel',style:'cancel'},
    ]);
  }
  async function toggleLock(value:boolean){
    try{
      if(!await promptBiometricUnlock('Confirm group chat lock change'))return;
      setPreferences(await saveChatPreferences(conversation.id,{locked:value}));
    }catch(err){Alert.alert('Chat lock',(err as Error).message);}
  }
  function chooseTimer(){
    if(!editable)return;
    Alert.alert('Disappearing messages','New messages will expire after the selected period.',[
      ...([{label:'Off',seconds:0},{label:'24 hours',seconds:86400},{label:'7 days',seconds:604800},{label:'30 days',seconds:2592000}]).map(option=>({
        text:option.label,onPress:async()=>{
          try{
            await apiRequest('/api/v1/conversations/'+conversation.id+'/timer',{method:'PUT',body:JSON.stringify({seconds:option.seconds})});
            setTimer(option.seconds||null);
            await localDb.upsertConversations([{...conversation,title,avatarUrl:group?.avatar_url,disappearingTtlSeconds:option.seconds||null}]);
          }catch(err){Alert.alert('Message timer',(err as Error).message);}
        },
      })),{text:'Cancel',style:'cancel'},
    ]);
  }
  function leave(remove=false){
    Alert.alert(remove?'Delete group':'Leave group',remove?'Delete this group for all members?':'Leave this group? Admin ownership transfers to another member when needed.',[
      {text:'Cancel',style:'cancel'},{text:remove?'Delete':'Leave',style:'destructive',onPress:async()=>{
        try{await apiRequest(path+(remove?'':'/exit'),{method:remove?'DELETE':'POST',body:remove?JSON.stringify({confirmDelete:true}):undefined});navigation.pop(2);}
        catch(err){Alert.alert('Group',(err as Error).message);}
      }},
    ]);
  }
  async function exportHistory(){
    try{if(await exportChat(conversation.id,title))Alert.alert('Chat exported','The text file was saved. View Once media is excluded.');}
    catch(err){Alert.alert('Export chat',(err as Error).message);}
  }
  async function applyPattern(pattern:ChatPreferences['pattern']){
    try{setPreferences(await saveChatPreferences(conversation.id,{pattern,wallpaper:undefined}));}
    catch(err){Alert.alert('Chat theme',(err as Error).message);}
  }
  const button=(label:string,onPress:()=>void,danger=false)=><Pressable key={label} onPress={onPress} disabled={busy}
    accessibilityRole="button" accessibilityLabel={label} style={styles.option}>
    <Text style={{color:danger?colors.danger:colors.emerald,fontWeight:'600'}}>{label}</Text>
  </Pressable>;
  const row=(label:string,value:string,Icon:typeof Palette,onPress:()=>void,disabled=false)=><Pressable onPress={onPress}
    accessibilityRole="button" accessibilityLabel={label} disabled={busy||disabled} style={styles.settingRow}>
    <Icon color={colors.textSecondary} size={22}/><Text style={{flex:1,color:colors.textPrimary,fontSize:15}}>{label}</Text>
    <Text style={{color:colors.textMuted,fontSize:12}}>{value}</Text><ChevronRight color={colors.textMuted} size={17}/>
  </Pressable>;
  const card={backgroundColor:colors.surface,borderColor:colors.border};
  return <ScrollView stickyHeaderIndices={[1]} keyboardShouldPersistTaps="handled" style={{flex:1,backgroundColor:colors.background}} contentContainerStyle={styles.body}>
    <View style={styles.hero}>
      <Pressable accessibilityLabel="Group actions" style={styles.more} onPress={()=>Alert.alert(title,undefined,[
        ...(editable?[{text:'Edit group information',onPress:()=>setTab('Settings')}]:[]),
        {text:'Export chat',onPress:()=>void exportHistory()},{text:'Cancel',style:'cancel'},
      ])}><MoreHorizontal color={colors.textPrimary} size={25}/></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={editable?'Change group photo':'Group photo'} disabled={!editable||busy} onPress={async()=>{
        try{const photo=await chooseProfilePhoto();if(photo)await change('','PATCH',{avatarUrl:photo});}
        catch(err){Alert.alert('Group photo',(err as Error).message);}
      }} style={[styles.avatar,{backgroundColor:colors.surfaceSecondary}]}>
        {group?.avatar_url?<Image source={{uri:group.avatar_url}} style={styles.avatar}/>:<Users size={57} color={colors.emerald}/>}
      </Pressable>
      <Pressable accessibilityLabel="Edit group name" disabled={!editable} onPress={()=>setTab('Settings')}><Text style={[styles.title,{color:colors.textPrimary}]}>{title}</Text></Pressable>
      <Text style={{color:colors.textSecondary}}>Group · {members.length} members</Text>
      <Pressable accessibilityLabel="Edit group description" disabled={!editable} onPress={()=>setTab('Settings')} style={styles.description}>
        <Text style={{color:colors.emerald,textAlign:'center'}}>{group?.description||'Add group description'}</Text>
      </Pressable>
      <View style={styles.quickActions}>
        {canAdd&&<Pressable onPress={()=>void openContacts()} accessibilityLabel="Add members" style={[styles.quick,card]}><UserPlus color={colors.emerald} size={24}/><Text style={{color:colors.textPrimary}}>Add members</Text></Pressable>}
        <Pressable accessibilityLabel="Search group chat" style={[styles.quick,card]} onPress={()=>{
          const params={conversation:{...conversation,title,avatarUrl:group?.avatar_url},action:'search'};
          if(navigation.popTo)navigation.popTo('GroupChat',params);else navigation.navigate('GroupChat',params);
        }}><Search color={colors.textPrimary} size={24}/><Text style={{color:colors.textPrimary}}>Search</Text></Pressable>
        <Pressable accessibilityLabel="Share group information" style={[styles.quick,card]} onPress={()=>void Share.share({title,message:title+(group?.description?'\n'+group.description:'')}).catch(()=>{})}>
          <Share2 color={colors.textPrimary} size={23}/><Text style={{color:colors.textPrimary}}>Share info</Text>
        </Pressable>
      </View>
      {error?<View><Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>{button('Retry group information',()=>void load().catch(err=>setError(err.message)))}</View>:!group?<ActivityIndicator color={colors.emerald}/>:null}
    </View>
    <View style={[styles.tabs,{backgroundColor:colors.background}]}>
      {(['Members','Media','Settings'] as const).map(label=><Pressable key={label} onPress={()=>setTab(label)} accessibilityRole="tab"
        accessibilityLabel={'Group '+label} accessibilityState={{selected:tab===label}}
        style={[styles.tab,tab===label&&{backgroundColor:colors.surface,borderColor:colors.border,borderWidth:StyleSheet.hairlineWidth}]}>
        <Text style={{color:tab===label?colors.textPrimary:colors.textSecondary,fontWeight:tab===label?'700':'500'}}>{label}</Text>
      </Pressable>)}
    </View>
    <View style={styles.section}>
      {tab==='Members'?<>
        <Text style={[styles.sectionTitle,{color:colors.textSecondary}]}>{members.length} members</Text>
        <BubbleInput accessibilityLabel="Search group members" value={query} onChangeText={setQuery} placeholder="Search members" style={{marginBottom:12}}/>
        <View style={[styles.card,card]}>
          {members.filter(member=>member.fullName.toLowerCase().includes(query.toLowerCase())||member.username.toLowerCase().includes(query.toLowerCase())).map(member=>
            <Pressable key={member.userId} onPress={()=>memberOptions(member)} disabled={busy} accessibilityLabel={'Group member '+member.fullName} style={[styles.member,{borderBottomColor:colors.border}]}>
              <View style={[styles.memberAvatar,{backgroundColor:colors.surfaceSecondary}]}>{member.avatarUrl?<Image source={{uri:member.avatarUrl}} style={styles.memberAvatar}/>:<Text style={{color:colors.emerald,fontSize:21}}>{member.fullName.slice(0,1)}</Text>}</View>
              <View style={{flex:1,gap:5}}><Text style={{color:colors.textPrimary,fontWeight:'600',fontSize:16}}>{member.userId===user?.id?'You':member.fullName}</Text><Text style={{color:colors.textSecondary,fontSize:12}}>@{member.username}</Text></View>
              {member.role!=='member'&&<Text style={{color:colors.textSecondary,fontSize:12}}>{member.role==='owner'?'Owner':'Admin'}</Text>}<ChevronRight size={17} color={colors.textMuted}/>
            </Pressable>)}
          {button('View member changes',()=>void showEvents())}
        </View>
      </>:tab==='Media'?<>
        <Text style={[styles.sectionTitle,{color:colors.textSecondary}]}>Media, links and documents</Text>
        <SharedContent conversationId={conversation.id} embedded/>
      </>:<>
        <Text style={[styles.sectionTitle,{color:colors.textSecondary}]}>Settings</Text>
        <View style={[styles.card,card]}>
          {row('Chat theme',preferences.wallpaper?'Custom photo':preferences.pattern,Palette,()=>setThemeOpen(true))}
          {row('Notifications','Android controls',Bell,()=>void Linking.openSettings())}
          {row('Disappearing messages',timer?timer/86400+' days':'Off',Timer,chooseTimer,!editable)}
          <View style={styles.settingRow}><Lock size={22} color={colors.textSecondary}/><View style={{flex:1,gap:5}}><Text style={{color:colors.textPrimary}}>Lock chat</Text><Text style={{color:colors.textSecondary,fontSize:12}}>Require device authentication on this device.</Text></View><Switch accessibilityLabel="Lock group chat" value={preferences.locked} disabled={busy} onValueChange={value=>void toggleLock(value)}/></View>
          {row('Encryption','',ShieldCheck,()=>Alert.alert('Private group messages','Private message content uses separate encrypted envelopes for group recipients. Device verification is available in individual chats.'))}
        </View>
        {group&&<View style={[styles.card,card]}>
          <Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>Group information</Text>
          <BubbleInput accessibilityLabel="Group name" value={group.name} onChangeText={name=>setGroup({...group,name})} maxLength={120} editable={editable&&!busy}/>
          <BubbleInput accessibilityLabel="Group description" value={group.description} onChangeText={description=>setGroup({...group,description})} maxLength={500} multiline editable={editable&&!busy}/>
          {isAdmin&&([['only_admins_can_send','Only admins can send messages'],['only_admins_edit_info','Only admins can edit group information'],['only_admins_add_members','Only admins can add members']] as const).map(([key,label])=>
            <View key={key} style={styles.settingRow}><Text style={{flex:1,color:colors.textPrimary}}>{label}</Text><Switch accessibilityLabel={label} value={group[key]} disabled={busy} onValueChange={value=>setGroup({...group,[key]:value})}/></View>)}
          {editable&&button(busy?'Saving…':'Save group information',()=>void save())}
        </View>}
        <View style={[styles.card,card]}>
          {row('Create a similar group','',CopyPlus,()=>navigation.navigate('CreateGroupDetails',{memberIds:members.filter(member=>member.userId!==user?.id).map(member=>member.userId)}))}
          {row('Export chat','Text file',Download,()=>void exportHistory())}
        </View>
      </>}
      <View style={[styles.card,card]}>
        {button('Leave group',()=>leave(),true)}
        {isAdmin&&button('Delete group for everyone',()=>leave(true),true)}
      </View>
      {group?.created_at&&<Text style={{color:colors.textMuted,fontSize:12}}>Created {new Date(group.created_at).toLocaleDateString()}.</Text>}
    </View>
    <Modal visible={adding} onRequestClose={()=>setAdding(false)} animationType="slide">
      <ScrollView contentContainerStyle={[styles.modal,{backgroundColor:colors.background}]}>
        {button('Back',()=>setAdding(false))}
        <Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>Add members</Text>
        {contacts.length?contacts.map(contact=>button(contact.savedName,async()=>{if(await change('/invite','POST',{targetUserId:contact.registeredUserId}))setAdding(false);})):
          <Text style={{color:colors.textSecondary}}>No additional saved VOXA contacts available.</Text>}
      </ScrollView>
    </Modal>
    <Modal visible={events!==null} onRequestClose={()=>setEvents(null)} animationType="slide">
      <ScrollView contentContainerStyle={[styles.modal,{backgroundColor:colors.background}]}>
        {button('Back',()=>setEvents(null))}<Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>Member changes</Text>
        {events?.length?events.map(event=><View key={event.id} style={[styles.card,card]}><Text style={{color:colors.textPrimary}}>{[event.actorName,event.type.replace(/_/g,' '),event.targetName].filter(Boolean).join(' · ')}</Text><Text style={{color:colors.textMuted,fontSize:12}}>{new Date(event.createdAt).toLocaleString()}</Text></View>):
          <Text style={{color:colors.textSecondary}}>No recorded changes yet.</Text>}
      </ScrollView>
    </Modal>
    <Modal visible={themeOpen} onRequestClose={()=>setThemeOpen(false)} animationType="slide">
      <ScrollView contentContainerStyle={[styles.modal,{backgroundColor:colors.background}]}>
        {button('Back',()=>setThemeOpen(false))}<Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>Chat theme</Text>
        {button('Choose wallpaper photo',async()=>{try{const photo=await chooseChatWallpaper(conversation.id);if(photo)setPreferences(await loadChatPreferences(conversation.id));}catch(err){Alert.alert('Wallpaper',(err as Error).message);}})}
        {(['plain','mint','dusk','paper'] as const).map(pattern=>button(pattern==='plain'?'Reset wallpaper':pattern,()=>void applyPattern(pattern)))}
      </ScrollView>
    </Modal>
  </ScrollView>;
}
const styles=StyleSheet.create({
  body:{paddingBottom:24},
  hero:{paddingHorizontal:18,paddingTop:24,alignItems:'center',gap:10},
  more:{position:'absolute',right:14,top:8,width:44,height:44,alignItems:'center',justifyContent:'center'},
  avatar:{width:126,height:126,borderRadius:63,alignItems:'center',justifyContent:'center'},
  title:{fontSize:25,fontWeight:'800',textAlign:'center',lineHeight:33,paddingHorizontal:12},
  description:{minHeight:42,justifyContent:'center'},
  quickActions:{flexDirection:'row',gap:10,width:'100%',marginTop:4,marginBottom:10},
  quick:{flex:1,minHeight:78,borderRadius:23,alignItems:'center',justifyContent:'center',gap:9},
  tabs:{flexDirection:'row',justifyContent:'center',gap:10,paddingVertical:14,zIndex:2},
  tab:{minHeight:40,paddingHorizontal:19,borderRadius:22,alignItems:'center',justifyContent:'center'},
  section:{paddingHorizontal:16,gap:14},
  sectionTitle:{fontSize:16,fontWeight:'700',marginBottom:10,marginTop:6},
  card:{borderRadius:22,paddingHorizontal:16,paddingVertical:5,gap:7},
  member:{minHeight:78,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:StyleSheet.hairlineWidth},
  memberAvatar:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center'},
  option:{minHeight:48,justifyContent:'center'},
  settingRow:{minHeight:66,flexDirection:'row',alignItems:'center',gap:12},
  modal:{flexGrow:1,padding:20,gap:12},
});
