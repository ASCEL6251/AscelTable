import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import schema from '../../db/schema.sql?raw';

export type Row = Record<string, any>;
export type Query = (sql:string, params?:unknown[])=>Promise<Row[]>;
type Database = { query:Query; transaction:<T>(work:(query:Query)=>Promise<T>)=>Promise<T> };

async function initialize():Promise<Database> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({connectionString:url});
    await pool.query(schema);
    const bind = (client:Pool|PoolClient):Query => async (sql,params) => (await client.query(sql,params)).rows;
    return {
      query:bind(pool),
      async transaction(work){
        const client=await pool.connect();
        try{
          await client.query('BEGIN');
          const result=await work(bind(client));
          await client.query('COMMIT');
          return result;
        }catch(error){
          await client.query('ROLLBACK');
          throw error;
        }finally{client.release()}
      },
    };
  }
  if (import.meta.env.PROD && process.env.ALLOW_LOCAL_DB !== '1') throw new Error('Set DATABASE_URL for the production server.');
  const { mkdir } = await import('node:fs/promises');
  const path = process.env.LOCAL_DB_PATH || '.data/postgres';
  await mkdir(path,{recursive:true});
  const db = new PGlite(path);
  await db.exec(schema);
  return {
    query:async(sql,params)=>(await db.query<Row>(sql,params)).rows,
    transaction:async(work)=>db.transaction(tx=>work(async(sql,params)=>(await tx.query<Row>(sql,params)).rows)),
  };
}
const globalDb=globalThis as typeof globalThis & { ascelTableDb?:Promise<Database> };
export const database = () => globalDb.ascelTableDb ??= initialize();
export const query:Query = async (sql,params)=>(await database()).query(sql,params);
export async function one(q:Query,sql:string,params:unknown[]=[]){return (await q(sql,params))[0]}
export async function touch(q:Query,id:string){await q('UPDATE workspaces SET revision=revision+1 WHERE id=$1',[id])}
