import { useEffect,useState,type CSSProperties } from 'react';
import { Bell, ChefHat, Check, CircleDot, Minus, Plus, ShoppingBag, Utensils } from 'lucide-react';
import { ApiError,newId,post,useLive } from '../lib/client';
import { money, stages,type Item,type PublicMenu,type Selection } from '../lib/model';
import { Button, Dialog } from './Ui';

type BasketLine=Selection & { key:string; name:string; price:number; labels:string[] };
export default function GuestMenu({initial,qr,preview=false}:{initial:PublicMenu;qr?:string;preview?:boolean}){
  return preview?<GuestExperience menu={initial} preview/>:<LiveMenu initial={initial} qr={qr!}/>;
}
function LiveMenu({initial,qr}:{initial:PublicMenu;qr:string}){
  const base='/api/guest/'+qr;
  const live=useLive<PublicMenu>(base+'/menu',base+'/events',initial);
  return <GuestExperience menu={live.data||initial} base={base} sync={live.refresh} error={live.error} online={live.online}/>;
}
function GuestExperience({menu,preview=false,base='',sync,error='',online=true}:{menu:PublicMenu;preview?:boolean;base?:string;sync?:()=>Promise<PublicMenu>;error?:string;online?:boolean}){
  const [category,setCategory]=useState(''),[basket,setBasket]=useState<BasketLine[]>([]),[item,setItem]=useState<Item|null>(null);
  const [cart,setCart]=useState(false),[note,setNote]=useState(''),[status,setStatus]=useState(''),[failure,setFailure]=useState(''),[busy,setBusy]=useState(false);
  const [requestId,setRequestId]=useState(''),[placed,setPlaced]=useState(false);
  const blocked=!!error&&!online||/visit has ended|QR code is unavailable/.test(error);
  const amount=basket.reduce((sum,row)=>sum+row.qty*row.price,0);
  const count=basket.reduce((sum,row)=>sum+row.qty,0);
  const add=(dish:Item,qty:number,options:string[])=>{
    const chosen=dish.options.filter(o=>options.includes(o.id));
    const key=dish.id+':'+[...options].sort().join(',');
    setBasket(rows=>rows.some(row=>row.key===key)?rows.map(row=>row.key===key?{...row,qty:Math.min(30,row.qty+qty)}:row):[...rows,{key,id:dish.id,name:dish.name,qty,options,labels:chosen.map(o=>o.name),price:dish.price+chosen.reduce((sum,o)=>sum+o.price,0)}]);
    setRequestId('');setItem(null);
  };
  async function submit(action:'order'|'waiter'){
    setBusy(true);setFailure('');setStatus('');
    const id=requestId||newId();
    if(action==='order')setRequestId(id);
    try{
      const result=await post<{number?:string}>(base+'/'+action,action==='order'?{requestId:id,note,expectedTotal:amount,lines:basket.map(({id,qty,options})=>({id,qty,options}))}:{});
      if(action==='order'){
        setBasket([]);setNote('');setRequestId('');setCart(false);setPlaced(true);
        setStatus('Order #'+result.number+' was sent to the restaurant.');
      }else setStatus('Your waiter request was sent.');
      void sync?.().catch(()=>{});
    }catch(e){
      setFailure(e instanceof ApiError?e.message:'Connection lost. Your cart is saved on this page. Retry to confirm your order.');
      if(e instanceof ApiError&&e.status===409&&/prices changed|no longer available/.test(e.message)){
        try{
          const current=await sync?.();
          if(current)setBasket(rows=>rows.flatMap(row=>{
            const dish=current.items.find(i=>i.id===row.id&&i.available);
            const chosen=dish?.options.filter(o=>row.options.includes(o.id));
            return dish&&chosen?.length===row.options.length?[{...row,name:dish.name,labels:chosen.map(o=>o.name),price:dish.price+chosen.reduce((sum,o)=>sum+o.price,0)}]:[];
          }));
          setRequestId('');
          setFailure('Your cart was updated to match the current menu. Review it before retrying.');
        }catch{}
      }
    }
    finally{setBusy(false)}
  }
  useEffect(()=>{if(placed){document.getElementById('guest-tracking')?.scrollIntoView({block:'start'});setPlaced(false)}},[placed,menu.orders.length]);
  return <div className="guest" style={{'--guest-color':menu.color} as CSSProperties}>
    <header className="guest-header"><div className="guest-width row between"><div className="row">{menu.logo?<img className="restaurant-logo" src={menu.logo} alt=""/>:<Utensils size={23}/>}<strong>{menu.name}</strong></div><span className="guest-table"><CircleDot size={15}/> {preview?'Menu preview':menu.table}</span></div></header>
    <main className="guest-width">
      <section className="guest-intro"><p className="eyebrow green-label">Dine-in menu</p><h1>{menu.name}</h1><div className="row between"><p className="muted">{preview?'See how your menu appears to guests.':'Choose your dishes and order from your table.'}</p>{menu.waiter&&!preview&&<Button onClick={()=>void submit('waiter')} disabled={busy||blocked}><Bell size={16}/> Request waiter</Button>}</div></section>
      {error&&<p className="notice error" role="alert">{error} {blocked&&<button className="text-link" onClick={()=>location.reload()}>Reload menu</button>}</p>}
      {!online&&!error&&!preview&&<p className="notice" role="status">Reconnecting to the restaurant…</p>}
      {status&&<p className="notice success" role="status"><Check size={18}/>{status}</p>}
      {failure&&!cart&&<p className="notice error" role="alert">{failure}</p>}
      <nav className="chips" aria-label="Menu categories"><button className={!category?'chosen':''} onClick={()=>setCategory('')}>All dishes</button>{menu.categories.map(group=><button key={group.id} className={category===group.id?'chosen':''} onClick={()=>setCategory(group.id)}>{group.name}</button>)}</nav>
      {!menu.items.length&&<div className="card empty-box"><Utensils/><h2>The menu is being prepared</h2><p>Check back during service.</p></div>}
      {menu.categories.filter(group=>!category||category===group.id||!menu.categories.some(c=>c.id===category)).map(group=>{
        const dishes=menu.items.filter(dish=>dish.category_id===group.id);
        if(!dishes.length)return null;
        return <section className="guest-category" key={group.id}><h2>{group.name}</h2><div className="dish-grid">{dishes.map(dish=><article key={dish.id} className="dish card">
          {dish.image&&<img src={dish.image} alt="" loading="lazy" referrerPolicy="no-referrer"/>}
          <div className="dish-body"><div className="row between">{dish.dietary&&<small className="diet"><CircleDot size={14}/> {dish.dietary}</small>}{!dish.available&&<small className="status status-ready">Sold out</small>}</div><h3>{dish.name}</h3><p className="muted">{dish.description}</p>
          <div className="row between dish-actions"><strong>{money(dish.price,menu.currency)}</strong>{!preview&&<Button onClick={()=>setItem(dish)} disabled={!dish.available||blocked}><Plus size={16}/> Add</Button>}</div></div>
        </article>)}</div></section>;
      })}
      {!preview&&<section id="guest-tracking" className="guest-category"><h2>Your orders</h2>
        {menu.orders.length?menu.orders.map(order=><article className="card tracking" key={order.id}><div className="row between"><strong>Order #{order.number}</strong><span className={'status status-'+order.status.toLowerCase()}>{order.status}</span></div><ol aria-label="Order progress">{stages.map((stage,i)=><li key={stage} className={i<=stages.indexOf(order.status)?'done':''}>{stage}</li>)}</ol><ul className="plain-list">{order.lines.map((line,index)=><li key={index}>{line.qty}× {line.name}</li>)}</ul></article>):<p className="muted">Orders you place from this browser appear here.</p>}
      </section>}
    </main>
    {count>0&&<div className="guest-cart-bar"><Button variant="dark" onClick={()=>{setFailure('');setCart(true)}}><ShoppingBag size={18}/> View order · {count} {count===1?'item':'items'} <strong>{money(amount,menu.currency)}</strong></Button></div>}
    {item&&<ItemDialog item={item} currency={menu.currency} close={()=>setItem(null)} add={(qty,options)=>add(item,qty,options)}/>}
    {cart&&<Dialog title="Review your order" close={()=>{if(!busy)setCart(false)}}>
      <div className="form-stack">{basket.map(row=><div className="row between cart-line" key={row.key}><div><strong>{row.name}</strong><p className="muted">{row.labels.join(', ')}</p><span>{money(row.price,menu.currency)}</span></div><div className="row quantity"><Button aria-label={'Remove one '+row.name} disabled={busy} onClick={()=>{setBasket(rows=>rows.flatMap(r=>r.key!==row.key?[r]:r.qty>1?[{...r,qty:r.qty-1}]:[]));setRequestId('')}}><Minus size={15}/></Button><span>{row.qty}</span><Button aria-label={'Add one '+row.name} disabled={busy||row.qty===30} onClick={()=>{setBasket(rows=>rows.map(r=>r.key===row.key?{...r,qty:r.qty+1}:r));setRequestId('')}}><Plus size={15}/></Button></div></div>)}
      <label>Cooking instructions <textarea maxLength={500} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);setRequestId('')}} placeholder="Anything the kitchen should know?"/></label>
      <div className="row between"><strong>Total</strong><strong>{money(amount,menu.currency)}</strong></div>
      {failure&&<p className="notice error" role="alert">{failure}</p>}
      <Button variant="dark" disabled={busy||!basket.length||blocked} onClick={()=>void submit('order')}><ChefHat size={18}/>{busy?'Sending…':'Confirm order'}</Button></div>
    </Dialog>}
  </div>;
}
export function ItemDialog({item,currency,close,add}:{item:Item;currency:string;close:()=>void;add:(qty:number,options:string[])=>void}){
  const [qty,setQty]=useState(1),[variant,setVariant]=useState(''),[addons,setAddons]=useState<string[]>([]);
  const selected=[...(variant?[variant]:[]),...addons];
  const price=item.price+item.options.filter(o=>selected.includes(o.id)).reduce((sum,o)=>sum+o.price,0);
  return <Dialog title={item.name} close={close}><div className="form-stack">
    {item.description&&<p className="muted">{item.description}</p>}
    {item.options.some(o=>o.group==='variant')&&<label>Variant<select value={variant} onChange={e=>setVariant(e.target.value)}><option value="">Standard</option>{item.options.filter(o=>o.group==='variant').map(o=><option key={o.id} value={o.id}>{o.name} · +{money(o.price,currency)}</option>)}</select></label>}
    {item.options.some(o=>o.group==='addon')&&<fieldset><legend>Add-ons</legend>{item.options.filter(o=>o.group==='addon').map(o=><label className="check" key={o.id}><input type="checkbox" checked={addons.includes(o.id)} onChange={e=>setAddons(prev=>e.target.checked?[...prev,o.id]:prev.filter(id=>id!==o.id))}/>{o.name} · +{money(o.price,currency)}</label>)}</fieldset>}
    <div className="row between"><span>Quantity</span><div className="row quantity"><Button aria-label="Decrease quantity" disabled={qty<=1} onClick={()=>setQty(qty-1)}><Minus size={16}/></Button><span>{qty}</span><Button aria-label="Increase quantity" disabled={qty>=30} onClick={()=>setQty(qty+1)}><Plus size={16}/></Button></div></div>
    <Button variant="dark" onClick={()=>add(qty,selected)}>Add to order · {money(price*qty,currency)}</Button>
  </div></Dialog>;
}
