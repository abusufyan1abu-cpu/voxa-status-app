import {createRequire} from 'node:module';
import {existsSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const runtime=createRequire(new URL('../package.json',import.meta.url));
const actual=fileURLToPath(new URL('../../mobile-app/',import.meta.url));
const fixture=fileURLToPath(new URL('./fixtures/status-client/',import.meta.url));
const sourceRoot=process.env.ZEQU_STATUS_TEST_USE_EXPORT!=='1'&&existsSync(join(actual,'src/services/statusV2Client.ts'))?actual:fixture;
/** CI uses byte-identical exported client modules, not rewritten crypto mirrors. */
export function loadStatusClientModule(relative:string,dependencies:Record<string,unknown>={}){
 const source=readFileSync(join(sourceRoot,relative),'utf8');
 if(sourceRoot===fixture){
  const manifest=JSON.parse(readFileSync(join(fixture,'SOURCE_MANIFEST.json'),'utf8'));
  if(manifest.files[relative]!==createHash('sha256').update(source).digest('hex'))throw Error('Exported client source checksum mismatch: '+relative);
 }
 const ts=runtime('typescript'),module={exports:{}};
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',code)((id:string)=>id in dependencies?dependencies[id]:runtime(id),module,module.exports);
 return module.exports;
}
