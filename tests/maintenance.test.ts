import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writesPaused, maintenanceResponse } from '../src/lib/maintenance';

test('maintenance is opt-in; explicit off values permit writes', () => {
 for (const value of [undefined,'','false','FALSE','0','off',' off ']) {
  assert.equal(writesPaused({GOLD_WRITES_PAUSED:value}),false);
 }
});
test('maintenance and unknown nonempty values fail closed', () => {
 for (const value of ['1','true','on','TRUE','yes','typo']) {
  assert.equal(writesPaused({GOLD_WRITES_PAUSED:value}),true);
 }
});
test('guard returns actionable uncached 503 and never consumes client data', async () => {
 const previous=process.env.GOLD_WRITES_PAUSED;
 try {
  process.env.GOLD_WRITES_PAUSED='1';
  const res=maintenanceResponse()!;
  assert.equal(res.status,503);
  assert.match(res.headers.get('cache-control')!,/no-store/);
  assert.equal(res.headers.get('retry-after'),'300');
  assert.equal((await res.json()).code,'maintenance-read-only');
  process.env.GOLD_WRITES_PAUSED='0';assert.equal(maintenanceResponse(),null);
 } finally {
  if(previous===undefined) delete process.env.GOLD_WRITES_PAUSED;
  else process.env.GOLD_WRITES_PAUSED=previous;
 }
});
const routes:Record<string,string[]>={sync:['PUT'],'auth/signup':['POST'],branches:['PUT'],'push/subscribe':['POST','DELETE'],'push/test':['POST'],'admin/restore-neon':['POST']};
for(const [route,methods] of Object.entries(routes)) for(const method of methods) {
 test(`${method} ${route} guards before auth, parsing, database or send`,()=>{
  const source=readFileSync(`src/app/api/${route}/route.ts`,'utf8');
  assert.match(source,new RegExp(`export async function ${method}\\([^\\n]*\\) \\{\\s*const maintenance = maintenanceResponse\\(\\);\\s*if \\(maintenance\\) return maintenance;`));
 });
}
test('login, logout and read-only export remain available',()=>{
 for(const route of ['auth/login','auth/logout','auth/me','admin/backup']) {
  assert.ok(!readFileSync(`src/app/api/${route}/route.ts`,'utf8').includes('maintenanceResponse'));
 }
});
test('push sender stops before notification delivery and expired-subscription cleanup',()=>{
 const source=readFileSync('src/lib/push.ts','utf8');
 assert.match(source,/if \(writesPaused\(\) \|\| isPreviewEnvironment\(\) \|\| !ensureConfigured\(\)\) return \{ sent: 0, failed: 0, removed: 0 \}/);
});
test('client distinguishes paused sync writes from missing AUTH_SECRET',()=>{
 const source=readFileSync('src/context/GoldStoreContext.tsx','utf8');
 assert.match(source,/failure\?\.code === 'maintenance-read-only'/);
 assert.ok(source.includes("setSyncError((previous) => previous || 'تعذر إكمال المزامنة — سيُعاد المحاولة تلقائياً')"));
});
