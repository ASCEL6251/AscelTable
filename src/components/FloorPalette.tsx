import { Armchair, BrickWall, ChefHat, Circle, DoorClosed, DoorOpen, GripVertical, PanelTop, RectangleHorizontal, SeparatorHorizontal, Square } from 'lucide-react';
import type { Fixture } from '../lib/model';

export const fixtureDragType='application/x-ascelstack-fixture';
export const tableShapes=['round','square','rectangle'] as const;
const structure=['wall','partition','entrance','exit','counter','kitchen'] as const;
export const fixtureLabels={round:'Round table',square:'Square table',rectangle:'Rectangular table',chair:'Chair',wall:'Wall',partition:'Partition',entrance:'Entrance',exit:'Exit',kitchen:'Kitchen',counter:'Counter'};
const icons={round:Circle,square:Square,rectangle:RectangleHorizontal,chair:Armchair,wall:BrickWall,partition:SeparatorHorizontal,entrance:DoorOpen,exit:DoorClosed,kitchen:ChefHat,counter:PanelTop};
type Kind=Fixture['kind'];

export function FloorPalette({add,disabled}:{add:(kind:Kind)=>void;disabled:boolean}){
  function group(label:string,items:readonly Kind[]){
    return <div className="fixture-group" role="group" aria-label={label}>
      <span className="fixture-group-label">{label}</span>
      {items.map(kind=>{
        const Icon=icons[kind];
        return <button key={kind} type="button" draggable={!disabled} disabled={disabled}
          title={'Click to add or drag '+fixtureLabels[kind].toLowerCase()+' onto the plan'}
          onClick={()=>add(kind)}
          onDragStart={event=>{
            event.dataTransfer.setData(fixtureDragType,kind);
            event.dataTransfer.effectAllowed='copy';
          }}>
          <Icon size={16}/><span>{fixtureLabels[kind]}</span>
        </button>;
      })}
    </div>;
  }
  return <div className="fixture-palette">
    <p className="fixture-hint"><GripVertical size={16}/> Drag onto the plan or tap to add</p>
    <div className="fixture-groups">
      {group('Furniture',[...tableShapes,'chair'])}
      {group('Room',structure)}
    </div>
    {disabled&&<p className="muted">The floor plan has reached its 350-object limit.</p>}
  </div>;
}
