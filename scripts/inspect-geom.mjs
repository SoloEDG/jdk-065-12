// Self-contained geometry inspection for the rework planner design.
// Mirrors src/features/tiles/lib/subdivide.ts + src/features/growth/model/seed.ts
const PHI = (1 + Math.sqrt(5)) / 2;
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const len = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pk = (p) => p.x.toFixed(5) + ',' + p.y.toFixed(5);
const ekey = (a, b) => [pk(a), pk(b)].sort().join('|');

function subdivide(tile) {
  const [a, b, c] = tile.points;
  const data = tile.kind === 'slender'
    ? (() => { const p = mix(a, b, 1 / PHI); return [
        { kind: 'slender', points: [c, p, b] },
        { kind: 'broad', points: [p, c, a] },
      ]; })()
    : (() => { const q = mix(b, a, 1 / PHI), r = mix(b, c, 1 / PHI); return [
        { kind: 'broad', points: [r, c, a] },
        { kind: 'broad', points: [q, r, b] },
        { kind: 'slender', points: [r, q, a] },
      ]; })();
  return data.map((part, i) => ({ ...part, id: tile.id + '.' + i, parent: tile.id, depth: tile.depth + 1 }));
}

function makeTiling(generation) {
  let tiles = Array.from({ length: 10 }, (_, i) => {
    let b = { x: Math.cos((2 * i - 1) * Math.PI / 10), y: Math.sin((2 * i - 1) * Math.PI / 10) };
    let c = { x: Math.cos((2 * i + 1) * Math.PI / 10), y: Math.sin((2 * i + 1) * Math.PI / 10) };
    if (i % 2 === 0) [b, c] = [c, b];
    return { id: 'r' + i, kind: 'slender', points: [{ x: 0, y: 0 }, b, c], parent: null, depth: 0 };
  });
  for (let d = 0; d < generation; d++) tiles = tiles.flatMap(subdivide);
  return tiles;
}

const gen = Number(process.argv[2] ?? 2);
const ri = Number(process.argv[3] ?? 0);
const all = makeTiling(gen);
const root = makeTiling(0)[ri];
console.log('ROOT r' + ri, 'points', root.points.map(p => `(${p.x.toFixed(4)},${p.y.toFixed(4)})`));
console.log('root edges:', root.points.map((a, i) => {
  const b = root.points[(i + 1) % 3];
  return `${i}: ${len(a, b).toFixed(4)} [${pk(a)} -> ${pk(b)}] key=${ekey(a, b)}`;
}));
const leaves = all.filter(t => t.id.startsWith('r' + ri + '.'));
console.log(`\nsector R${ri} leaves at depth ${gen}: ${leaves.length}`);
const edgeOwner = new Map();
for (const t of leaves) for (let i = 0; i < 3; i++) {
  const a = t.points[i], b = t.points[(i + 1) % 3];
  const k = ekey(a, b);
  if (!edgeOwner.has(k)) edgeOwner.set(k, []);
  edgeOwner.get(k).push({ tile: t.id, kind: t.kind, i, len: len(a, b) });
}
for (const t of leaves) {
  console.log(`\n${t.id} [${t.kind}] depth=${t.depth}`);
  t.points.forEach((p, i) => console.log(`   v${i} (${p.x.toFixed(4)},${p.y.toFixed(4)})`));
  for (let i = 0; i < 3; i++) {
    const a = t.points[i], b = t.points[(i + 1) % 3];
    const owners = edgeOwner.get(ekey(a, b));
    const others = owners.filter(o => o.tile !== t.id);
    let cls;
    const rootEdge = root.points.some((ra, j) => {
      const rb = root.points[(j + 1) % 3];
      return ekey(ra, rb) === ekey(a, b);
    });
    if (rootEdge) cls = 'ON-ROOT-BOUNDARY';
    else if (others.length) cls = `SHARED<-${others.map(o => o.tile + '(e' + o.i + ',L' + o.len.toFixed(3) + ')').join(',')}`;
    else cls = 'INTERNAL-ONLY?';
    console.log(`   e${i} L=${len(a, b).toFixed(4)} ${cls}`);
  }
}
// target antichain: depth-1 children of root
const d1 = subdivide(root);
console.log('\nTARGET coarse slots (depth1):');
for (const t of d1) console.log(t.id, t.kind, 'edges', t.points.map((a, i) => len(a, t.points[(i + 1) % 3]).toFixed(4)).join(','));
