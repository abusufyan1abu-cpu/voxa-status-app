# VOXA requirements review

This is the current implementation review. Every item remains open for the physical Android testing required by the owner. A source change or server test alone does not provide completion sign-off.

| Item | Requirement | Implementation area | Review state |
| --- | --- | --- | --- |
| 1 | Compact Contacts plus | ContactsScreen.tsx | Open for implementation verification and Android testing |
| 2 | Contact creation menu | ContactsScreen.tsx | Open for implementation verification and Android testing |
| 3 | Complete contact list | ContactsScreen.tsx | Open for implementation verification and Android testing |
| 4 | Contact avatars and details | ContactsScreen.tsx | Open for implementation verification and Android testing |
| 5 | Unified contact actions | ContactsScreen.tsx | Open for implementation verification and Android testing |
| 6 | Remove duplicate contact creation | ContactsScreen.tsx | Open for implementation verification and Android testing |
| 7 | Pin up to three chats | ChatsTabScreen.tsx and sqlite.ts | Open for implementation verification and Android testing |
| 8 | Persist manual pin state | ChatsTabScreen.tsx and sqlite.ts | Open for implementation verification and Android testing |
| 9 | Last message timestamp | ChatsTabScreen.tsx and sqlite.ts | Open for implementation verification and Android testing |
| 10 | Today and Yesterday labels | ChatsTabScreen.tsx and sqlite.ts | Open for implementation verification and Android testing |
| 11 | Active status avatar rings | ChatsTabScreen.tsx and sqlite.ts | Open for implementation verification and Android testing |
| 12 | Modern chat list | ChatsTabScreen.tsx and sqlite.ts | Open for implementation verification and Android testing |
| 13 | Four primary tabs | RootNavigator.tsx | Open for implementation verification and Android testing |
| 14 | Secondary screens in Settings | RootNavigator.tsx | Open for implementation verification and Android testing |
| 15 | Remove duplicate navigation | RootNavigator.tsx | Open for implementation verification and Android testing |
| 16 | Group and broadcast creation from Contacts | RootNavigator.tsx | Open for implementation verification and Android testing |
| 17 | Incoming outgoing missed rejected history | CallsTabScreen.tsx and callState.ts | Open for implementation verification and Android testing |
| 18 | Caller avatars names and permitted numbers | CallsTabScreen.tsx and callState.ts | Open for implementation verification and Android testing |
| 19 | Call timestamps | CallsTabScreen.tsx and callState.ts | Open for implementation verification and Android testing |
| 20 | Audio and video labels | CallsTabScreen.tsx and callState.ts | Open for implementation verification and Android testing |
| 21 | Separate history call buttons | CallsTabScreen.tsx and callState.ts | Open for implementation verification and Android testing |
| 22 | Call from history | CallsTabScreen.tsx and callState.ts | Open for implementation verification and Android testing |
| 23 | Clear own call history | CallsTabScreen.tsx and callState.ts | Open for implementation verification and Android testing |
| 24 | Refresh history after calls | CallsTabScreen.tsx and callState.ts | Open for implementation verification and Android testing |
| 25 | Add Status heading | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 26 | Own profile picture | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 27 | Overlapping status plus | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 28 | Status introduction labels | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 29 | Text photo video selection | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 30 | Open correct status editor | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 31 | Publish statuses | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 32 | Recent Updates heading | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 33 | Saved contacts status updates | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 34 | Status avatar name and time | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 35 | Viewed and unseen rings | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 36 | Minimal status layout | StatusTabScreen.tsx and statusRoutes.ts | Open for implementation verification and Android testing |
| 37 | Dedicated Settings | SettingsScreen.tsx | Open for implementation verification and Android testing |
| 38 | Account privacy notifications chats storage security categories | SettingsScreen.tsx | Open for implementation verification and Android testing |
| 39 | Clear Settings navigation | SettingsScreen.tsx | Open for implementation verification and Android testing |
| 40 | Remove duplicate settings | SettingsScreen.tsx | Open for implementation verification and Android testing |
| 41 | Open detailed chat profile | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 42 | Show permitted contact information | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 43 | Disappearing messages lock and shared content | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 44 | Previously shared media | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 45 | Shared media documents and links categories | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 46 | Conversation-specific shared content | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 47 | Unknown sender menu | ContactsScreen.tsx and PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 48 | Add to Contacts and Add to List | ContactsScreen.tsx and PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 49 | Save unknown sender contact | ContactsScreen.tsx and PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 50 | Organize unknown sender into list | ContactsScreen.tsx and PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 51 | Chat calling button | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 52 | Calling dropdown | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 53 | Audio and video choices | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 54 | Initiate selected call | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 55 | Accessible calling controls | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 56 | Modern composer | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 57 | Complete typing field | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 58 | Separate attachment plus | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 59 | Separate camera | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 60 | Separate voice recorder | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 61 | Visible voice control | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 62 | Aligned composer controls | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 63 | Attachment menu | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 64 | Working attachment destinations | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 65 | Document picker | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 66 | Location selection | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 67 | Contact selection | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 68 | Gallery picker | PersonalChatScreen.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 69 | Dedicated sticker button | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 70 | Separate sticker panel | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 71 | Organized stickers | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 72 | Send actual stickers | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 73 | Separate stickers from keyboard | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 74 | Consistent bubble design | BubbleInput.tsx | Open for implementation verification and Android testing |
| 75 | Bubble treatment for all inputs | BubbleInput.tsx | Open for implementation verification and Android testing |
| 76 | All listed field types | BubbleInput.tsx | Open for implementation verification and Android testing |
| 77 | Consistent rounding and spacing | BubbleInput.tsx | Open for implementation verification and Android testing |
| 78 | Readable functional inputs | BubbleInput.tsx | Open for implementation verification and Android testing |
| 79 | Original visual identity | BubbleInput.tsx | Open for implementation verification and Android testing |
| 80 | Match supplied bubble reference | BubbleInput.tsx | Open for implementation verification and Android testing |
| 81 | Per-chat wallpaper | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 82 | Gallery wallpaper | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 83 | Independent conversation wallpaper | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 84 | Original decorative themes | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 85 | Original background artwork | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 86 | Readable bubbles over wallpapers | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 87 | Change and reset wallpaper | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 88 | Fix recipient photo display | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 89 | Inline recipient photo | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 90 | Actual image preview | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 91 | Encrypted upload delivery retrieval rendering | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 92 | Sending activity feedback | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 93 | Retry failed transfer | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 94 | Fullscreen photo viewer | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 95 | Physical device photo test | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 96 | Fix video sending | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 97 | Pick gallery video | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 98 | Deliver uploaded videos | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 99 | Video thumbnail and Play | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 100 | Recipient video playback | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 101 | Video activity and retry | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 102 | Format and size limits | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 103 | Physical device and network video tests | ChatMedia.tsx and mediaService.ts | Open for implementation verification and Android testing |
| 104 | Fix location sharing | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 105 | Original location interface | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 106 | Send current location | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 107 | Choose another map location | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 108 | Inline map preview | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 109 | Correct marker and coordinates | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 110 | Open shared map | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 111 | Location permissions and accuracy | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 112 | Location error handling | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 113 | Optional live location controls | PersonalChatScreen.tsx | Open for implementation verification and Android testing |
| 114 | Fix last seen | socketServer.ts and messagingRoutes.ts | Open for implementation verification and Android testing |
| 115 | Correct online state | socketServer.ts and messagingRoutes.ts | Open for implementation verification and Android testing |
| 116 | Last seen timestamps | socketServer.ts and messagingRoutes.ts | Open for implementation verification and Android testing |
| 117 | Update when offline | socketServer.ts and messagingRoutes.ts | Open for implementation verification and Android testing |
| 118 | Expire stale online state | socketServer.ts and messagingRoutes.ts | Open for implementation verification and Android testing |
| 119 | Multiple session presence | socketServer.ts and messagingRoutes.ts | Open for implementation verification and Android testing |
| 120 | Respect presence privacy | socketServer.ts and messagingRoutes.ts | Open for implementation verification and Android testing |
| 121 | View Once media | messagingRoutes.ts and ChatMedia.tsx | Open for implementation verification and Android testing |
| 122 | Optional View Once selection | messagingRoutes.ts and ChatMedia.tsx | Open for implementation verification and Android testing |
| 123 | Normal and View Once choices | messagingRoutes.ts and ChatMedia.tsx | Open for implementation verification and Android testing |
| 124 | Single recipient opening | messagingRoutes.ts and ChatMedia.tsx | Open for implementation verification and Android testing |
| 125 | Remove opened media access | messagingRoutes.ts and ChatMedia.tsx | Open for implementation verification and Android testing |
| 126 | Per-message opt-in | messagingRoutes.ts and ChatMedia.tsx | Open for implementation verification and Android testing |
| 127 | Expired and consumed states | messagingRoutes.ts and ChatMedia.tsx | Open for implementation verification and Android testing |
| 128 | Secure access and storage | messagingRoutes.ts and ChatMedia.tsx | Open for implementation verification and Android testing |
| 129 | Front camera orientation | CallScreen.tsx and webrtcService.ts | Open for implementation verification and Android testing |
| 130 | Local preview orientation | CallScreen.tsx and webrtcService.ts | Open for implementation verification and Android testing |
| 131 | Remote video orientation | CallScreen.tsx and webrtcService.ts | Open for implementation verification and Android testing |
| 132 | Camera switching | CallScreen.tsx and webrtcService.ts | Open for implementation verification and Android testing |
| 133 | Correct front mirror behavior | CallScreen.tsx and webrtcService.ts | Open for implementation verification and Android testing |
| 134 | Default video loudspeaker | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 135 | Fix video earpiece route | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 136 | Working audio route switch | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 137 | Android routing | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 138 | Video screen stays on | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 139 | Audio-only proximity | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 140 | Audio near-ear screen off | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 141 | Audio screen wakes away | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 142 | Sensors preserve call | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 143 | Physical sensor tests | VoxaCallModule.kt | Open for implementation verification and Android testing |
| 144 | Fix unwanted disconnects | webrtcService.ts and socketServer.ts | Open for implementation verification and Android testing |
| 145 | Investigate signaling network timeouts | webrtcService.ts and socketServer.ts | Open for implementation verification and Android testing |
| 146 | Resolve demonstrated root cause | webrtcService.ts and socketServer.ts | Open for implementation verification and Android testing |
| 147 | Weak network stability | webrtcService.ts and socketServer.ts | Open for implementation verification and Android testing |
| 148 | Temporary network recovery | webrtcService.ts and socketServer.ts | Open for implementation verification and Android testing |
| 149 | Server restart recovery | webrtcService.ts and socketServer.ts | Open for implementation verification and Android testing |
| 150 | Consistent ended state | webrtcService.ts and socketServer.ts | Open for implementation verification and Android testing |
| 151 | Private failure diagnostics | webrtcService.ts and socketServer.ts | Open for implementation verification and Android testing |
| 152 | Preserve email registration | AuthContext.tsx and keystore.ts | Open for implementation verification and Android testing |
| 153 | Preserve existing phone entry semantics | AuthContext.tsx and keystore.ts | Open for implementation verification and Android testing |
| 154 | Keep phone entry | AuthContext.tsx and keystore.ts | Open for implementation verification and Android testing |
| 155 | No new SMS OTP | AuthContext.tsx and keystore.ts | Open for implementation verification and Android testing |
| 156 | No new SMS provider | AuthContext.tsx and keystore.ts | Open for implementation verification and Android testing |
| 157 | Preserve phone verification logic | AuthContext.tsx and keystore.ts | Open for implementation verification and Android testing |
| 158 | SMS changes only on later request | AuthContext.tsx and keystore.ts | Open for implementation verification and Android testing |
| 159 | Privacy-first architecture | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 160 | No permanent private conversations | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 161 | No permanent address book upload | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 162 | Minimize media retention | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 163 | E2EE private messages | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 164 | Device-controlled keys | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 165 | Temporary encrypted offline storage | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 166 | Purge delivered or expired messages | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 167 | Minimal private logging | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 168 | Minimum operational information | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 169 | Document required retention | socketClient.ts and backend services | Open for implementation verification and Android testing |
| 170 | Real-device feature tests | tests and physical Android devices | Open for implementation verification and Android testing |
| 171 | Real camera audio and proximity | tests and physical Android devices | Open for implementation verification and Android testing |
| 172 | Cross-device attachments and location | tests and physical Android devices | Open for implementation verification and Android testing |
| 173 | Calls across networks | tests and physical Android devices | Open for implementation verification and Android testing |
| 174 | Presence synchronization tests | tests and physical Android devices | Open for implementation verification and Android testing |
| 175 | View Once and expiry tests | tests and physical Android devices | Open for implementation verification and Android testing |
| 176 | All menus navigation and settings | tests and physical Android devices | Open for implementation verification and Android testing |
| 177 | Crash and performance checks | tests and physical Android devices | Open for implementation verification and Android testing |
| 178 | Regression checks | tests and physical Android devices | Open for implementation verification and Android testing |
| 179 | No dummy features | tests and physical Android devices | Open for implementation verification and Android testing |
| 180 | Working feature behavior | tests and physical Android devices | Open for implementation verification and Android testing |

