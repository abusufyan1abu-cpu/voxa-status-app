import React from 'react';
import {PersonalChatScreen} from './PersonalChatScreen';

// Groups share the same composer, media viewer, receipts and message actions.
export const GroupChatScreen: React.FC<React.ComponentProps<typeof PersonalChatScreen>> = props =>
  <PersonalChatScreen {...props}/>;
