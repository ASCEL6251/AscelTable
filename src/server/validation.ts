import { z } from 'zod';
import { kinds,stages } from '../lib/model';
export const id=z.uuid();
const label=z.string().trim().min(1).max(100);
const hex=z.string().regex(/^#[0-9a-f]{6}$/i);
const url=z.union([z.literal(''),z.url({protocol:/^https?$/}),z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).max(750000)]);
const picture=url;
export const profile=z.object({
  name:label,address:z.string().max(500),business:z.string().max(1000),logo:picture,color:hex,
  currency:z.string().refine(v=>/^[A-Z]{3}$/.test(v)&&Intl.supportedValuesOf('currency').includes(v),'Use a valid ISO currency code.'),
  hours:z.string().max(300),waiter:z.boolean(),kitchen:z.boolean(),confirm:z.boolean(),qrOpenOnly:z.boolean().default(false),sound:z.boolean(),active:z.boolean(),
  capacity:z.number().int().min(1).max(10000),qrNote:z.string().max(200),waiterClose:z.boolean(),waiterBill:z.boolean(),
  timezone:z.string().refine(v=>{try{new Intl.DateTimeFormat('en',{timeZone:v});return true}catch{return false}},'Use a valid IANA time zone.'),
});
const fixture=z.object({id,kind:z.enum(kinds),x:z.number().min(0).max(100),y:z.number().min(0).max(100),w:z.number().min(.15).max(100),h:z.number().min(.15).max(100),angle:z.number().min(-360).max(360),label,section:label,material:hex,seats:z.number().int().min(0).max(50)});
export const layout=z.object({width:z.number().min(2).max(100),depth:z.number().min(2).max(100),floor:hex,sections:z.array(label).min(1).max(60),objects:z.array(fixture).max(350)}).refine(l=>new Set(l.objects.map(o=>o.id)).size===l.objects.length && new Set(l.sections).size===l.sections.length && l.objects.every(o=>o.x<=l.width&&o.y<=l.depth&&l.sections.includes(o.section)),'Each object needs a unique ID and a position within a valid section.');
const option=z.object({id,name:label,price:z.number().int().min(0).max(10000000),group:z.enum(['variant','addon'])});
export const category=z.object({id,name:label,position:z.number().int().min(0).max(10000)});
export const item=z.object({id,category_id:id,name:label,description:z.string().max(1500),image:picture,price:z.number().int().min(0).max(10000000),dietary:z.enum(['Vegetarian','Non-vegetarian','']),available:z.boolean(),options:z.array(option).max(25).refine(a=>new Set(a.map(o=>o.id)).size===a.length),position:z.number().int().min(0).max(10000)});
export const credentials=z.object({email:z.email().max(254).transform(v=>v.toLowerCase()),password:z.string().min(10).max(128)});
export const signup=credentials.extend({name:label,restaurant:label.optional(),invite:z.string().max(100).optional()});
export const orderInput=z.object({requestId:id,expectedTotal:z.number().int().min(0).max(2000000000).optional(),note:z.string().max(500),lines:z.array(z.object({id,qty:z.number().int().min(1).max(30),options:z.array(id).max(25)})).min(1).max(30)});
export const orderStatus=z.object({id,status:z.enum(stages)});
