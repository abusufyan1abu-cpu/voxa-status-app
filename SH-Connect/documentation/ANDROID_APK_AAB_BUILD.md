# Android APK & Google Play AAB Build Instructions

## Prerequisites
- Node.js 20+
- Expo CLI & EAS CLI (`npm install -g eas-cli`) or local Android Studio SDK (JDK 17, Android SDK 34)
- Firebase `google-services.json` placed in `VOXA/mobile-app/google-services.json` (used strictly for FCM push notifications)
- Configured `VOXA/mobile-app/.env` pointing to your HTTPS backend

## Option A: Build Private Testing APK (Real-Device Testing)
```bash
cd VOXA/mobile-app
npm install
# Local native Android build (requires Android Studio SDK):
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# Output APK: android/app/build/outputs/apk/release/app-release.apk
```
Or via Expo EAS:
```bash
eas build --platform android --profile preview
```

## Option B: Build Release Android App Bundle (AAB) for Google Play Store
```bash
cd VOXA/mobile-app
npx expo prebuild --platform android
cd android && ./gradlew bundleRelease
# Output AAB: android/app/build/outputs/bundle/release/app-release.aab
```
Or via Expo EAS:
```bash
eas build --platform android --profile production
```
Ensure your release keystore (`upload-keystore.jks`) is backed up offline before uploading to Google Play Console.
