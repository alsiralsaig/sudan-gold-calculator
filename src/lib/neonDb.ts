import { productionTargetConnection } from './productionTarget';
import { databaseProvider } from './databasePolicy';
import { Pool, PoolConfig } from 'pg';
import type { SupabaseClient } from '@supabase/supabase-js';
import { migrationConnection } from './backupRestore';

// Deliberately limited to operations currently used by the application.
const allowed: Record<string, string[]> = {
  app_users: ['id','email','password_hash','created_at'],
  app_user_data: ['user_id','payload','updated_at'],
  push_subscriptions: ['endpoint','user_id','p256dh','auth','device','user_agent','created_at','updated_at'],
  branches: ['id','user_id','name','code','phone','address','receipt_name','notes','archived','created_at','updated_at'],
};
const primary: Record<string,string> = { app_users:'id', app_user_data:'user_id', push_subscriptions:'endpoint', branches:'id' };
export type SqlRunner = (sql: string, values: any[]) => Promise<{ rows: any[] }>;
type Result = { data: any; error: null | { code: string; message: string } };
const quote = (name: string) => '"' + name + '"';
function safeError(error: any): Result {
  const code = typeof error?.code === 'string' ? error.code : 'DATABASE_ERROR';
  const message = code === '23505' ? 'duplicate record' : code === '42P01' ? 'table does not exist' : 'Database operation failed';
  return {data:null,error:{code,message}};
}
class Query implements PromiseLike<Result> {
  private mode: 'select'|'insert'|'upsert'|'delete' = 'select';
  private columns = '*';
  private filters: { column:string; values:any[]; many:boolean }[] = [];
  private sort: { column:string; ascending:boolean }[] = [];
  private count?: number;
  private offset = 0;
  private single = false;
  private records: Record<string,any>[] = [];
  private conflict = '';
  private result?: Promise<Result>;
  constructor(private table: string, private run: SqlRunner) {
    if (!allowed[table]) throw new Error('Unsupported database table');
  }
  private column(name: string) {
    if (!allowed[this.table].includes(name)) throw new Error('Unsupported database column');
    return quote(name);
  }
  select(columns = '*') {
    if (this.mode !== 'select') throw new Error('Returning writes is not supported');
    this.columns = columns === '*' ? '*' : columns.split(',').map(c=>this.column(c.trim())).join(',');
    return this;
  }
  eq(column: string, value: any) {
    this.column(column);
    if (value === null || typeof value === 'object' || value === undefined) throw new Error('Invalid equality filter');
    this.filters.push({column,values:[value],many:false}); return this;
  }
  in(column: string, values: any[]) {
    this.column(column);
    if (!Array.isArray(values) || values.length > 1000 || values.some(v=>v===null || v===undefined || typeof v==='object')) throw new Error('Invalid list filter');
    this.filters.push({column,values,many:true}); return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.column(column);this.sort.push({column,ascending:options?.ascending!==false});return this;
  }
  limit(count: number) {
    if (!Number.isInteger(count) || count<0 || count>1000) throw new Error('Invalid row limit');
    this.count=count;return this;
  }
  range(from:number,to:number) {
    if (!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<from||to-from>=1000) throw new Error('Invalid range');
    this.offset=from;this.count=to-from+1;return this;
  }
  maybeSingle() { this.single=true;return this; }
  insert(rows: Record<string,any>|Record<string,any>[]) {this.mode='insert';this.records=Array.isArray(rows)?rows:[rows];return this;}
  upsert(rows: Record<string,any>|Record<string,any>[], options?: {onConflict?:string}) {
    this.mode='upsert';this.records=Array.isArray(rows)?rows:[rows];this.conflict=options?.onConflict||primary[this.table];
    if(this.conflict!==primary[this.table]) throw new Error('Unsupported conflict key');return this;
  }
  delete() {this.mode='delete';return this;}
  then<TResult1 = Result, TResult2 = never>(onfulfilled?: ((value: Result)=>TResult1|PromiseLike<TResult1>)|null, onrejected?: ((reason:any)=>TResult2|PromiseLike<TResult2>)|null): PromiseLike<TResult1|TResult2> {
    if(!this.result)this.result=this.execute();return this.result.then(onfulfilled,onrejected);
  }
  private async execute():Promise<Result> {
    try {
      const values:any[]=[];
      const param=(value:any)=>{values.push(value);return '$'+values.length;};
      const where=this.filters.length?' WHERE '+this.filters.map(f=>!f.values.length?'FALSE':this.column(f.column)+(f.many?' IN ('+f.values.map(param).join(',')+')':' = '+param(f.values[0]))).join(' AND '):'';
      const table='public.'+quote(this.table);
      if(this.mode==='select'){
        const order=this.sort.length?' ORDER BY '+this.sort.map(s=>this.column(s.column)+(s.ascending?' ASC':' DESC')).join(','):'';
        const pagination=(this.count!==undefined?' LIMIT '+param(this.count):'')+(this.offset?' OFFSET '+param(this.offset):'');
        const result=await this.run(`SELECT ${this.columns} FROM ${table}${where}${order}${pagination}`,values);
        if(this.single){if(result.rows.length>1)return {data:null,error:{code:'PGRST116',message:'Multiple rows returned'}};return {data:result.rows[0]||null,error:null};}
        return {data:result.rows,error:null};
      }
      if(this.mode==='delete'){
        if(!this.filters.length)throw new Error('Unfiltered delete refused');
        await this.run(`DELETE FROM ${table}${where}`,values);return {data:null,error:null};
      }
      if(this.filters.length || this.single || this.sort.length || this.count!==undefined)throw new Error('Unsupported write chain');
      if(!this.records.length)return {data:null,error:null};
      if(this.records.length>1000)throw new Error('Too many records');
      const cols=Object.keys(this.records[0]).filter(c=>this.records[0][c]!==undefined);
      if(!cols.length)throw new Error('Empty record');
      cols.forEach(c=>this.column(c));
      const tuples=this.records.map(row=>{
        const keys=Object.keys(row).filter(c=>row[c]!==undefined);
        if(keys.length!==cols.length||keys.some(c=>!cols.includes(c)))throw new Error('Mismatched record columns');
        return '('+cols.map(c=>param(c==='payload'&&row[c]!==null?JSON.stringify(row[c]):row[c])).join(',')+')';
      });
      let conflict='';
      if(this.mode==='upsert'){
        if(!cols.includes(this.conflict))throw new Error('Missing conflict key');
        const updates=cols.filter(c=>c!==this.conflict).map(c=>this.column(c)+' = EXCLUDED.'+this.column(c));
        conflict=' ON CONFLICT ('+this.column(this.conflict)+') '+(updates.length?'DO UPDATE SET '+updates.join(','):'DO NOTHING');
        // A branch ID belonging to a different account must not be taken over.
        if(this.table==='branches'&&updates.length)conflict+=' WHERE '+quote(this.table)+'.user_id = EXCLUDED.user_id';
      }
      await this.run(`INSERT INTO ${table} (${cols.map(c=>this.column(c)).join(',')}) VALUES ${tuples.join(',')}${conflict}`,values);
      return {data:null,error:null};
    } catch(error){return safeError(error);}
  }
}

