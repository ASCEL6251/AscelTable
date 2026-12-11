import type { CSSProperties, ReactNode } from 'react';
import '../../styles/skeleton.css';

/** One shimmering placeholder block. */
export function Sk({ w, h, r, className = '', style }: { w?: number | string; h?: number | string; r?: number | string; className?: string; style?: CSSProperties }) {
  return <span aria-hidden="true" className={'sk ' + className} style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

/** Placeholder rows of a list (devices, members, QR codes…). */
export function ListSkeleton({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return <div className="sk-list" role="status" aria-label={label}>
    {Array.from({ length: rows }, (_, i) => <div className="sk-row" key={i}>
      <Sk w={36} h={36} r={10} />
      <div className="sk-grow sk-stack" style={{ gap: 7 }}><Sk className="sk-line" w={`${58 - (i % 3) * 9}%`} /><Sk className="sk-line" w="32%" h={10} /></div>
      <Sk w={64} h={28} className="sk-pill" />
    </div>)}
  </div>;
}

/** Placeholder stat cards plus a chart block, for reports. */
export function ReportSkeleton() {
  return <div className="sk-view" role="status" aria-label="Loading report">
    <div className="sk-cards">{[0, 1, 2, 3].map((i) => <div className="sk-card" key={i}><Sk className="sk-line" w="50%" h={10} /><Sk w="70%" h={26} /></div>)}</div>
    <Sk h={220} r={12} />
    <ListSkeleton rows={3} label="Loading report rows" />
  </div>;
}

/** Placeholder for a whole screen inside the workspace. */
export function ViewSkeleton() {
  return <div className="sk-view" role="status" aria-label="Loading">
    <div className="sk-head"><Sk className="sk-title" /><Sk w={110} h={36} r={10} /></div>
    <div className="sk-cards">{[0, 1, 2].map((i) => <div className="sk-card" key={i}><Sk className="sk-line" w="45%" h={10} /><Sk w="65%" h={24} /></div>)}</div>
    <ListSkeleton rows={5} />
  </div>;
}

/** Placeholder for the 2D plan / 3D room canvas. */
export function RoomSkeleton({ text = 'Building the room…' }: { text?: string }) {
  return <div className="sk-room" role="status" aria-label={text}><Sk /><span>{text}</span></div>;
}

/** Full-page placeholder shaped like the workspace, used while the app boots. */
export function AppSkeleton({ caption }: { caption?: ReactNode }) {
  return <div className="sk-app" role="status" aria-label="Opening AscelTable">
    <aside className="sk-side">
      <div className="sk-brand"><img src="/mark.svg" alt="" width={30} height={30} /><Sk className="sk-line" w={90} /></div>
      {[72, 60, 80, 54, 66, 58, 70].map((w, i) => <Sk key={i} h={30} r={8} w={`${w}%`} />)}
    </aside>
    <main className="sk-main">
      <div className="sk-head"><Sk className="sk-title" /><div className="sk-row"><Sk w={36} h={36} className="sk-circle" /><Sk w={96} h={36} r={10} /></div></div>
      {caption && <div className="sk-caption">{caption}</div>}
      <div className="sk-cards">{[0, 1, 2, 3, 4, 5].map((i) => <div className="sk-card" key={i}><Sk w={34} h={34} r={9} /><Sk className="sk-line" w="55%" /><Sk className="sk-line" w="35%" h={10} /></div>)}</div>
      <ListSkeleton rows={4} />
    </main>
  </div>;
}

/** Placeholder shaped like the guest menu. */
export function GuestMenuSkeleton() {
  return <div className="sk-guest" role="status" aria-label="Loading the menu">
    <div className="sk-row"><Sk w={44} h={44} r={12} /><div className="sk-grow sk-stack" style={{ gap: 7 }}><Sk className="sk-title" w="55%" /><Sk className="sk-line" w="30%" h={10} /></div></div>
    <div className="sk-chips">{[70, 90, 64, 82, 60].map((w, i) => <Sk key={i} w={w} h={34} className="sk-pill" style={{ flex: 'none' }} />)}</div>
    {[0, 1, 2, 3, 4].map((i) => <div className="sk-dish" key={i}>
      <div className="sk-stack"><Sk className="sk-line" w="62%" h={14} /><Sk className="sk-line" w="90%" h={10} /><Sk className="sk-line" w="70%" h={10} /><Sk className="sk-line" w={56} h={14} /></div>
      <Sk w={92} h={92} r={12} />
    </div>)}
  </div>;
}
