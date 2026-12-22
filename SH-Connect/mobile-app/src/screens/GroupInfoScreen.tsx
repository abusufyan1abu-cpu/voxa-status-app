import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Modal, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Bell, ChevronRight, CopyPlus, Download, Image as ImageIcon, Info, Lock, LogOut, MoreHorizontal, Palette, Phone, Search, Share2, ShieldCheck, Star, Timer, Trash2, UserPlus, Users } from 'lucide-react-native';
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
import {chatCacheBytes,clearChatCache,clearChatHistory,getChatOptions,readChatLabels,saveChatLabels,updateChatOptions,type ChatOptions} from '@/services/groupChatTools';
import {startGroupCall} from '@/services/groupCalls';
import type { ChatMessage,Conversation, GroupMember, SyncedContact } from '@/types/models';

type GroupInfo = {
  name:string;description:string;avatar_url?:string|null;created_at?:string;
  role:'owner'|'admin'|'member';only_admins_can_send:boolean;only_admins_edit_info:boolean;only_admins_add_members:boolean;
  restricted_chat:boolean;allow_calls:boolean;member_approval:boolean;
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
  const [options,setOptions]=useState<ChatOptions>({mutedUntil:null,saveToPhotos:'default',clearedBefore:null,restricted:false});
  const [favorite,setFavorite]=useState(false);const [labels,setLabels]=useState<string[]>([]);
  const [editKind,setEditKind]=useState<'tag'|'lists'|null>(null);const [editText,setEditText]=useState('');
  const [reportOpen,setReportOpen]=useState(false);const [reportReason,setReportReason]=useState('spam');const [reportDetail,setReportDetail]=useState('');
  const [starred,setStarred]=useState<ChatMessage[]|null>(null);
  const [callType,setCallType]=useState<'audio'|'video'|null>(null);const [callSelection,setCallSelection]=useState<string[]>([]);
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
    void getChatOptions(conversation.id).then(setOptions).catch(()=>{});
    void readChatLabels(user?.id).then(all=>{setFavorite(Boolean(all[conversation.id]?.favorite));setLabels(all[conversation.id]?.lists??[]);});
  },[load,conversation.id,user?.id]));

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
      ...(isAdmin?{onlyAdminsCanSend:group.only_admins_can_send,onlyAdminsEditInfo:group.only_admins_edit_info,onlyAdminsAddMembers:group.only_admins_add_members,restrictedChat:group.restricted_chat,allowCalls:group.allow_calls,memberApproval:group.member_approval}:{}),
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
    if(member.userId===user?.id){setEditKind('tag');setEditText(member.memberTag??'');return;}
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
  async function changeOptions(patch:Parameters<typeof updateChatOptions>[1]){
    try{setOptions(await updateChatOptions(conversation.id,patch));}catch(err){Alert.alert('Chat settings',(err as Error).message);}
  }
  function notifications(){
    Alert.alert('Group notifications','Mute this conversation on your VOXA devices.',[
      {text:'Unmute',onPress:()=>void changeOptions({mutedUntil:null})},
      {text:'Mute for 8 hours',onPress:()=>void changeOptions({mutedUntil:new Date(Date.now()+28800000).toISOString()})},
      {text:'Mute until I turn it on',onPress:()=>void changeOptions({mutedUntil:'2099-01-01T00:00:00.000Z'})},
      {text:'Android notification settings',onPress:()=>void Linking.openSettings()},
      {text:'Cancel',style:'cancel'},
    ]);
  }
  function gallery(){
    Alert.alert('Save to Photos','Choose whether received photos and videos are saved in your phone gallery. View Once media is excluded.',[
      ...(['default','always','never'] as const).map(value=>({text:value==='default'?'Default (manual saving)':value==='always'?'Always':'Never',onPress:()=>void changeOptions({saveToPhotos:value})})),
      {text:'Cancel',style:'cancel'},
    ]);
  }
  function clearHistory(){
    Alert.alert('Clear chat','Remove all currently saved messages from your chat history? Other group members keep their copies.',[
      {text:'Cancel',style:'cancel'},{text:'Clear chat',style:'destructive',onPress:async()=>{
        if(busyRef.current)return;busyRef.current=true;setBusy(true);
        try{const before=await clearChatHistory(conversation.id);setOptions(current=>({...current,clearedBefore:before}));setStarred(null);Alert.alert('Chat cleared','Your chat history has been cleared.');}
        catch(err){Alert.alert('Clear chat',(err as Error).message);}finally{busyRef.current=false;setBusy(false);}
      }},
    ]);
  }
  async function report(){
    if(busyRef.current)return;busyRef.current=true;setBusy(true);
    try{
      const result=await apiRequest<{id:string}>(path+'/report',{method:'POST',body:JSON.stringify({reason:reportReason,detail:reportDetail})});
      setReportOpen(false);setReportDetail('');Alert.alert('Report submitted','Reference: '+result.id+'\nYour private message history was not attached.');
    }catch(err){Alert.alert('Report group',(err as Error).message);}finally{busyRef.current=false;setBusy(false);}
  }
  async function showCache(){
    try{
      const bytes=await chatCacheBytes(conversation.id);
      Alert.alert('Free up storage',(bytes/1048576).toFixed(2)+' MB of downloaded media cache. Your messages and gallery copies will be kept.',[
        {text:'Cancel',style:'cancel'},{text:'Clear downloaded cache',onPress:async()=>{try{await clearChatCache(conversation.id);Alert.alert('Storage','Downloaded media cache cleared.');}catch(err){Alert.alert('Storage',(err as Error).message);}}},
      ]);
    }catch(err){Alert.alert('Storage',(err as Error).message);}
  }
  async function prepareCall(type:'audio'|'video'){
    try{
      const active=await apiRequest<{call:{callId:string;callType:'audio'|'video'}|null}>(path+'/calls/active');
      if(active.call){navigation.navigate('GroupCall',{callId:active.call.callId,groupId:conversation.groupId,groupName:title,callType:active.call.callType,direction:'outgoing'});return;}
      setCallSelection(members.filter(m=>m.userId!==user?.id).slice(0,7).map(m=>m.userId));setCallType(type);
    }catch(err){Alert.alert('Group call',(err as Error).message);}
  }
  async function beginCall(){
    if(!callType||!conversation.groupId||busyRef.current)return;busyRef.current=true;setBusy(true);
    try{
      const result=await startGroupCall(conversation.groupId,callType,callSelection);setCallType(null);
      navigation.navigate('GroupCall',{callId:result.callId,groupId:conversation.groupId,groupName:title,callType,direction:'outgoing'});
    }catch(err){Alert.alert('Group call',(err as Error).message);}finally{busyRef.current=false;setBusy(false);}
  }
  async function saveLabelOrTag(){
    try{
      if(editKind==='tag')await change('/member-tag','PUT',{tag:editText.trim()});
      else if(user){const lists=[...new Set(editText.split(',').map(s=>s.trim().slice(0,40)).filter(Boolean))].slice(0,10);await saveChatLabels(user.id,conversation.id,{lists});setLabels(lists);}
      setEditKind(null);
    }catch(err){Alert.alert('Group settings',(err as Error).message);}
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
        {group?.allow_calls&&<Pressable accessibilityLabel="Group call" style={[styles.quick,card]} onPress={()=>Alert.alert('Group call','Start or join a call with up to 8 members.',[
          {text:'Audio call',onPress:()=>void prepareCall('audio')},{text:'Video call',onPress:()=>void prepareCall('video')},{text:'Cancel',style:'cancel'},
        ])}><Phone color={colors.emerald} size={24}/><Text style={{color:colors.textPrimary}}>Call</Text></Pressable>}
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
              <View style={{flex:1,gap:5}}><Text style={{color:colors.textPrimary,fontWeight:'600',fontSize:16}}>{member.userId===user?.id?'You':member.fullName}</Text><Text style={{color:colors.textSecondary,fontSize:12}}>{member.memberTag||'@'+member.username}</Text>{member.userId===user?.id&&<Text style={{color:colors.emerald,fontSize:12}}>Edit member tag</Text>}</View>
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
          {row('Save to Photos',options.saveToPhotos,ImageIcon,gallery,Boolean(group?.restricted_chat))}
          {row('Notifications',options.mutedUntil&&Date.parse(options.mutedUntil)>Date.now()?'Muted':'All',Bell,notifications)}
          {row('Disappearing messages',timer?timer/86400+' days':'Off',Timer,chooseTimer,!editable)}
          <View style={styles.settingRow}><Lock size={22} color={colors.textSecondary}/><View style={{flex:1,gap:5}}><Text style={{color:colors.textPrimary}}>Lock chat</Text><Text style={{color:colors.textSecondary,fontSize:12}}>Require device authentication on this device.</Text></View><Switch accessibilityLabel="Lock group chat" value={preferences.locked} disabled={busy} onValueChange={value=>void toggleLock(value)}/></View>
          {row('Restricted chat',group?.restricted_chat?'On':'Off',Lock,()=>Alert.alert('Restricted chat','Group admins can prevent exports, automatic gallery saving and screenshots in group chat. Screen recording protection depends on the phone operating system.'))}
          {row('Starred messages','',Star,()=>void localDb.getMessages(conversation.id).then(all=>setStarred(all.filter(m=>m.isStarred&&!m.deletedForEveryone&&!m.isViewOnce))).catch(err=>Alert.alert('Starred messages',err.message)))}
          {row('Free up storage','Downloaded media',Trash2,()=>void showCache())}
          {row('Encryption','',ShieldCheck,()=>Alert.alert('Private group messages','Private message content uses separate encrypted envelopes for group recipients. Device verification is available in individual chats.'))}
        </View>
        {group&&<View style={[styles.card,card]}>
          <Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>Group information</Text>
          <BubbleInput accessibilityLabel="Group name" value={group.name} onChangeText={name=>setGroup({...group,name})} maxLength={120} editable={editable&&!busy}/>
          <BubbleInput accessibilityLabel="Group description" value={group.description} onChangeText={description=>setGroup({...group,description})} maxLength={500} multiline editable={editable&&!busy}/>
          {isAdmin&&([['only_admins_can_send','Only admins can send messages'],['only_admins_edit_info','Only admins can edit group information'],['only_admins_add_members','Only admins can add members'],['member_approval','Approve new members'],['allow_calls','Allow group calls'],['restricted_chat','Restrict chat export and capture']] as const).map(([key,label])=>
            <View key={key} style={styles.settingRow}><Text style={{flex:1,color:colors.textPrimary}}>{label}</Text><Switch accessibilityLabel={label} value={group[key]} disabled={busy} onValueChange={value=>setGroup({...group,[key]:value})}/></View>)}
          {editable&&button(busy?'Saving…':'Save group information',()=>void save())}
        </View>}
        <View style={[styles.card,card]}>
          {row('Create a similar group','',CopyPlus,()=>navigation.navigate('CreateGroupDetails',{memberIds:members.filter(member=>member.userId!==user?.id).map(member=>member.userId)}))}
          {row('Export chat','Text file',Download,()=>void exportHistory())}
          {button(favorite?'Remove from Favorites':'Add to Favorites',async()=>{if(!user)return;try{await saveChatLabels(user.id,conversation.id,{favorite:!favorite});setFavorite(!favorite);}catch(err){Alert.alert('Favorites',(err as Error).message);}})}
          {button('Add to List'+(labels.length?' · '+labels.join(', '):''),()=>{setEditKind('lists');setEditText(labels.join(', '));})}
          {button('Clear chat',clearHistory,true)}
        </View>
      </>}
      <View style={[styles.card,card]}>
        {button('Report group',()=>setReportOpen(true),true)}
        {button('Leave group',()=>leave(),true)}
        {isAdmin&&button('Delete group for everyone',()=>leave(true),true)}
      </View>
      {group?.created_at&&<Text style={{color:colors.textMuted,fontSize:12}}>Created {new Date(group.created_at).toLocaleDateString()}.</Text>}
    </View>
    <Modal visible={reportOpen} onRequestClose={()=>setReportOpen(false)} animationType="slide">
      <ScrollView contentContainerStyle={[styles.modal,{backgroundColor:colors.background}]}>
        {button('Back',()=>setReportOpen(false))}<Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>Report group</Text>
        <Text style={{color:colors.textSecondary}}>Choose a reason. Only the group name, your account, reason and description are submitted for review. Reports expire after 90 days.</Text>
        {['spam','scam','harassment','inappropriate','other'].map(reason=>button((reportReason===reason?'✓ ':'')+reason,()=>setReportReason(reason)))}
        <BubbleInput accessibilityLabel="Report details" placeholder="Additional details (optional)" multiline value={reportDetail} onChangeText={setReportDetail} maxLength={2000}/>
        {button('Submit report',()=>void report(),true)}
      </ScrollView>
    </Modal>
    <Modal visible={editKind!==null} onRequestClose={()=>setEditKind(null)} animationType="slide">
      <ScrollView contentContainerStyle={[styles.modal,{backgroundColor:colors.background}]}>
        {button('Back',()=>setEditKind(null))}<Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>{editKind==='tag'?'Your member tag':'Conversation lists'}</Text>
        <BubbleInput accessibilityLabel={editKind==='tag'?'Member tag':'List names'} value={editText} onChangeText={setEditText} maxLength={editKind==='tag'?40:410} placeholder={editKind==='tag'?'Your role or tag':'List names, separated by commas'}/>
        {button('Save',()=>void saveLabelOrTag())}
      </ScrollView>
    </Modal>
    <Modal visible={starred!==null} onRequestClose={()=>setStarred(null)} animationType="slide">
      <ScrollView contentContainerStyle={[styles.modal,{backgroundColor:colors.background}]}>
        {button('Back',()=>setStarred(null))}<Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>Starred messages</Text>
        {starred?.length?starred.map(message=><View key={message.id} style={[styles.card,card]}><Text style={{color:colors.textPrimary}}>{message.body||message.type+' attachment'}</Text><Text style={{color:colors.textMuted}}>{new Date(message.createdAt).toLocaleString()}</Text>
          {button('Remove star',async()=>{await localDb.toggleStar(message.id);setStarred(current=>current?.filter(m=>m.id!==message.id)??null);})}</View>):<Text style={{color:colors.textSecondary}}>Long press a message in this chat to star it.</Text>}
      </ScrollView>
    </Modal>
    <Modal visible={callType!==null} onRequestClose={()=>setCallType(null)} animationType="slide">
      <ScrollView contentContainerStyle={[styles.modal,{backgroundColor:colors.background}]}>
        {button('Back',()=>setCallType(null))}<Text style={[styles.sectionTitle,{color:colors.textPrimary}]}>Select members · {callSelection.length}/7</Text>
        {members.filter(m=>m.userId!==user?.id).map(member=>button((callSelection.includes(member.userId)?'✓ ':'')+member.fullName,()=>setCallSelection(current=>current.includes(member.userId)?current.filter(id=>id!==member.userId):current.length<7?[...current,member.userId]:current)))}
        {callSelection.length>0?button('Start '+callType+' call',()=>void beginCall()):<Text style={{color:colors.textSecondary}}>Select at least one group member.</Text>}
      </ScrollView>
    </Modal>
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
