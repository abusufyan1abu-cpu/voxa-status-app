/* Final APK signing. Keep VOXA_SIGNING_DIRECTORY outside Git in the owner's protected folder. */
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const{spawnSync}=require('node:child_process');
const dir=process.env.VOXA_SIGNING_DIRECTORY;
if(!dir||!fs.statSync(dir).isDirectory())throw new Error('Set VOXA_SIGNING_DIRECTORY to the existing protected signing folder.');
const app=path.resolve(__dirname,'..');
const java=path.join(process.env.JAVA_HOME||'','bin','java.exe');
const keytool=path.join(process.env.JAVA_HOME||'','bin','keytool.exe');
const signer=path.join(process.env.ANDROID_HOME||'','build-tools','35.0.0','lib','apksigner.jar');
const old=path.join(app,'android','app','debug.keystore');
const key=path.join(dir,'voxa-release.p12'),password=path.join(dir,'voxa-release-password.txt'),lineage=path.join(dir,'voxa-signing-lineage');
function run(exe,args){const result=spawnSync(exe,args,{encoding:'utf8',windowsHide:true});if(result.status!==0)throw new Error((result.stderr||result.stdout||result.error?.message||'Signing command failed').slice(-3000));return result.stdout;}
if(!fs.existsSync(key)){
  if(fs.existsSync(password))throw new Error('Existing password without keystore. Restore the protected signing files first.');
  fs.writeFileSync(password,crypto.randomBytes(32).toString('base64url')+'\n',{flag:'wx',mode:0o600});
  run(keytool,['-genkeypair','-noprompt','-storetype','PKCS12','-keystore',key,'-alias','voxa-release','-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=VOXA Android Release','-storepass:file',password,'-keypass:file',password]);
}
if(!fs.existsSync(password))throw new Error('Release signing password is missing.');
if(!fs.existsSync(lineage))run(java,['-jar',signer,'rotate','--out',lineage,'--old-signer','--ks',old,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android','--key-pass','pass:android','--new-signer','--ks',key,'--ks-key-alias','voxa-release','--ks-pass','file:'+password]);
if(process.argv.includes('--prepare-only')){console.log('VOXA private release signing key and Android update lineage prepared. No APK was changed.');process.exit(0);}
const[input,output]=process.argv.slice(2);if(!input||!output)throw new Error('Provide input APK and final output APK.');
run(java,['-jar',signer,'sign','--ks',old,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android','--key-pass','pass:android','--next-signer','--ks',key,'--ks-key-alias','voxa-release','--ks-pass','file:'+password,'--lineage',lineage,'--rotation-min-sdk-version','28','--out',path.resolve(output),path.resolve(input)]);
console.log(run(java,['-jar',signer,'verify','--verbose','--print-certs',path.resolve(output)]));
