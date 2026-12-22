const { AndroidConfig, withFinalizedMod, withGradleProperties } = require('expo/config-plugins');

function withNotificationColor(config) {
  // expo-notifications writes its metadata during normal mods. Patch the finished manifest.
  return withFinalizedMod(config, ['android', async config => {
    const file = require('node:path').join(config.modRequest.platformProjectRoot, 'app/src/main/AndroidManifest.xml');
    const manifest = await AndroidConfig.Manifest.readAndroidManifestAsync(file);
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    application.$['android:allowBackup']='false';
    application.$['android:fullBackupContent']='false';
    application.$['android:usesCleartextTraffic']='false';
    application.$['android:dataExtractionRules']='@xml/voxa_data_extraction_rules';
    const fs=require('node:fs');const path=require('node:path');
    const xml=path.join(config.modRequest.platformProjectRoot,'app/src/main/res/xml');fs.mkdirSync(xml,{recursive:true});
    const exclusions=['root','file','database','sharedpref','external','device_root','device_file','device_database','device_sharedpref'].map(domain=>`<exclude domain="${domain}" path="."/>`).join('');
    fs.writeFileSync(path.join(xml,'voxa_data_extraction_rules.xml'),`<?xml version="1.0" encoding="utf-8"?><data-extraction-rules><cloud-backup>${exclusions}</cloud-backup><device-transfer>${exclusions}</device-transfer></data-extraction-rules>`);
    const color = application['meta-data']?.find(
      item => item.$['android:name'] === 'com.google.firebase.messaging.default_notification_color'
    );
    if (color) {
      AndroidConfig.Manifest.ensureToolsAvailable(manifest);
      const overrides = new Set((color.$['tools:replace'] || '').split(',').map(s => s.trim()).filter(Boolean));
      if (!overrides.has('android:resource')) {
        overrides.add('android:resource');
        color.$['tools:replace'] = [...overrides].join(',');
      }
    }
    await AndroidConfig.Manifest.writeAndroidManifestAsync(file,manifest);
    return config;
  }]);
}

module.exports = config => withGradleProperties(withNotificationColor(config), config => {
  // React Native 0.76 loads Kotlin 1.9.24. Tell Expo to use the matching Compose compiler.
  const key = 'android.kotlinVersion';
  const existing = config.modResults.find(item => item.type === 'property' && item.key === key);
  if (existing) existing.value = '1.9.24';
  else config.modResults.push({ type: 'property', key, value: '1.9.24' });
  return config;
});
