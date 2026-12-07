import type { Point, Tile } from '../../../shared/document';
import { cross } from '../../../shared/geometry';
import { makeTiling } from '../../growth';
import { subdivide } from '../../tiles';
import {
  edgeRefs, midpoint, mouthPoint, rootEdgeIndex, shapeOf,
} from '../lib/geom';
import type {
  Fixture, ReworkBrick, ReworkJob, RoleId, SiteMode, StockItem,
  SupportBridge, TargetSlot, Vacancy,
} from './types';

export const SITE_META: Record<SiteMode, { label: string; note: string }> = {
  standard: {
    label: '标准工况 · 措施齐全',
    note: '两处夹具均可松脱，库存含 P/Q 两块目标整砖；按序列插入临时支撑、解胶与松夹即可完工。',
  },
  locked: {
    label: '夹具受阻 · 固定夹具',
    note: '下径向边 F-02 为锚固固定夹具、不可松脱，封挡 Q 长砖的唯一装入通道，终态不可达。',
  },
  short: {
    label: '库存缺口 · 缺大号长砖',
    note: '在库实际已归还砖中没有 Q 槽所需 broad / 长边 1.000 整砖；替下的小砖形状不能替代。',
  },
};

const ROLE_ORDER: RoleId[] = ['A', 'B', 'C', 'D', 'E'];

function triArea(points: [Point, Point, Point]) {
  return Math.abs(cross(points[0], points[1], points[2])) / 2;
}

function serial(ri: number, role: RoleId) {
  return `B-${3101 + ri * 10 + ROLE_ORDER.indexOf(role)}`;
}

function sharedEdge(a: ReworkBrick, b: ReworkBrick) {
  for (const ea of a.edges) for (const eb of b.edges) if (ea.key === eb.key) return ea;
  return null;
}

/**
 * 在同一块被选区域（十重对称的一个根扇区）上构建现场返工工单。
 * 现装 = 该扇区二级黄金细分的 5 块实际砖；
 * 终态 = 一级细分的 2 块整砖（P 锐角中号、Q 钝角长号），面积与外边界严格守恒。
 */
