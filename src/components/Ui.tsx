import { useEffect,useId,useRef,type ReactNode,type ComponentProps } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { X } from 'lucide-react';
export function Button({variant='quiet',asChild=false,className,...props}:ComponentProps<'button'>&{variant?:'dark'|'quiet'|'soft'|'lime';asChild?:boolean}){
  const Tag=asChild?Slot:'button';
  return <Tag type={asChild?undefined:'button'} className={twMerge(clsx('button','button-'+variant,className))} {...props}/>;
}
export function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const element=useRef<HTMLDialogElement>(null),headingId=useId();
  useEffect(()=>{const dialog=element.current;dialog?.showModal();return ()=>dialog?.close()},[]);
  return <dialog className="dialog" aria-labelledby={headingId} ref={element} onCancel={event=>{event.preventDefault();close()}} onClick={event=>{if(event.target===event.currentTarget)close()}}>
    <div className="dialog-body"><header className="row between"><h2 id={headingId}>{title}</h2><Button className="button-icon" aria-label="Close dialog" onClick={close}><X size={19}/></Button></header>{children}</div>
  </dialog>;
}
export const dateTime=(value:string,timezone?:string)=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:timezone}).format(new Date(value));
export function loadPicture(file:File|undefined,callback:(url:string)=>void,onError:(message:string)=>void){
  if(!file)return;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>550000)return onError('Choose a PNG, JPG or WebP image under 550 KB.');
  const reader=new FileReader();
  reader.onload=()=>callback(String(reader.result));
  reader.onerror=()=>onError('The image could not be opened.');
  reader.readAsDataURL(file);
}
