import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { APIContext } from 'astro';
import { one, query, type Query } from './db';
import type { Role, Settings } from '../lib/model';
export const token = () => randomBytes(32).toString('base64url');
export const hash = (key:string) => createHash('sha256').update(key).digest('hex');
const localSecret = token();
function secret(){
  const value=process.env.SESSION_SECRET;
  if (value && value.length>=32) return value;
  if(import.meta.env.PROD && process.env.ALLOW_LOCAL_DB!=='1') throw new Error('Set SESSION_SECRET to a random value of at least 32 characters.');
  return localSecret;
}
export function passwordHash(password:string){const salt=token();return salt+':'+scryptSync(password,salt,64).toString('hex')}
export function checkPassword(password:string, stored:string){
  const [salt,value]=stored.split(':');
  return timingSafeEqual(Buffer.from(value,'hex'),scryptSync(password,salt,64));
}
export class Fault extends Error {constructor(public status:number,message:string){super(message)}}
export function requireValue<T>(value:T, message='This resource is unavailable.',status=404):NonNullable<T>{if(!value)throw new Fault(status,message);return value as NonNullable<T>}
export function cookies(ctx:APIContext,name:string,value:string,maxAge:number){
  const secure=(process.env.PUBLIC_ORIGIN ? new URL(process.env.PUBLIC_ORIGIN) : ctx.url).protocol==='https:';
  ctx.cookies.set(name,value,{path:'/',httpOnly:true,sameSite:'lax',secure,maxAge});
}
export async function session(ctx:APIContext,user:string,q:Query=query){
  const key=token();
  await q("INSERT INTO auth_sessions VALUES($1,$2,now()+interval '7 days')",[hash(key),user]);
  cookies(ctx,'table_auth',key,604800);
}
export async function user(ctx:Pick<APIContext,'cookies'>){
  const value=ctx.cookies.get('table_auth')?.value;
  if(!value)return undefined;
  return one(query,'SELECT u.id,u.name,u.email FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires>now()',[hash(value)]);
}
export async function member(ctx:APIContext,workspace:string,allowed:Role[]=['owner','waiter','kitchen']){
  const current=requireValue(await user(ctx),'Sign in to continue.',401);
  const row=requireValue(await one(query,'SELECT m.*,w.name,w.settings FROM members m JOIN workspaces w ON w.id=m.workspace_id WHERE m.user_id=$1 AND m.workspace_id=$2 AND m.active',[current.id,workspace]));
  const role=row.role as Role;
  if(!allowed.includes(role))throw new Fault(403,'Your role cannot perform this action.');
  if(role!=='owner' && !(row.settings as Settings)[role])throw new Fault(403,'This dashboard is disabled.');
  return {role, id:current.id as string, name:row.name as string, settings:row.settings as Settings, assigned:row.assigned as string[]};
}
export async function rate(q:Query,key:string,limit:number,seconds:number){
  const row=await one(q,`INSERT INTO rate_limits VALUES($1,1,now()+make_interval(secs=>$2))
    ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN rate_limits.expires<now() THEN 1 ELSE rate_limits.attempts+1 END,
    expires=CASE WHEN rate_limits.expires<now() THEN excluded.expires ELSE rate_limits.expires END RETURNING attempts`,[key,seconds]);
  if(row.attempts>limit)throw new Fault(429,'Please wait before trying again.');
}
export function sign(value:string){return createHmac('sha256',secret()).update(value).digest('base64url')}
export function validSignature(value:string,signature:string){
  const a=Buffer.from(sign(value)),b=Buffer.from(signature);
  return a.length===b.length&&timingSafeEqual(a,b);
}
export function address(ctx:APIContext){return (process.env.TRUST_PROXY==='1' ? ctx.request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() : undefined) || ctx.clientAddress}
