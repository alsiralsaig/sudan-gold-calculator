import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyFinalSourceSnapshot } from '../src/lib/finalSourceCheck';
function fixture() {
 const tables:Record<string,any[]>={app_users:[{id:'a',created_at:'2026-01-01T00:00:00Z'}],app_user_data:[{user_id:'a',payload:{expense:5}}],push_subscriptions:[],branches:[]};
 let frozen=true, fail=false, calls=0;
 const db={rpc:async()=>{calls++;return{data:frozen,error:null};},from:(table:string)=>({select:()=>({order:()=>({range:async(offset:number,end:number)=>({data:tables[table].slice(offset,end+1),error:fail?{code:'XX000'}:null})})})})};
 return {tables,db,snapshot:JSON.parse(JSON.stringify({tables})),pause:(v:boolean)=>{frozen=v;},fail:()=>{fail=true;},calls:()=>calls};
}
test('matching snapshot checks source freeze before and after full reads',async()=>{
 const f=fixture();await verifyFinalSourceSnapshot(f.snapshot,f.db);assert.equal(f.calls(),2);
});
test('stale backup is rejected when a source row differs',async()=>{
 const f=fixture();f.tables.app_user_data[0].payload.expense=6;await assert.rejects(()=>verifyFinalSourceSnapshot(f.snapshot,f.db),/FINAL_SOURCE_MISMATCH/);
});
test('new source account missing from backup is rejected',async()=>{
 const f=fixture();f.tables.app_users.push({id:'b'});await assert.rejects(()=>verifyFinalSourceSnapshot(f.snapshot,f.db),/FINAL_SOURCE_MISMATCH/);
});
test('unfrozen source or read failures cannot pass',async()=>{
 const f=fixture();f.pause(false);await assert.rejects(()=>verifyFinalSourceSnapshot(f.snapshot,f.db),/SOURCE_NOT_FROZEN/);
 const g=fixture();g.fail();await assert.rejects(()=>verifyFinalSourceSnapshot(g.snapshot,g.db),/SOURCE_READ_FAILED/);
});
