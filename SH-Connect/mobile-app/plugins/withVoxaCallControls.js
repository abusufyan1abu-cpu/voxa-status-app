const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

module.exports = function withVoxaCallControls(config) {
  config = withAndroidManifest(config, (config) => {
    const application = config.modResults.manifest.application[0];
    config.modResults.manifest['uses-permission'] = config.modResults.manifest['uses-permission'] || [];
    if (!config.modResults.manifest['uses-permission'].some(p=>p.$['android:name']==='android.permission.USE_FULL_SCREEN_INTENT'))
      config.modResults.manifest['uses-permission'].push({$:{'android:name':'android.permission.USE_FULL_SCREEN_INTENT'}});
    application.service = application.service || [];
    if (!application.service.some((service) => service.$['android:name'] === '.VoxaCallService')) {
      application.service.push({
        $: {
          'android:name': '.VoxaCallService',
          'android:exported': 'false',
          'android:foregroundServiceType': 'microphone|camera',
        },
      });
    }
    if(!application.service.some(service=>service.$['android:name']==='.VoxaIncomingCallService'))
      application.service.push({$:{'android:name':'.VoxaIncomingCallService','android:exported':'false','android:foregroundServiceType':'shortService'}});
    application.activity=application.activity||[];
    if(!application.activity.some(activity=>activity.$['android:name']==='.VoxaIncomingCallActivity'))
      application.activity.push({$:{'android:name':'.VoxaIncomingCallActivity','android:exported':'false','android:excludeFromRecents':'true','android:showWhenLocked':'true','android:turnScreenOn':'true','android:theme':'@android:style/Theme.Material.NoActionBar'}});
    return config;
  });
  config = withMainApplication(config, (config) => {
    if (!config.modResults.contents.includes('packages.add(VoxaCallPackage())')) {
      config.modResults.contents = config.modResults.contents.replace(
        'val packages = PackageList(this).packages',
        'val packages = PackageList(this).packages\n            packages.add(VoxaCallPackage())'
      );
    }
    return config;
  });
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const folder = path.join(
        config.modRequest.platformProjectRoot,
        'app/src/main/java/com/voxa/app'
      );
      fs.mkdirSync(folder, { recursive: true });
      fs.copyFileSync(
        path.join(config.modRequest.projectRoot, 'native/android/VoxaCallModule.kt'),
        path.join(folder, 'VoxaCallModule.kt')
      );
      fs.copyFileSync(
        path.join(config.modRequest.projectRoot, 'native/android/VoxaCallService.kt'),
        path.join(folder, 'VoxaCallService.kt')
      );
      fs.copyFileSync(path.join(config.modRequest.projectRoot,'native/android/VoxaIncomingCallService.kt'),path.join(folder,'VoxaIncomingCallService.kt'));
      return config;
    },
  ]);
};