## Additional scope

Broadcast dispatch must be verified against the deployed server with 2, 5 and 10 authorized recipient accounts. Verify encrypted attachments, partial failures, duplicate retry IDs and actual per-recipient receipts.

Group scope also includes picture and description editing, admin promotion and removal, membership approval, invitation links and reset, owner transfer on exit, group deletion, media and message actions, and group audio/video calls. Group audio/video calls are still open and require their own working call implementation and physical device tests.

Firebase remains last by the owner's direction. The current computer UI controller fails with CreateProcessWithLogonW error 3 and Firebase sign-in also failed for the owner. No Firebase project or credentials have been confirmed.

Automatic permission review rejected exposing telephone numbers beyond confirmed contacts. That exposure change was excluded. Existing permitted contact-number visibility is retained.

The owner requested a review before final installation or WhatsApp delivery. Neither final installation nor final delivery is authorized by this checklist.

## Demonstrated causes

- Broadcast UI sent a placeholder payload and displayed attachments without uploading them. The route depended on Redis at localhost when REDIS_URL was absent.
- Auth startup showed registration when a profile refresh failed while offline. Stored profile recovery and atomic token storage are being added.
- Delivery receipts changed in the database without notifying the sender. Sender events and local receipt persistence are being added.
- Attachments were encrypted locally without uploading bytes or providing an authorized download route. Temporary encrypted blob storage and media rendering are being added.
- Video speaker control only changed React state. Native Android communication routing and proximity controls are being added.

## Release state

Source work is in progress. The previously built 1.0.5 APK predates this requirements batch. It must not be used as evidence for this batch.
