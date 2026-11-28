import { useEffect,useState } from 'react';
export class ApiError extends Error{constructor(message:string,public status:number){super(message)}}
export async function request<T>(url:string,options?:RequestInit):Promise<T>{
  const response=await fetch(url,{cache:'no-store',...options});
  const data=await response.json().catch(()=>({error:'The server is unavailable. Please try again.'}));
  if(!response.ok)throw new ApiError(data.error||'The request failed.',response.status);
  return data as T;
}
export const post=<T=unknown>(url:string,data:unknown)=>request<T>(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
export function useLive<T>(url:string,endpoint:string,initial?:T){
  const [data,setData]=useState(initial),[error,setError]=useState(''),[online,setOnline]=useState(false);
  useEffect(()=>{
    let active=true;
    const source=new EventSource(endpoint);
    const sync=async()=>{
      try{const next=await request<T>(url);if(active){setData(next);setError('')}}
      catch(e){if(active)setError((e as Error).message)}
    };
    source.onopen=()=>{setOnline(true);void sync()};
    source.onmessage=()=>void sync();
    source.onerror=()=>{setOnline(false);void sync()};
    void sync();
    return ()=>{active=false;source.close()};
  },[url,endpoint]);
  const refresh=async()=>{const next=await request<T>(url);setData(next);setError('');return next};
  return {data,error,online,refresh};
}
export function newId(){
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
