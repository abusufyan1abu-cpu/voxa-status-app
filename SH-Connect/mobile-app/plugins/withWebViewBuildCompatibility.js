const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (config) => {
      const file = path.join(
        config.modRequest.projectRoot,
        'node_modules/react-native-webview/android/build.gradle'
      );
      if (!fs.existsSync(file)) return config;
      // Autolinked libraries reuse the Android and Kotlin plugins already loaded by the app.
      const source = fs.readFileSync(file, 'utf8');
      const patched = source.split('\n').map((line) => {
        const plugin = line.includes('com.android.tools.build:gradle:') ||
          line.includes('org.jetbrains.kotlin:kotlin-gradle-plugin:');
        return plugin && line.trim().startsWith('classpath(')
          ? '        if (project == rootProject) ' + line.trim()
          : line;
      }).join('\n');
      if (patched !== source) fs.writeFileSync(file, patched);
      return config;
    },
  ]);
