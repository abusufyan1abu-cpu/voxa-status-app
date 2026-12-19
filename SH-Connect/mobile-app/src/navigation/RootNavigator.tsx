import React from 'react';
import type { ComponentProps } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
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
import { GroupChatScreen } from '@/screens/GroupChatScreen';
import { BroadcastDetailScreen } from '@/screens/BroadcastDetailScreen';
import { CallScreen } from '@/screens/CallScreen';
import { ContactsScreen } from '@/screens/ContactsScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { LegalScreen } from '@/screens/LegalScreen';
import { DeviceLinkScannerScreen } from '@/screens/DeviceLinkScannerScreen';

type RootRoutes = {
  Registration: undefined;
  MainTabs: undefined;
  PersonalChat: ComponentProps<typeof PersonalChatScreen>['route']['params'];
  CreateGroup: undefined;
  CreateGroupDetails: ComponentProps<typeof CreateGroupScreen>['route']['params'];
  GroupChat: ComponentProps<typeof GroupChatScreen>['route']['params'];
  BroadcastsList: undefined;
  BroadcastDetail: ComponentProps<typeof BroadcastDetailScreen>['route']['params'];
  CallScreen: ComponentProps<typeof CallScreen>['route']['params'];
  Contacts: undefined;
  Profile: undefined;
  DeviceLinkScanner: undefined;
  Legal: ComponentProps<typeof LegalScreen>['route']['params'];
};

const Stack = createNativeStackNavigator<RootRoutes>();
const Tab = createBottomTabNavigator();
const tabIcons = {Chats:MessageSquare,Status:Radio,Groups:Users,Calls:Phone,Settings};

function BackButton({ onPress, color }: { onPress: () => void; color: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onPress}
      hitSlop={10} style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}>
      <ChevronLeft size={26} color={color} />
    </Pressable>
  );
}

function MainTabs() {
  const { theme } = useAppTheme();

  return (
    <Tab.Navigator
      initialRouteName="Chats"
      backBehavior="fullHistory"
      screenOptions={({ navigation, route }) => ({
        headerShown: route.name !== 'Chats' || navigation.canGoBack(),
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTintColor: theme.colors.textPrimary,
        headerLeft: () => navigation.canGoBack()
          ? <BackButton color={theme.colors.textPrimary} onPress={() => navigation.goBack()} />
          : null,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          paddingTop: 4,
        },
        tabBarActiveTintColor: theme.colors.emerald,
        tabBarInactiveTintColor: theme.colors.textSecondary,
        tabBarLabelStyle: {fontSize:11,fontWeight:'600'},
        tabBarIcon: ({color,focused}) => {
          const Icon = tabIcons[route.name as keyof typeof tabIcons];
          return <View style={[tabStyles.icon, focused && {backgroundColor:theme.colors.surfaceSecondary}]}>
            <Icon size={23} strokeWidth={focused ? 2.5 : 1.8} color={color}/>
          </View>;
        },
      })}
    >
      <Tab.Screen
        name="Chats"
        component={ChatsTabScreen}
        options={{
          tabBarLabel: 'Chats',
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
        name="Groups"
        component={GroupsTabScreen}
        options={{
          tabBarLabel: 'Groups',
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
  const { isBootstrapping, isAuthenticated, isAppLocked } = useAuth();
  const navigation = useNavigationContainerRef<RootRoutes>();
  React.useEffect(() => {
    if (!isAuthenticated || isAppLocked) {
      socketService.setCallsAvailable(false);
      return;
    }
    socketService.setCallsAvailable(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
    const subscription = AppState.addEventListener('change', state => socketService.setCallsAvailable(state === 'active'));
    socketService.setListeners({
      onIncomingCall: signal => {
        const { fromUserId, callId, sdp } = signal;
        if (!navigation.isReady() || AppState.currentState !== 'active' ||
            navigation.getCurrentRoute()?.name === 'CallScreen' ||
            typeof fromUserId !== 'string' || typeof callId !== 'string' ||
            !sdp || typeof sdp !== 'object' || !('sdp' in sdp) || typeof sdp.sdp !== 'string') return;
        navigation.navigate('CallScreen', {
          peerUserId: fromUserId, peerName: 'VOXA caller', callId,
          direction:'incoming', callType: /^m=video/m.test(sdp.sdp) ? 'video' : 'audio',
          offer: {type: 'offer', sdp: sdp.sdp},
        });
      },
    });
    return () => {
      subscription.remove();
      socketService.setCallsAvailable(false);
      socketService.setListeners({onIncomingCall: undefined});
    };
  }, [isAuthenticated, isAppLocked, navigation]);
  const { theme } = useAppTheme();

  if (isBootstrapping) {
    return <SplashScreen />;
  }

  return (
    <NavigationContainer ref={navigation}>
      <Stack.Navigator
        screenOptions={({ navigation }) => ({
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTintColor: theme.colors.textPrimary,
          headerBackVisible: false,
          headerLeft: () => navigation.canGoBack()
            ? <BackButton color={theme.colors.textPrimary} onPress={() => navigation.goBack()} />
            : null,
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
            <Stack.Screen name="PersonalChat">{props => <PersonalChatScreen {...props} />}</Stack.Screen>
            <Stack.Screen name="CreateGroup" component={SelectGroupContactsScreen} options={{ title: 'Select contacts' }} />
            <Stack.Screen name="CreateGroupDetails" options={{ title: 'Group details' }}>
              {props => <CreateGroupScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="GroupChat">{props => <GroupChatScreen {...props} />}</Stack.Screen>
            <Stack.Screen
              name="BroadcastsList"
              component={BroadcastsTabScreen}
              options={{ title: 'Broadcasts' }}
            />
            <Stack.Screen
              name="BroadcastDetail"
              options={{ title: 'Broadcast' }}
            >
              {props => <BroadcastDetailScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="CallScreen" options={{ title: 'Call' }}>
              {props => <CallScreen {...props} />}
            </Stack.Screen>
            <Stack.Screen name="Contacts" component={ContactsScreen} options={{ title: 'Contacts' }} />
            <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'Edit Profile' }} />
            <Stack.Screen name="DeviceLinkScanner" component={DeviceLinkScannerScreen} options={{ title: 'Scan linking code' }} />
            <Stack.Screen name="Legal" options={{ title: 'VOXA Information' }}>
              {props => <LegalScreen {...props} />}
            </Stack.Screen>
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const tabStyles = StyleSheet.create({
  icon: {width:54,height:29,borderRadius:15,alignItems:'center',justifyContent:'center'},
});
