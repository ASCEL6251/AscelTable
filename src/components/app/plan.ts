import type { Area, Fixture } from '../../lib/types';
import type { Layout, Table, Fixture as PlanFixture } from '../../lib/model';

/** Adapts AscelTable areas/fixtures to the floor-plan renderer's layout model. */
export function toPlan(area: Area, fixtures: Fixture[], statuses: { table: Fixture; order?: { id: string; status: string; opened_at: string } }[] = []) {
  const objects: PlanFixture[] = fixtures.map((f) => ({
    id: f.id, kind: (f.kind === 'booth' ? 'rectangle' : f.kind === 'bar' ? 'counter' : f.kind === 'plant' ? 'partition' : f.kind) as PlanFixture['kind'],
    x: Number(f.x), y: Number(f.y), w: Number(f.w), h: Number(f.h), angle: Number(f.angle), label: f.label, seats: f.seats, section: area.name, material: f.color,
  }));
  const layout: Layout = { width: Number(area.width), depth: Number(area.depth), floor: area.floor, sections: [area.name], objects };
  const tables: Table[] = statuses.map((s) => ({ id: s.table.id, label: s.table.label, seats: s.table.seats, visit_id: s.order?.id ?? null, bill: s.order?.status === 'billing' ? true : null, opened_at: s.order?.opened_at ?? null, section: area.name }));
  return { layout, tables };
}
