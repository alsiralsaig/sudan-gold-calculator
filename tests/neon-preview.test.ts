import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { databaseProvider } from '../src/lib/databasePolicy';
import { createNeonQueryClient, getNeonPreviewDb } from '../src/lib/neonDb';
import { sendToSubscriptions, vapidPublicKey, isPushConfigured } from '../src/lib/push';

test('Production stays on Supabase; Preview must be explicitly isolated; Neon cannot be enabled for Production', () => {
 assert.equal(databaseProvider({VERCEL_ENV:'production'}),'supabase');
 assert.equal(databaseProvider({VERCEL_ENV:'production',GOLD_DATABASE_PROVIDER:'supabase'}),'supabase');
 assert.throws(()=>databaseProvider({VERCEL_ENV:'production',GOLD_DATABASE_PROVIDER:'neon-preview'}));
 assert.throws(()=>databaseProvider({VERCEL_ENV:'preview'}));
 assert.throws(()=>databaseProvider({VERCEL_ENV:'preview',GOLD_DATABASE_PROVIDER:'supabase'}));
 assert.equal(databaseProvider({VERCEL_ENV:'preview',GOLD_DATABASE_PROVIDER:'neon-preview'}),'neon-preview');
});
test('Neon adapter refuses connection outside Preview', () => {
 const prev=process.env.VERCEL_ENV;process.env.VERCEL_ENV='production';
 try {assert.throws(()=>getNeonPreviewDb());} finally {if(prev===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=prev;}
});
test('login lookup parameterizes email; maybeSingle supports no user and rejects ambiguity', async () => {
 const calls:any[]=[];let rows:any[]=[];
 const client=createNeonQueryClient(async(sql,values)=>{calls.push({sql,values});return {rows};});
 const email="test' OR 1=1--";
 assert.deepEqual(await client.from('app_users').select('id,email,password_hash').eq('email',email).maybeSingle(),{data:null,error:null});
 assert.ok(!calls[0].sql.includes(email));assert.deepEqual(calls[0].values,[email]);
 rows=[{id:'u',email:'test@example.invalid',password_hash:'synthetic'}];
 assert.deepEqual((await client.from('app_users').select('*').eq('id','u').maybeSingle()).data,rows[0]);
 rows=[{id:'1'},{id:'2'}];assert.equal((await client.from('app_users').select('id').maybeSingle()).error?.code,'PGRST116');
});
test('sync writes nested JSON as a bound value with correct primary-key conflict', async () => {
 let sql='',values:any[]=[];
 const db=createNeonQueryClient(async(s,v)=>{sql=s;values=v;return{rows:[]};});
 const payload={partners:[{name:'السر الصائغ'}],expenses:[{amount:615000,partnerId:'p1'}]};
 assert.equal((await db.from('app_user_data').upsert({user_id:'u',payload,updated_at:'2026-01-01T00:00:00Z'})).error,null);
 assert.ok(sql.includes('ON CONFLICT ("user_id") DO UPDATE'));
 assert.equal(values[1],JSON.stringify(payload));assert.ok(!sql.includes('615000'));
});
test('scoped reads, ordering, inclusive ranges and filtered deletes remain parameterized', async () => {
 const calls:any[]=[];
 const db=createNeonQueryClient(async(sql,values)=>{calls.push({sql,values});return{rows:[]};});
 await db.from('branches').select('*').eq('user_id','u').order('updated_at',{ascending:true}).range(100,199);
 assert.match(calls[0].sql,/WHERE "user_id" = \$1 ORDER BY "updated_at" ASC LIMIT \$2 OFFSET \$3/);
 assert.deepEqual(calls[0].values,['u',100,100]);
 await db.from('push_subscriptions').delete().in('endpoint',['https://example.invalid/1','https://example.invalid/2']);
 assert.deepEqual(calls[1].values,['https://example.invalid/1','https://example.invalid/2']);
 assert.ok((await db.from('push_subscriptions').delete()).error);
 assert.equal(calls.length,2);
});
test('unsupported identifiers/conflict keys refused; SQL error details never returned', async () => {
 const db=createNeonQueryClient(async()=>{throw {code:'23505',message:'duplicate user sensitive@example.invalid password_hash=secret'};});
 assert.throws(()=>db.from('app_users; DROP TABLE app_users'));
 assert.throws(()=>db.from('app_users').select('id,(select secret)'));
 assert.throws(()=>db.from('branches').upsert({id:'x'},{onConflict:'user_id'}));
 const result=await db.from('app_users').insert({id:'u',email:'x',password_hash:'synthetic'});
 assert.deepEqual(result.error,{code:'23505',message:'duplicate record'});
});
test('one query for bulk branch upsert and ownership guard; missing columns rejected', async () => {
 const calls:any[]=[];const db=createNeonQueryClient(async(sql,values)=>{calls.push({sql,values});return{rows:[]};});
 await db.from('branches').upsert([{id:'b1',user_id:'u',name:'A'},{id:'b2',user_id:'u',name:'B'}],{onConflict:'id'});
 assert.equal(calls.length,1);assert.ok(calls[0].sql.includes('WHERE "branches".user_id = EXCLUDED.user_id'));
 assert.ok((await db.from('branches').upsert([{id:'b1',name:'A'},{id:'b2'}])).error);
 assert.equal(calls.length,1);
});
test('Preview cannot send real push even if live VAPID variables are inherited', async () => {
 const prev=process.env.VERCEL_ENV;process.env.VERCEL_ENV='preview';
 try{
  assert.equal(vapidPublicKey(),null);assert.equal(isPushConfigured(),false);
  assert.deepEqual(await sendToSubscriptions([{endpoint:'https://example.invalid',keys:{p256dh:'synthetic',auth:'synthetic'}}],{title:'test',body:'test'}),{sent:0,failed:0,removed:0});
 }finally{if(prev===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=prev;}
});
test('Preview disables administrative exports/restores and device subscription mutations', () => {
 for(const path of ['src/app/api/admin/backup/route.ts','src/app/api/admin/restore-neon/route.ts','src/app/api/push/subscribe/route.ts']){
  const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');assert.ok(source.includes('if (isPreviewEnvironment()) return'));
 }
});
