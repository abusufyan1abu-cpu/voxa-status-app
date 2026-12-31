import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

/** Real PostgreSQL is required for COPY-streaming integration, not a protocol mirror. */
export async function testPostgres(){
 const file=new URL('../../../docs/MEDIA100_TEST_DATABASE.json',import.meta.url);
 const ci=process.env.GITHUB_ACTIONS==='true'&&process.env.CI==='true'&&process.env.ZEQU_ISOLATED_TEST_DATABASE==='1';
 const state=ci?{host:'127.0.0.1',port:5432,user:'zequ_test',data:''}:JSON.parse(await readFile(file,'utf8')) as {host:string;port:number;user:string;data:string};
 const work=resolve(dirname(fileURLToPath(file)),'../..');
 if(state.host!=='127.0.0.1'||state.user!=='zequ_test'||!Number.isInteger(state.port)||state.port<1024||state.port>65535||!ci&&!resolve(state.data).startsWith(work+'\\zequ-media100-pg-')&&!resolve(state.data).startsWith(work+'/zequ-media100-pg-'))throw Error('Only the dedicated synthetic local PostgreSQL cluster is allowed.');
 const admin=new pg.Pool({host:state.host,port:state.port,user:state.user,password:ci?process.env.ZEQU_TEST_DATABASE_PASSWORD:undefined,database:'postgres',max:1,connectionTimeoutMillis:5000});
 if(!ci){const identity=await admin.query<{directory:string}>('SHOW data_directory');const actual=Object.values(identity.rows[0])[0];
 if(resolve(actual).toLowerCase()!==resolve(state.data).toLowerCase()){await admin.end();throw Error('Local test database identity mismatch');}}
 const name='zequ_test_'+randomUUID().replace(/-/g,'');await admin.query('CREATE DATABASE "'+name+'"');
 const url=new URL(`postgresql://${state.user}@${state.host}:${state.port}/${name}`);if(ci)url.password=process.env.ZEQU_TEST_DATABASE_PASSWORD??'';const connectionString=url.toString();
 const target=new pg.Pool({connectionString,max:2,connectionTimeoutMillis:5000});
 return {connectionString,db:{query:(sql:string,args?:unknown[])=>target.query(sql,args),exec:(sql:string)=>target.query(sql),close:async()=>{await target.end();await admin.query('DROP DATABASE "'+name+'" WITH(FORCE)');await admin.end();}},socket:{stop:async()=>{}}};
}