let pool: Pool | undefined;
export function createNeonQueryClient(run: SqlRunner) {
  return {from:(table:string)=>new Query(table,run)};
}
export function getNeonPreviewDb(): SupabaseClient<any> {
  if(process.env.VERCEL_ENV!=='preview'||process.env.GOLD_DATABASE_PROVIDER!=='neon-preview')throw new Error('Neon is enabled for Preview only');
  if(!pool){
    const config=migrationConnection(process.env.GOLD_PREVIEW_DATABASE_URL);
    pool=new Pool({...config,max:2,idleTimeoutMillis:10000} as PoolConfig);
    pool.on('error',()=>{/* Do not log connection strings or server details. */});
  }
  return createNeonQueryClient((sql,values)=>pool!.query(sql,values)) as unknown as SupabaseClient<any>;
}

let productionPool: Pool | undefined;
export function getNeonProductionDb(): SupabaseClient<any> {
  if (databaseProvider() !== 'neon-production') throw new Error('Production Neon is disabled');
  // Validate even if a pool already exists; a configuration failure must not select another DB.
  const config = productionTargetConnection(process.env.GOLD_PRODUCTION_DATABASE_URL);
  if (!productionPool) {
    productionPool = new Pool({ ...config, max: 2, idleTimeoutMillis: 10000 } as PoolConfig);
    productionPool.on('error', () => {});
  }
  return createNeonQueryClient((sql, values) => productionPool!.query(sql, values)) as unknown as SupabaseClient<any>;
}
