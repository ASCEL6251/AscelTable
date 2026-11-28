import { useState,type SubmitEvent } from 'react';
import { post } from '../lib/client';
export default function AuthForm({mode,invite='',demo=false}:{mode:'login'|'signup'|'workspace';invite?:string;demo?:boolean}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function handle(event:SubmitEvent<HTMLFormElement>){
    event.preventDefault();
    const details=Object.fromEntries(new FormData(event.currentTarget));
    setError('');setBusy(true);
    try{const result=await post<{href:string}>('/api/auth/'+mode,{...details,invite:invite||undefined});location.assign(result.href)}
    catch(e){setError((e as Error).message);setBusy(false)}
  }
  const query=invite?'?invite='+encodeURIComponent(invite):'';
  return <form className="form-stack" onSubmit={handle}>
    {mode==='signup'&&<label>Your name<input name="name" autoComplete="name" maxLength={100} required/></label>}
    {mode==='signup'&&!invite&&<label>Restaurant name<input name="restaurant" autoComplete="organization" maxLength={100} required/></label>}
    {mode==='workspace'?<label>Restaurant name<input name="name" autoComplete="organization" maxLength={100} required/></label>:<>
      <label>Email<input type="email" name="email" autoComplete="email" required/></label>
      <label>Password<input type="password" name="password" minLength={10} maxLength={128} autoComplete={mode==='login'?'current-password':'new-password'} required/></label>
    </>}
    {mode==='signup'&&<small>Use at least 10 characters.</small>}
    {error&&<p role="alert" className="notice error">{error}</p>}
    <button className="button button-dark" disabled={busy}>{busy?'Please wait…':mode==='workspace'?'Create workspace':mode==='login'?'Sign in':invite?'Accept invitation':'Create workspace'}</button>
    {mode!=='workspace'&&<p className="muted">{mode==='login'?<>New to Table? <a href={'/join'+query}>Create an account</a></>:<>Already have an account? <a href={'/login'+query}>Sign in</a></>}</p>}
    {demo&&mode==='login'&&!invite&&<a className="text-link muted" href="/">Explore the live demo</a>}
  </form>;
}
