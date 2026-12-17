const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config }) => {
  const firebase = process.env.VOXA_GOOGLE_SERVICES_FILE || './google-services.json';
  const android = { ...config.android };
  if (fs.existsSync(path.resolve(__dirname, firebase))) {
    android.googleServicesFile = firebase;
  } else if (process.env.VOXA_GOOGLE_SERVICES_FILE) {
    throw new Error('The configured Firebase Android file was not found.');
  }
  return { ...config, android };
};
