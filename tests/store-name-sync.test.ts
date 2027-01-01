import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeStoreName, nameStamp, nextNameStamp } from '../src/core/storeNameSync';
const old = '2026-01-01T00:00:00.000Z';
const newer = '2026-01-02T00:00:00.000Z';
const item = (storeName: string, storeNameUpdatedAt = '') => ({ storeName, storeNameUpdatedAt });
test('explicit Chrome edit beats legacy cloud and reaches legacy Firefox', () => {
 const chrome = item('اختبار مزامنة Neon', newer);
 const cloud = mergeStoreName(chrome, item('المحل القديم'));
 assert.deepEqual(cloud, chrome);
 assert.deepEqual(mergeStoreName(item('المحل القديم'), cloud), chrome);
 assert.deepEqual(mergeStoreName(cloud, chrome), chrome);
});
test('newer edit wins in either merge direction', () => {
 const a = item('قديم', old), b = item('جديد', newer);
 assert.deepEqual(mergeStoreName(a,b), b);
 assert.deepEqual(mergeStoreName(b,a), b);
});
test('restoring original name propagates back to both browsers', () => {
 const cloud = item('اختبار', old);
 const restored = item('المحل الأصلي', newer);
 assert.deepEqual(mergeStoreName(restored,cloud), restored);
 assert.deepEqual(mergeStoreName(cloud,restored), restored);
});
test('legacy conflict and equal timestamps consistently prefer cloud', () => {
 assert.equal(mergeStoreName(item('محلي'),item('سحابي')).storeName, 'سحابي');
 assert.equal(mergeStoreName(item('محلي',old),item('سحابي',old)).storeName, 'سحابي');
});
test('empty cloud preserves local legacy name', () => {
 assert.deepEqual(mergeStoreName(item('محلي'),{}),item('محلي'));
});
test('invalid timestamps cannot outrank explicit edits', () => {
 for (const stamp of ['', 'garbage', null, 55, '1960-01-01']) assert.equal(nameStamp(stamp),'');
 assert.deepEqual(mergeStoreName(item('قديم','garbage'),item('جديد',old)),item('جديد',old));
});
test('edit stamp is monotonic even with a backwards device clock', () => {
 assert.equal(nextNameStamp(old, Date.parse(old)-1000),'2026-01-01T00:00:00.001Z');
});
test('merging does not mutate payloads or financial records', () => {
 const local = Object.freeze({...item('محلي',old), purchases: Object.freeze([{id:'a'}])});
 const cloud = Object.freeze({...item('سحابي',newer), sales: Object.freeze([{id:'b'}])});
 assert.deepEqual(Object.keys(mergeStoreName(local,cloud)).sort(),['storeName','storeNameUpdatedAt']);
 assert.equal(local.purchases[0].id,'a');
 assert.equal(cloud.sales[0].id,'b');
});
