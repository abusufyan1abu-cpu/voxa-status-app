import React from 'react';
import type { ComponentProps } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { socketService } from '@/services/socketClient';
import { useNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { ChevronLeft, MessageSquare, Phone, Radio, Settings, Users } from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { useAppTheme } from '@/context/ThemeContext';
import { SplashScreen } from '@/screens/SplashScreen';
import { RegistrationScreen } from '@/screens/RegistrationScreen';
import { ChatsTabScreen } from '@/screens/ChatsTabScreen';
import { StatusTabScreen } from '@/screens/StatusTabScreen';
import { BroadcastsTabScreen } from '@/screens/BroadcastsTabScreen';
import { GroupsTabScreen } from '@/screens/GroupsTabScreen';
import { CallsTabScreen } from '@/screens/CallsTabScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { PersonalChatScreen } from '@/screens/PersonalChatScreen';
import { CreateGroupScreen, SelectGroupContactsScreen } from '@/screens/CreateGroupScreen';
import { GroupInfoScreen } from '@/screens/GroupInfoScreen';
import { GroupChatScreen } from '@/screens/GroupChatScreen';
import { BroadcastDetailScreen } from '@/screens/BroadcastDetailScreen';
import { CallScreen } from '@/screens/CallScreen';
import { GroupCallScreen } from '@/screens/GroupCallScreen';
import { ContactsScreen } from '@/screens/ContactsScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { LegalScreen } from '@/screens/LegalScreen';
import { DeviceLinkScannerScreen } from '@/screens/DeviceLinkScannerScreen';
import { registerPushNotifications } from '@/services/notificationsService';
import { apiRequest } from '@/services/apiClient';
import { localDb } from '@/storage/sqlite';
import type { Conversation } from '@/types/models';

type RootRoutes = {
  Registration: undefined;
  MainTabs: undefined;
  PersonalChat: ComponentProps<typeof PersonalChatScreen>['route']['params'];
  CreateGroup: undefined;
  GroupsList: undefined;
  GroupInfo: ComponentProps<typeof GroupInfoScreen>['route']['params'];
  CreateGroupDetails: ComponentProps<typeof CreateGroupScreen>['route']['params'];
  GroupChat: ComponentProps<typeof GroupChatScreen>['route']['params'];
  BroadcastsList: { create?: boolean } | undefined;
  BroadcastDetail: ComponentProps<typeof BroadcastDetailScreen>['route']['params'];
  CallScreen: ComponentProps<typeof CallScreen>['route']['params'];
  GroupCall: ComponentProps<typeof GroupCallScreen>['route']['params'];
  Contacts: undefined;
  Profile: undefined;
  DeviceLinkScanner: undefined;
  Legal: ComponentProps<typeof LegalScreen>['route']['params'];
};

const Stack = createNativeStackNavigator<RootRoutes>();
const Tab = createBottomTabNavigator();
const tabIcons = { Chats: MessageSquare, Status: Radio, Calls: Phone, Settings };

function BackButton({ onPress, color }: { onPress: () => void; color: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={onPress}
      hitSlop={10}
      style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}
    >
      <ChevronLeft size={26} color={color} />
    </Pressable>
  );
}

function TopNavigation({ state, navigation, descriptors }: BottomTabBarProps) {
  const { theme } = useAppTheme();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ backgroundColor: theme.colors.surface }}>
      <View style={tabStyles.brandRow}>
        {state.routes[state.index].name !== 'Settings' && navigation.canGoBack() && (
          <BackButton color={theme.colors.emerald} onPress={() => navigation.goBack()} />
        )}
        <Text style={[tabStyles.brand, { color: theme.colors.emerald }]}>VOXA</Text>
      </View>
      <View style={[tabStyles.tabs, { borderBottomColor: theme.colors.border }]}>
        {state.routes.map((route, index) => {
          const selected = state.index === index;
          const Icon = tabIcons[route.name as keyof typeof tabIcons];
          const color = selected ? '#FFFFFF' : theme.colors.textSecondary;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={descriptors[route.key].options.tabBarAccessibilityLabel ?? route.name}
              accessibilityState={{ selected }}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!selected && !event.defaultPrevented) navigation.navigate(route.name, route.params);
              }}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              style={[tabStyles.tab, { backgroundColor: selected ? '#087462' : theme.colors.surfaceSecondary }]}
            >
              <Icon size={18} color={color} strokeWidth={selected ? 2.4 : 1.8} />
              <Text numberOfLines={1} style={[tabStyles.label, { color }]}>{route.name}</Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

