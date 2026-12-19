import React from 'react';
import type { ComponentProps } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { AppState, Pressable } from 'react-native';
import { socketService } from '@/services/socketClient';
import { useNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { ChevronLeft, Megaphone, MessageSquare, Phone, Radio, Settings, Users } from 'lucide-react-native';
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
import { CreateGroupScreen } from '@/screens/CreateGroupScreen';
import { GroupChatScreen } from '@/screens/GroupChatScreen';
import { BroadcastDetailScreen } from '@/screens/BroadcastDetailScreen';
import { CallScreen } from '@/screens/CallScreen';
import { ContactsScreen } from '@/screens/ContactsScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { LegalScreen } from '@/screens/LegalScreen';

type RootRoutes = {
  Registration: undefined;
  MainTabs: undefined;
  PersonalChat: ComponentProps<typeof PersonalChatScreen>['route']['params'];
  CreateGroup: undefined;
  GroupChat: ComponentProps<typeof GroupChatScreen>['route']['params'];
  BroadcastsList: undefined;
  BroadcastDetail: ComponentProps<typeof BroadcastDetailScreen>['route']['params'];
  CallScreen: ComponentProps<typeof CallScreen>['route']['params'];
  Contacts: undefined;
  Profile: undefined;
  Legal: ComponentProps<typeof LegalScreen>['route']['params'];
};

const Stack = createNativeStackNavigator<RootRoutes>();
const Tab = createBottomTabNavigator();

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
      backBehavior="history"
      screenOptions={({ navigation, route }) => ({
        headerShown: route.name !== 'Chats',
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTintColor: theme.colors.textPrimary,
        headerLeft: () => <BackButton color={theme.colors.textPrimary} onPress={() => {
          if (navigation.canGoBack()) navigation.goBack();
          else navigation.navigate('Chats');
        }} />,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          height: 64,
          paddingBottom: 6,
          paddingTop: 4,
        },
        tabBarActiveTintColor: theme.colors.emerald,
        tabBarInactiveTintColor: theme.colors.textMuted,
      })}
    >
      <Tab.Screen
        name="Chats"
        component={ChatsTabScreen}
        options={{
          tabBarLabel: 'Chats',
          tabBarIcon: ({ color, size }) => <MessageSquare color={color} size={size} />,
        }}
      />
      <Tab.Screen
        name="Status"
        component={StatusTabScreen}
        options={{
          tabBarLabel: 'Status',
          tabBarIcon: ({ color, size }) => <Radio color={color} size={size} />,
        }}
      />
      <Tab.Screen
        name="Broadcasts"
        component={BroadcastsTabScreen}
        options={{
          tabBarLabel: 'Broadcasts',
          tabBarIcon: ({ color, size }) => <Megaphone color={color} size={size} />,
        }}
      />
      <Tab.Screen
        name="Groups"
        component={GroupsTabScreen}
        options={{
          tabBarLabel: 'Groups',
          tabBarIcon: ({ color, size }) => <Users color={color} size={size} />,
        }}
      />
      <Tab.Screen
        name="Calls"
        component={CallsTabScreen}
        options={{
          tabBarLabel: 'Calls',
          tabBarIcon: ({ color, size }) => <Phone color={color} size={size} />,
        }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{
          tabBarLabel: 'Settings',
          tabBarIcon: ({ color, size }) => <Settings color={color} size={size} />,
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
            <Stack.Screen name="CreateGroup" component={CreateGroupScreen} options={{ title: 'New Group' }} />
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
            <Stack.Screen name="Legal" options={{ title: 'VOXA Information' }}>
              {props => <LegalScreen {...props} />}
            </Stack.Screen>
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};
