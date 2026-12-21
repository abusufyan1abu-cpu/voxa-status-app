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
      return config;
    },
  ]);
};