export function buildJob(regionIndex: number, site: SiteMode): ReworkJob {
  const ri = ((regionIndex % 10) + 10) % 10;
  const allTiles = makeTiling(2);
  const region = makeTiling(0)[ri];
  const regionCode = `R${String(ri + 1).padStart(2, '0')}`;
  const leaves = allTiles.filter(t => t.id.startsWith(`r${ri}.`));
  const d1 = subdivide(region);
  const pSlotTile = d1.find(t => t.kind === 'slender')!;
  const qSlotTile = d1.find(t => t.kind === 'broad')!;
  const pLeaves = leaves.filter(t => t.id.startsWith(`${pSlotTile.id}.`));
  const qLeaves = leaves.filter(t => t.id.startsWith(`${qSlotTile.id}.`));

  const rootEdges = edgeRefs(region.points);
  const chordKey = rootEdges[1].key; // 根扇区弦边（十边形外边）

  // 角色识别（按几何拓扑，兼容奇偶扇区镜像）
  const Btile = pLeaves.find(t => edgeRefs(t.points).some(e => e.key === chordKey))!;
  const Atile = pLeaves.find(t => t !== Btile)!;
  const shares = (t: Tile, u: Tile) => edgeRefs(t.points).some(e => edgeRefs(u.points).some(f => f.key === e.key));
  const Dtile = qLeaves.find(t => shares(t, Btile))!;
  const Etile = qLeaves.filter(t => t !== Dtile).find(t => shares(t, Atile))!;
  const Ctile = qLeaves.find(t => t !== Dtile && t !== Etile)!;
  const tileByRole: Record<RoleId, Tile> = { A: Atile, B: Btile, C: Ctile, D: Dtile, E: Etile };

  const bricks: ReworkBrick[] = ROLE_ORDER.map(role => {
    const t = tileByRole[role];
    const edges = edgeRefs(t.points);
    const outerEdges = edges.map((e, i) => (rootEdgeIndex(e, region.points) >= 0 ? i : -1)).filter(i => i >= 0);
    const center = {
      x: (t.points[0].x + t.points[1].x + t.points[2].x) / 3,
      y: (t.points[0].y + t.points[1].y + t.points[2].y) / 3,
    };
    return {
      role,
      code: `${regionCode}-${role}`,
      serial: serial(ri, role),
      tileId: t.id,
      kind: t.kind,
      points: t.points,
      depth: t.depth,
      shape: shapeOf(t.kind, t.points),
      glued: role === 'A' || role === 'B' || role === 'C' || role === 'E',
      grips: [],
      exitId: '',
      outerEdges,
      edges,
      center,
    };
  });
  const byRole = Object.fromEntries(bricks.map(b => [b.role, b])) as Record<RoleId, ReworkBrick>;

  // 抽出口（每个砖只有一个指定空位）与可抓取边记录
  const mouths: Vacancy[] = [];
  const addMouth = (id: string, label: string, b: ReworkBrick, edgeIndex: number) => {
    const e = b.edges[edgeIndex];
    mouths.push({ id, kind: 'mouth', label, at: mouthPoint(b.points, e) });
    return id;
  };
  const aOuter0 = byRole.A.outerEdges[0];
  const bChord = byRole.B.edges.findIndex(e => e.key === chordKey);
  const cRadial0 = byRole.C.outerEdges.find(i => rootEdgeIndex(byRole.C.edges[i], region.points) === 0) ?? byRole.C.outerEdges[0];
  const dOuter2 = byRole.D.outerEdges[0];

  byRole.A.exitId = addMouth('MO-A', `${byRole.A.code} 径向边抽出口`, byRole.A, aOuter0);
  byRole.A.grips = [aOuter0];
  byRole.B.exitId = addMouth('MO-B', `${byRole.B.code} 弦边主抽出口`, byRole.B, bChord);
  byRole.B.grips = [bChord];
  byRole.C.exitId = addMouth('MO-C', `${byRole.C.code} 内径向抽出口`, byRole.C, cRadial0);
  byRole.C.grips = [...byRole.C.outerEdges];
  byRole.D.exitId = addMouth('MO-D', `${byRole.D.code} 下径向抽出口`, byRole.D, dOuter2);
  byRole.D.grips = [dOuter2];
  byRole.E.exitId = 'cell:C';
  const ecShared = sharedEdge(byRole.E, byRole.C);
  byRole.E.grips = [byRole.E.edges.findIndex(e => e.key === ecShared?.key)].filter(i => i >= 0);

  // 单元空位（拆砖后形成）
  for (const b of bricks) mouths.push({ id: `cell:${b.role}`, kind: 'cell', label: `${b.code} 拆出后的单元空位`, at: b.center, role: b.role });
  const vacancies = mouths;

  // 目标终态槽位
  const slots: TargetSlot[] = [
    {
      slotId: 'P', tileId: pSlotTile.id, label: '新组合 P · 锐角中号整砖',
      kind: pSlotTile.kind, points: pSlotTile.points, shape: shapeOf(pSlotTile.kind, pSlotTile.points),
      covers: ['A', 'B'], edges: edgeRefs(pSlotTile.points), center: {
        x: (pSlotTile.points[0].x + pSlotTile.points[1].x + pSlotTile.points[2].x) / 3,
        y: (pSlotTile.points[0].y + pSlotTile.points[1].y + pSlotTile.points[2].y) / 3,
      },
    },
    {
      slotId: 'Q', tileId: qSlotTile.id, label: '新组合 Q · 钝角长号整砖（长边 1.000）',
      kind: qSlotTile.kind, points: qSlotTile.points, shape: shapeOf(qSlotTile.kind, qSlotTile.points),
      covers: ['C', 'D', 'E'], fixtureId: 'F2', edges: edgeRefs(qSlotTile.points), center: {
        x: (qSlotTile.points[0].x + qSlotTile.points[1].x + qSlotTile.points[2].y) / 3,
        y: (qSlotTile.points[0].y + qSlotTile.points[1].y + qSlotTile.points[2].y) / 3,
      },
    },
  ];

  // 库存：只含实际已归还的整砖（含两块目标料 + 两块其他退回料）
  const stock: StockItem[] = [
    { uid: 'STK-P', code: `KC-P-${regionCode}`, shape: slots[0].shape, origin: 'returned-stock', note: '库房在库 · 上一工单实际归还的锐角中号整砖' },
    { uid: 'STK-X1', code: `KC-X1-${regionCode}`, shape: byRole.B.shape, origin: 'returned-stock', note: '库房在库 · 其他工单实际归还的钝角中号整砖' },
    { uid: 'STK-X2', code: `KC-X2-${regionCode}`, shape: byRole.A.shape, origin: 'returned-stock', note: '库房在库 · 其他工单实际归还的锐角小号整砖' },
  ];
  if (site !== 'short') {
    stock.push({ uid: 'STK-Q', code: `KC-Q-${regionCode}`, shape: slots[1].shape, origin: 'returned-stock', note: '库房在库 · 上一工单实际归还的钝角长号整砖（Q 槽同形）' });
  }

  // 夹具
  const bChordEdge = byRole.B.edges[bChord];
  const f1: Fixture = {
    id: 'F1', code: 'J-F1', name: '弦边快拆夹具', at: midpoint(bChordEdge), edge: bChordEdge,
    blocks: { type: 'remove', ref: 'B' }, removable: true, releaseAfter: 'A', locked: false,
  };
  const rootLowerEdge = rootEdges[2];
  const f2: Fixture = {
    id: 'F2', code: 'J-F2',
    name: site === 'locked' ? '下径向锚固固定夹具' : '下径向快拆夹具',
    at: midpoint(rootLowerEdge), edge: rootLowerEdge,
    blocks: { type: 'install', ref: 'Q' },
    removable: site !== 'locked', releaseAfter: 'D', locked: site === 'locked',
  };
  byRole.B.fixtureId = 'F1';
  byRole.D.fixtureId = 'F2';
  const fixtures = [f1, f2];

  // 支撑桥关系（现场调查标注）
  const bridge = (id: string, code: string, label: string, b: RoleId, c: RoleId): SupportBridge => {
    const e = sharedEdge(byRole[b], byRole[c])!;
    return { id, code, label, bridge: b, carried: c, at: midpoint(e), edgeKey: e.key };
  };
  const bridges: SupportBridge[] = [
    bridge('BR1', '桥-1', 'C→E：C 是 E 的支撑桥，先拆 C 必须先顶撑 E', 'C', 'E'),
    bridge('BR2', '桥-2', 'A→B：A 是 B 的支撑桥，先拆 A 必须先顶撑 B', 'A', 'B'),
    bridge('BR3', '桥-3', 'D→B（跨子区）：D 拆出时 B 若仍在位，必须先顶撑', 'D', 'B'),
  ];

  return {
    regionIndex: ri,
    regionCode,
    regionLabel: `${regionCode} 扇区 · 黄金十重对称单元`,
    site,
    siteLabel: SITE_META[site].label,
    siteNote: SITE_META[site].note,
    region,
    bricks,
    byRole,
    slots,
    stock,
    vacancies,
    fixtures,
    bridges,
    supportUnits: 2,
    contextTiles: allTiles.filter(t => !leaves.some(l => l.id === t.id)),
    allTiles,
    areaCurrent: bricks.reduce((s, b) => s + triArea(b.points), 0),
    areaTarget: slots.reduce((s, s2) => s + triArea(s2.points), 0),
  };
}
