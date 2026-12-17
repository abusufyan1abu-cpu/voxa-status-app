const { AndroidConfig, withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

function withNotificationColor(config) {
  return withAndroidManifest(config, config => {
    const manifest = config.modResults;
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    const color = application['meta-data']?.find(
      item => item.$['android:name'] === 'com.google.firebase.messaging.default_notification_color'
    );
    if (color) {
      AndroidConfig.Manifest.ensureToolsAvailable(manifest);
      color.$['tools:replace'] = 'android:resource';
    }
    return config;
  });
}

module.exports = config => withGradleProperties(withNotificationColor(config), config => {
  // React Native 0.76 loads Kotlin 1.9.24. Tell Expo to use the matching Compose compiler.
  const key = 'android.kotlinVersion';
  const existing = config.modResults.find(item => item.type === 'property' && item.key === key);
  if (existing) existing.value = '1.9.24';
  else config.modResults.push({ type: 'property', key, value: '1.9.24' });
  return config;
});
