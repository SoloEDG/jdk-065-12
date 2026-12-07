import type { Kind, Point, Tile } from '../../../shared/document';

/** 现场工况：标准可执行 / 固定夹具封挡 / 库存缺料 */
export type SiteMode = 'standard' | 'locked' | 'short';

export type StrategyId = 'clear' | 'flow' | 'search' | 'naive';

export type RoleId = 'A' | 'B' | 'C' | 'D' | 'E';

/** 砖形签名：砖型 + 最长边（世界坐标，保留 4 位小数） */
export type ShapeSig = { kind: Kind; long: number; key: string };

export type EdgeRef = { index: number; a: Point; b: Point; length: number; key: string };

/** 空位：外部抽出口(mouth) 或 拆砖后形成的单元空位(cell:<Role>) */
export type Vacancy = {
  id: string;
  kind: 'mouth' | 'cell';
  label: string;
  at: Point;
  role?: RoleId;
};

/** 每一块实际砖的现场档案 */
export type ReworkBrick = {
  role: RoleId;
  /** 工单内砖号，如 R01-D */
  code: string;
  /** 实物序列号，如 B-2104 */
  serial: string;
  /** 对应黄金细分几何节点 id */
  tileId: string;
  kind: Kind;
  points: [Point, Point, Point];
  depth: number;
  shape: ShapeSig;
  /** 是否已胶接 */
  glued: boolean;
  /** 调查记录：可抓取的边（边索引） */
  grips: number[];
  /** 唯一允许抽出的空位 id */
  exitId: string;
  /** 落在区域外边界上的边索引 */
  outerEdges: number[];
  edges: EdgeRef[];
  center: Point;
  /** 该砖外缘上的夹具（若有） */
  fixtureId?: string;
};

/** 终态目标槽位：新组合中恰好填满原区的一块整砖 */
export type TargetSlot = {
  slotId: 'P' | 'Q';
  tileId: string;
  label: string;
  kind: Kind;
  points: [Point, Point, Point];
  shape: ShapeSig;
  /** 几何上被该槽覆盖、必须先拆出的现装砖角色 */
  covers: RoleId[];
  /** 封挡该槽装入通道的夹具 */
  fixtureId?: string;
  edges: EdgeRef[];
  center: Point;
};

/** 库存实物砖：只允许使用实际已归还（在库）的整砖 */
export type StockItem = {
  uid: string;
  code: string;
  shape: ShapeSig;
  origin: 'returned-stock' | 'job-returned';
  note: string;
};

export type Fixture = {
  id: string;
  code: string;
  name: string;
  at: Point;
  /** 夹具所在边（绘制与定位用） */
  edge: EdgeRef;
  /** 封挡对象：某块现装砖的抽出，或某目标槽的装入 */
  blocks: { type: 'remove'; ref: RoleId } | { type: 'install'; ref: 'P' | 'Q' };
  /** 是否可松脱/移除（固定锚固夹具为 false） */
  removable: boolean;
  /** 拆除该覆盖砖后夹具才暴露、可松脱 */
  releaseAfter?: RoleId;
  locked: boolean;
};

/** 支撑桥关系：bridge 砖拆除时，carried 砖仍在位，必须先上临时支撑 */
export type SupportBridge = {
  id: string;
  code: string;
  label: string;
  bridge: RoleId;
  carried: RoleId;
  at: Point;
  edgeKey: string;
};

export type ReworkJob = {
  regionIndex: number;
  regionCode: string;
  regionLabel: string;
  site: SiteMode;
  siteLabel: string;
  siteNote: string;
  region: Tile;
  bricks: ReworkBrick[];
  byRole: Record<RoleId, ReworkBrick>;
  slots: TargetSlot[];
  stock: StockItem[];
  vacancies: Vacancy[];
  fixtures: Fixture[];
  bridges: SupportBridge[];
  supportUnits: number;
  /** 区域外、保持不动的同层级邻区砖（背景接缝） */
  contextTiles: Tile[];
  allTiles: Tile[];
  areaCurrent: number;
  areaTarget: number;
};

export type ActionType =
  | 'support'
  | 'unsupport'
  | 'debond'
  | 'releaseFixture'
  | 'remove'
  | 'install';

export type PlanStep = {
  n: number;
  type: ActionType;
  title: string;
  detail: string;
  durationMin: number;
  brickRole?: RoleId;
  slotId?: 'P' | 'Q';
  fixtureId?: string;
  bridgeId?: string;
  itemUid?: string;
  itemCode?: string;
  at?: Point;
  /** 该步必须满足/兑现的关键约束 */
  gate?: string;
};

export type ObstructionKind =
  | 'support-bridge-cut'
  | 'fixture-block'
  | 'inventory-shortage'
  | 'support-capacity'
  | 'exit-occupied'
  | 'grip-missing'
  | 'glue-unreleased'
  | 'cycle'
  | 'unknown';

export type Obstruction = {
  kind: ObstructionKind;
  title: string;
  /** 已执行到第几步（0 = 第一个动作前） */
  stepIndex: number;
  entity: string;
  location: string;
  reason: string;
  evidence: string[];
  remedy: string;
  attempted?: string;
};

export type PlanMetrics = {
  steps: number;
  removals: number;
  installs: number;
  supports: number;
  unsupports: number;
  debonds: number;
  fixtureReleases: number;
  minutes: number;
  maxActiveSupports: number;
};

export type Plan = {
  strategy: StrategyId;
  strategyLabel: string;
  strategyDesc: string;
  ok: boolean;
  steps: PlanStep[];
  obstruction?: Obstruction;
  metrics: PlanMetrics;
  /** 穷举搜索是否确认存在任意可行序列 */
  searchConfirmed?: boolean;
};

/** 逐步回放得到的现场状态 */
export type ViewState = {
  removed: RoleId[];
  debonded: RoleId[];
  releasedFixtures: string[];
  activeSupports: string[];
  installedSlots: Array<'P' | 'Q'>;
  assignments: Record<'P' | 'Q', { uid: string; code: string } | null>;
  pool: StockItem[];
};

export type FocusRef = { kind: 'brick'; role: RoleId } | { kind: 'slot'; slotId: 'P' | 'Q' };

export type SeamStatus =
  | 'intact-glued'
  | 'intact'
  | 'outer-held'
  | 'context-kept'
  | 'opened-vacancy'
  | 'new-seam'
  | 'removed-ghost';

export type SeamRow = {
  edgeIndex: number;
  length: number;
  a: Point;
  b: Point;
  counterpart: string;
  status: SeamStatus;
  statusLabel: string;
  note: string;
};
