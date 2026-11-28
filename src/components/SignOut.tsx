import {useState} from 'react';
import { LogOut } from 'lucide-react';
import { post } from '../lib/client';
export default function SignOut(){
 const [error,setError]=useState('');
 return <><button className="button button-quiet" onClick={async()=>{
   try{await post('/api/auth/logout',{});location.assign('/')}catch(e){setError((e as Error).message)}
 }}><LogOut size={16}/> Sign out</button>{error&&<p role="alert">{error}</p>}</>;
}
