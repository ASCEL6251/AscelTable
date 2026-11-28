import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { post } from '../lib/client';
export default function DemoLink({className='button button-outline',label='Explore live demo'}:{className?:string;label?:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <span className="demo-control"><button className={className} type="button" disabled={busy} onClick={async()=>{
   setError('');setBusy(true);
   try{location.assign((await post<{href:string}>('/api/auth/demo',{})).href)}
   catch(e){setError((e as Error).message);setBusy(false)}
 }}>{busy?'Opening workspace…':label}<ArrowUpRight size={17}/></button>{error&&<span className="demo-error" role="alert">{error}</span>}</span>;
}