function MainTabs() {
  return (
    <Tab.Navigator
      initialRouteName="Chats"
      backBehavior="fullHistory"
      tabBar={(props) => <TopNavigation {...props} />}
      screenOptions={{ headerShown: false, tabBarPosition: 'top' }}
    >
      <Tab.Screen
        name="Chats"
        component={ChatsTabScreen}
        options={{
          tabBarLabel: 'Chats',
        }}
      />
      <Tab.Screen
        name="Calls"
        component={CallsTabScreen}
        options={{
          tabBarLabel: 'Calls',
        }}
      />
      <Tab.Screen
        name="Status"
        component={StatusTabScreen}
        options={{
          tabBarLabel: 'Status',
        }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{
          tabBarLabel: 'Settings',
        }}
      />
    </Tab.Navigator>
  );
}

export const RootNavigator: React.FC = () => {
  const { isBootstrapping, isAuthenticated, isAppLocked,sessionRestoreError,restoreSession } = useAuth();
  const navigation = useNavigationContainerRef<RootRoutes>();
  const checkCallsOnReady=React.useRef<()=>Promise<void>>(async()=>{});
  React.useEffect(() => {
    if (!isAuthenticated || isAppLocked) {
      socketService.setCallsAvailable(false);
      return;
    }
    socketService.setCallsAvailable(
      AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
    );
    let active = true;
    const openIncoming = (signal: Record<string, unknown>) => {
      const { fromUserId, callId, sdp } = signal;
      if (
        !navigation.isReady() ||
        AppState.currentState !== 'active' ||
        ['CallScreen','GroupCall'].includes(navigation.getCurrentRoute()?.name??'') ||
        typeof fromUserId !== 'string' ||
        typeof callId !== 'string' ||
        !sdp ||
        typeof sdp !== 'object' ||
        !('sdp' in sdp) ||
        typeof sdp.sdp !== 'string'
      )
        return;
      navigation.navigate('CallScreen', {
        peerUserId: fromUserId,
        peerName: 'VOXA caller',
        callId,
        direction: 'incoming',
        callType: /^m=video/m.test(sdp.sdp) ? 'video' : 'audio',
        offer: { type: 'offer', sdp: sdp.sdp },
      });
    };
    const checkCalls = async () => {
      if (!active || !navigation.isReady() || AppState.currentState !== 'active') return;
      const { calls } = await apiRequest<{
        calls: Array<{ offer: Record<string, unknown>; caller_ice: Record<string, unknown>[] }>;
      }>('/api/v1/calls/incoming');
      if (!active) return;
      if(calls.length){socketService.restoreCallCandidates(calls[0].caller_ice);openIncoming(calls[0].offer);return;}
      if(['CallScreen','GroupCall'].includes(navigation.getCurrentRoute()?.name??''))return;
      const group=await apiRequest<{calls:Array<{callId:string;groupId:string;groupName:string;callType:'audio'|'video'}>}>('/api/v1/group-calls/incoming');
      if(active&&AppState.currentState==='active'&&group.calls.length&&!['CallScreen','GroupCall'].includes(navigation.getCurrentRoute()?.name??'')){
        navigation.navigate('GroupCall',{...group.calls[0],direction:'incoming'});
      }
    };
    checkCallsOnReady.current=checkCalls;
    const callLink=Linking.addEventListener('url',event=>{if(event.url.startsWith('voxa://incoming-call'))void checkCalls().catch(()=>{});});
    const subscription = AppState.addEventListener('change', (state) => {
      socketService.setCallsAvailable(state === 'active');
      if (state === 'active') void checkCalls().catch(() => {});
    });
    socketService.setListeners({ onIncomingCall: openIncoming });
    const unsubscribe = socketService.subscribeToConnection((connected) => {
      if (connected) void checkCalls().catch(() => {});
    });
    const groupUnsubscribe=socketService.subscribeToGroupCalls(event=>{if(event.type==='invite')void checkCalls().catch(()=>{});});
    let cleanupPush: (() => void) | undefined;
    void registerPushNotifications(async (data) => {
      if (!active) return;
      if (data.type === 'call'||data.type==='group-call') {
        await checkCalls().catch(() => {});
        return;
      }
      if (typeof data.conversationId !== 'string' || !navigation.isReady()) return;
      const { conversations } = await apiRequest<{ conversations: Conversation[] }>(
        '/api/v1/conversations'
      );
      const conversation = conversations.find((c) => c.id === data.conversationId);
      if (!conversation || !active) return;
      await localDb.upsertConversations([conversation]);
      if (conversation.type === 'direct') navigation.navigate('PersonalChat', { conversation });
      else navigation.navigate('GroupChat', { conversation });
    })
      .then((cleanup) => {
        if (active) cleanupPush = cleanup;
        else cleanup();
      })
      .catch(() => {});
    void checkCalls().catch(() => {});
    return () => {
      active = false;
      subscription.remove();
      callLink.remove();checkCallsOnReady.current=async()=>{};
      unsubscribe();
      groupUnsubscribe();
      cleanupPush?.();
      socketService.setCallsAvailable(false);
      socketService.setListeners({ onIncomingCall: undefined });
    };
  }, [isAuthenticated, isAppLocked, navigation]);
  const { theme } = useAppTheme();

  if (isBootstrapping) {
    return <SplashScreen />;
  }

  if(!isAuthenticated&&sessionRestoreError)return <View style={{flex:1,alignItems:'center',justifyContent:'center',
    padding:24,gap:16,backgroundColor:theme.colors.background}}>
    <Text style={{color:theme.colors.textPrimary,fontSize:19,fontWeight:'700'}}>Reconnect to VOXA</Text>
    <Text style={{color:theme.colors.textSecondary,textAlign:'center'}}>Your sign-in is saved. Connect to the internet to restore your profile.</Text>
    <Pressable onPress={()=>void restoreSession()} style={{minHeight:48,padding:12,justifyContent:'center'}}>
      <Text style={{color:theme.colors.emerald,fontWeight:'700'}}>Try again</Text>
    </Pressable>
  </View>;

  return (
    <NavigationContainer ref={navigation} onReady={()=>void checkCallsOnReady.current().catch(()=>{})}>
      <Stack.Navigator
        screenOptions={({ navigation }) => ({
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTintColor: theme.colors.textPrimary,
          headerBackVisible: false,
          headerLeft: () =>
            navigation.canGoBack() ? (
              <BackButton color={theme.colors.textPrimary} onPress={() => navigation.goBack()} />
            ) : null,
        })}
      >
        {!isAuthenticated ? (
          <Stack.Screen
            name="Registration"
            component={RegistrationScreen}
            options={{ headerShown: false }}
          />
        ) : (
          <>
            <Stack.Screen name="MainTabs" component={MainTabs} options={{ headerShown: false }} />
            <Stack.Screen name="PersonalChat">
              {(props) => <PersonalChatScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen
              name="GroupsList"
              component={GroupsTabScreen}
              options={{ title: 'Groups' }}
            />
            <Stack.Screen
              name="CreateGroup"
              component={SelectGroupContactsScreen}
              options={{ title: 'Select contacts' }}
            />
            <Stack.Screen name="CreateGroupDetails" options={{ title: 'Group details' }}>
              {(props) => <CreateGroupScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="GroupInfo" options={{ title: 'Group information' }}>
              {(props) => <GroupInfoScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="GroupChat">
              {(props) => <GroupChatScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="BroadcastsList" options={{ title: 'Broadcasts' }}>
              {(props) => <BroadcastsTabScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="BroadcastDetail" options={{ title: 'Broadcast' }}>
              {(props) => <BroadcastDetailScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="CallScreen" options={{ title: 'Call' }}>
              {(props) => <CallScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="GroupCall" options={{title:'Group call',gestureEnabled:false}}>
              {(props)=><GroupCallScreen {...props}/>}
            </Stack.Screen>
            <Stack.Screen
              name="Contacts"
              component={ContactsScreen}
              options={{ title: 'Contacts' }}
            />
            <Stack.Screen
              name="Profile"
              component={ProfileScreen}
              options={{ title: 'Profile' }}
            />
            <Stack.Screen
              name="DeviceLinkScanner"
              component={DeviceLinkScannerScreen}
              options={{ title: 'Scan linking code' }}
            />
            <Stack.Screen name="Legal" options={{ title: 'VOXA Information' }}>
              {(props) => <LegalScreen {...props} />}
            </Stack.Screen>
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const tabStyles = StyleSheet.create({
  brandRow: { minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  brand: { fontSize: 24, fontWeight: '800', letterSpacing: 1 },
  tabs: { flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 48, borderRadius: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  label: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
});
