const fs=require('node:fs');
const path=require('node:path');
module.exports=({config})=>{
  const services=process.env.VOXA_GOOGLE_SERVICES_FILE || './google-services.json';
  if(!fs.existsSync(path.resolve(__dirname,services))){
    if(process.env.VOXA_GOOGLE_SERVICES_FILE)throw new Error('The configured Firebase Android file was not found.');
    return config;
  }
  return {...config,android:{...config.android,googleServicesFile:services},
    plugins:[...(config.plugins||[]),'@react-native-firebase/app']};
};
