import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { databaseProvider } from '../src/lib/databasePolicy';
import { productionTargetConnection } from '../src/lib/productionTarget';
import { MIGRATION_HOST } from '../src/lib/backupRestore';
import { getNeonProductionDb } from '../src/lib/neonDb';
import { restoreToEmptyProductionNeon } from '../src/lib/neonRestore';
const host='ep-synthetic-final-pooler.c-1.eu-central-1.aws.neon.tech';
const url=`postgresql://neondb_owner:synthetic-only@${host}/neondb?sslmode=disable&options=ignored`;
const env={VERCEL_ENV:'production',GOLD_PRODUCTION_DATABASE_HOST:host,GOLD_PRODUCTION_DATABASE_NAME:'neondb'};
test('Supabase remains default and production Neon needs two explicit flags',()=>{
 assert.equal(databaseProvider({VERCEL_ENV:'production'}),'supabase');
 assert.throws(()=>databaseProvider({VERCEL_ENV:'production',GOLD_DATABASE_PROVIDER:'neon-production'}));
 assert.equal(databaseProvider({...env,GOLD_DATABASE_PROVIDER:'neon-production',GOLD_NEON_PRODUCTION_ENABLED:'1'}),'neon-production');
});
test('production provider cannot run in Preview or development',()=>{
 for(const stage of ['preview','development',undefined]) assert.throws(()=>databaseProvider({VERCEL_ENV:stage,GOLD_DATABASE_PROVIDER:'neon-production',GOLD_NEON_PRODUCTION_ENABLED:'1'}));
});
test('final target is separate from known Preview target with pinned database role and TLS',()=>{
 const config=productionTargetConnection(url,env);
 assert.equal(config.ssl.rejectUnauthorized,true);assert.equal(config.enableChannelBinding,true);
 assert.equal(new URL(config.connectionString).search,'');
 for(const bad of [undefined,url.replace(host,'localhost'),url.replace('/neondb?','/other?'),url.replace('neondb_owner','other'),url.replace(':synthetic-only',''),url+'#fragment']) assert.throws(()=>productionTargetConnection(bad,env));
 assert.throws(()=>productionTargetConnection(url.replace(host,MIGRATION_HOST),{...env,GOLD_PRODUCTION_DATABASE_HOST:MIGRATION_HOST}));
});
test('misconfigured hosts and non-production environments fail closed',()=>{
 for(const hostValue of ['', 'localhost','example.com',host+'.example.com']) assert.throws(()=>productionTargetConnection(url,{...env,GOLD_PRODUCTION_DATABASE_HOST:hostValue}));
 assert.throws(()=>productionTargetConnection(url,{...env,VERCEL_ENV:'preview'}));
});
test('runtime production adapter refuses activation by default without connecting',()=>{
 const old={...process.env};try {delete process.env.GOLD_DATABASE_PROVIDER;delete process.env.GOLD_NEON_PRODUCTION_ENABLED;process.env.VERCEL_ENV='production';assert.throws(()=>getNeonProductionDb());}finally{for(const k of Object.keys(process.env))if(!(k in old))delete process.env[k];Object.assign(process.env,old);}
});
test('final restore disabled by default before any client is created',async()=>{
 const old=process.env.GOLD_FINAL_RESTORE_ENABLED;delete process.env.GOLD_FINAL_RESTORE_ENABLED;let connected=false;
 try {await assert.rejects(()=>restoreToEmptyProductionNeon({},()=>{connected=true;throw new Error('unexpected');}),/FINAL_RESTORE_DISABLED/);assert.equal(connected,false);}finally{if(old===undefined)delete process.env.GOLD_FINAL_RESTORE_ENABLED;else process.env.GOLD_FINAL_RESTORE_ENABLED=old;}
});
test('final import route requires session, independent key, origin, frozen source and explicit confirmation',()=>{
 const s=readFileSync('src/app/api/admin/restore-final-neon/route.ts','utf8');
 for(const token of ["VERCEL_ENV !== 'production'",'GOLD_FINAL_RESTORE_ENABLED', '!writesPaused()',"databaseProvider() !== 'supabase'",'await currentUserId()',"request.headers.get('origin')",'validBackupAdminKey(body.adminKey',"rpc('gold_migration_freeze_status')",'frozen !== true','RESTORE FINAL EMPTY GOLD NEON']) assert.ok(s.includes(token),token);
 assert.ok(s.indexOf("rpc('gold_migration_freeze_status')")<s.indexOf('await restoreToEmptyProductionNeon'));
 assert.ok(!s.includes('console.'));
});
test('production Push is opt-in separately from database activation',()=>{
 const s=readFileSync('src/lib/push.ts','utf8');assert.ok(s.includes("GOLD_NEON_PUSH_ENABLED !== '1'"));
});
test('final import HTTP handler rejects disabled or inappropriate environments before DB access',async()=>{
 const {POST}=await import('../src/app/api/admin/restore-final-neon/route');
 const previous={...process.env};
 try {
  for(const [stage,enabled,paused,provider] of [
   ['production','','1','supabase'],['preview','1','1','neon-preview'],
   ['production','1','0','supabase'],['production','1','1','neon-production'],
  ]){
   process.env.VERCEL_ENV=stage;process.env.GOLD_FINAL_RESTORE_ENABLED=enabled;
   process.env.GOLD_WRITES_PAUSED=paused;process.env.GOLD_DATABASE_PROVIDER=provider;
   process.env.GOLD_NEON_PRODUCTION_ENABLED='1';
   const response=await POST(new Request('https://example.invalid/api/admin/restore-final-neon',{method:'POST',body:'invalid-json'}));
   assert.equal(response.status,403);
  }
 }finally{for(const k of Object.keys(process.env))if(!(k in previous))delete process.env[k];Object.assign(process.env,previous);}
});
