// Rubik's Cube solver: Kociemba two-phase search with anytime length tightening.
// Reads MAKEFUN_INPUT_DIR/<id>/cube.txt (54 facelets, order U,R,F,D,L,B) and writes
// MAKEFUN_OUTPUT_DIR/<id>/solution.txt with the solution in half-turn metric.
// Deterministic: all search budgets are node counts, never wall-clock time.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- cubie model (the competition's cube: cubejs/Kociemba conventions) ----------
// Faces: 0=U 1=R 2=F 3=D 4=L 5=B. A move index is face*3 + p, p: 0 = quarter CW, 1 = half, 2 = CCW.
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], [4, 1, 2, 0, 7, 5, 6, 3], [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4], [0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], [2, 0, 0, 1, 1, 0, 0, 2], [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 0, 0, 2, 1, 0], [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
const FACE_NAME = 'URFDLB';
const MOVE_NAME: string[] = [];
for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) MOVE_NAME.push(FACE_NAME[f] + (p === 0 ? '' : p === 1 ? '2' : "'"));

// A cubie cube is a flat array [cp(8), co(8), ep(12), eo(12)].
type Cubie = Int8Array;
function identityCubie(): Cubie {
  const c = new Int8Array(40);
  for (let i = 0; i < 8; i++) c[i] = i;
  for (let i = 0; i < 12; i++) c[16 + i] = i;
  return c;
}
// out = a * b, with the competition cube's multiply: the cubie at each position comes from b's slot.
function multiply(a: Cubie, b: Cubie, out: Cubie): Cubie {
  const cp = new Int8Array(8), co = new Int8Array(8), ep = new Int8Array(12), eo = new Int8Array(12);
  for (let to = 0; to < 8; to++) { const from = b[to]; cp[to] = a[from]; co[to] = (a[8 + from] + b[8 + to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = b[16 + to]; ep[to] = a[16 + from]; eo[to] = (a[28 + from] + b[28 + to]) % 2; }
  out.set(cp, 0); out.set(co, 8); out.set(ep, 16); out.set(eo, 28);
  return out;
}
const MOVES: Cubie[] = [];
{
  const tmp = identityCubie();
  for (let f = 0; f < 6; f++) {
    const base = identityCubie();
    for (let i = 0; i < 8; i++) { base[i] = BASIC_CP[f][i]; base[8 + i] = BASIC_CO[f][i]; }
    for (let i = 0; i < 12; i++) { base[16 + i] = BASIC_EP[f][i]; base[28 + i] = BASIC_EO[f][i]; }
    let cur = identityCubie();
    for (let p = 0; p < 3; p++) { cur = multiply(cur, base, tmp).slice() as Int8Array; MOVES.push(cur); }
  }
}
function applyMoves(c: Cubie, moves: number[]): Cubie {
  let cur = c.slice() as Int8Array; const tmp = identityCubie();
  for (const m of moves) cur = multiply(cur, MOVES[m], tmp).slice() as Int8Array;
  return cur;
}
function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c[i] !== i || c[8 + i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c[16 + i] !== i || c[28 + i] !== 0) return false;
  return true;
}
function invertCubie(c: Cubie): Cubie {
  const inv = identityCubie();
  for (let i = 0; i < 8; i++) { inv[c[i]] = i; inv[8 + c[i]] = (3 - c[8 + i]) % 3; }
  for (let i = 0; i < 12; i++) { inv[16 + c[16 + i]] = i; inv[28 + c[16 + i]] = c[28 + i]; }
  return inv;
}
function invertMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) { const m = moves[i]; out.push(m - (m % 3) + ((2 - (m % 3)) % 3)); }
  return out;
}

// ---------- facelet string -> cubie ----------
const CF = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const CCOL = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EF = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const ECOL = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
function fromFacelets(s: string): Cubie {
  const c = identityCubie();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (let k = 0; k < 3; k++) { const ch = s[CF[i][k]]; if (ch === 'U' || ch === 'D') ori = k; }
    const a = s[CF[i][ori]], b = s[CF[i][(ori + 1) % 3]], d = s[CF[i][(ori + 2) % 3]];
    const name = a + b + d;
    let j = 0; while (CCOL[j] !== name) j++;
    c[i] = j; c[8 + i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = 0;
    while (true) { const n = ECOL[j]; if ((n[0] === a && n[1] === b) || (n[0] === b && n[1] === a)) break; j++; }
    c[16 + i] = j; c[28 + i] = ECOL[j][0] === a ? 0 : 1;
  }
  return c;
}

// ---------- whole-cube rotations (extra phase-1 axes) ----------
// Rotating the cube and renaming colours by where each face moved to describes
// the same cube in a rotated frame (a conjugation): a legal state whose
// two-phase splits differ, so stubborn cubes get shorter solutions.
type V3 = [number, number, number];
const FACE_NORMALS: V3[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function stickerPoint(face: number, r: number, c: number): V3 {
  switch (face) {
    case 0: return [c - 1, 1, r - 1];
    case 1: return [1, 1 - r, 1 - c];
    case 2: return [c - 1, 1 - r, 1];
    case 3: return [c - 1, -1, 1 - r];
    case 4: return [-1, 1 - r, c - 1];
    default: return [1 - c, 1 - r, -1];
  }
}
function stickerIndex(face: number, p: V3): number {
  let r = 0, c = 0;
  switch (face) {
    case 0: r = p[2] + 1; c = p[0] + 1; break;
    case 1: r = 1 - p[1]; c = 1 - p[2]; break;
    case 2: r = 1 - p[1]; c = p[0] + 1; break;
    case 3: r = 1 - p[2]; c = p[0] + 1; break;
    case 4: r = 1 - p[1]; c = p[2] + 1; break;
    default: r = 1 - p[1]; c = 1 - p[0]; break;
  }
  return face * 9 + r * 3 + c;
}
const ROTS: ((v: V3) => V3)[] = [
  (v) => v,
  (v) => [v[0], -v[2], v[1]],
  (v) => [-v[1], v[0], v[2]],
];
const ROT_PERM: Int8Array[] = ROTS.map((rot) => {
  const perm = new Int8Array(54);
  for (let i = 0; i < 54; i++) {
    const face = Math.floor(i / 9), k = i % 9, r = Math.floor(k / 3), c = k % 3;
    const p2 = rot(stickerPoint(face, r, c));
    const n2 = rot(FACE_NORMALS[face]);
    const f2 = FACE_NORMALS.findIndex((n) => n[0] === n2[0] && n[1] === n2[1] && n[2] === n2[2]);
    perm[i] = stickerIndex(f2, p2);
  }
  return perm;
});
const ROT_PI: string[] = ['URFDLB', 'FRDBLU', 'LUFRDB'];
function rotateString(s: string, axis: number): string {
  if (axis === 0) return s;
  const perm = ROT_PERM[axis]; const out = new Array(54); const pi = ROT_PI[axis];
  for (let i = 0; i < 54; i++) out[perm[i]] = pi['URFDLB'.indexOf(s[i])];
  return out.join('');
}
const MAPF: number[][] = [[0, 1, 2, 3, 4, 5], [5, 1, 0, 2, 4, 3], [1, 3, 2, 4, 0, 5]];
function mapMovesBack(moves: number[], axis: number): number[] {
  if (axis === 0) return moves;
  const map = MAPF[axis];
  return moves.map((m) => map[Math.floor(m / 3)] * 3 + (m % 3));
}

// ---------- coordinates ----------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) { BINOM.push([]); for (let k = 0; k <= 12; k++) BINOM[n].push(k > n ? 0 : k === 0 || k === n ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]); }
function twistCoord(c: Cubie): number { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c[8 + i]; return t; }
function flipCoord(c: Cubie): number { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + c[28 + i]; return f; }
function sliceCoord(c: Cubie): number {
  let s = 0, k = 4;
  for (let i = 11; i >= 0; i--) if (c[16 + i] >= 8) { s += BINOM[i][k]; k--; }
  return s;
}
function permRank(p: ArrayLike<number>, n: number, off: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) { let cnt = 0; for (let j = i + 1; j < n; j++) if (p[off + j] < p[off + i]) cnt++; r += cnt * FACT[n - 1 - i]; }
  return r;
}
function cornCoord(c: Cubie): number { return permRank(c, 8, 0); }
function udCoord(c: Cubie): number { return permRank(c, 8, 16); }
function slicePermCoord(c: Cubie): number {
  const p = [c[24] - 8, c[25] - 8, c[26] - 8, c[27] - 8];
  return permRank(p, 4, 0);
}
function permUnrank(rank: number, n: number, base: number, out: Int8Array, off: number): void {
  const avail: number[] = []; for (let i = 0; i < n; i++) avail.push(base + i);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const idx = Math.floor(rank / f); rank -= idx * f; out[off + i] = avail.splice(idx, 1)[0]; }
}
function repTwist(t: number): Cubie { const c = identityCubie(); let sum = 0; for (let i = 6; i >= 0; i--) { c[8 + i] = t % 3; sum += c[8 + i]; t = Math.floor(t / 3); } c[15] = (3 - (sum % 3)) % 3; return c; }
function repFlip(f: number): Cubie { const c = identityCubie(); let sum = 0; for (let i = 10; i >= 0; i--) { c[28 + i] = f % 2; sum += c[28 + i]; f = Math.floor(f / 2); } c[39] = sum % 2; return c; }
function repSlice(s: number): Cubie {
  const c = identityCubie(); const pos: number[] = []; let k = 4;
  for (let i = 11; i >= 0 && k > 0; i--) if (s >= BINOM[i][k]) { pos.push(i); s -= BINOM[i][k]; k--; }
  pos.reverse();
  const inPos = new Set(pos); let e = 8, o = 0;
  for (let i = 0; i < 12; i++) c[16 + i] = inPos.has(i) ? e++ : o++;
  return c;
}
function repCorn(r: number): Cubie { const c = identityCubie(); permUnrank(r, 8, 0, c, 0); return c; }
function repUD(r: number): Cubie { const c = identityCubie(); permUnrank(r, 8, 0, c, 16); return c; }
function repSlicePerm(r: number): Cubie { const c = identityCubie(); permUnrank(r, 4, 8, c, 24); return c; }

// ---------- move tables and pruning tables (built once at startup) ----------
function buildMoveTable(size: number, rep: (n: number) => Cubie, coord: (c: Cubie) => number): Uint16Array {
  const t = new Uint16Array(size * 18); const tmp = identityCubie();
  for (let i = 0; i < size; i++) { const r = rep(i); for (let m = 0; m < 18; m++) t[i * 18 + m] = coord(multiply(r, MOVES[m], tmp)); }
  return t;
}
const twistMove = buildMoveTable(2187, repTwist, twistCoord);
const flipMove = buildMoveTable(2048, repFlip, flipCoord);
const sliceMove = buildMoveTable(495, repSlice, sliceCoord);
const cornMove = buildMoveTable(40320, repCorn, cornCoord);
const udMove = buildMoveTable(40320, repUD, udCoord);
const slicePermMove = buildMoveTable(24, repSlicePerm, slicePermCoord);
const SLICE_SOLVED = 494;
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U,U2,U',D,D2,D',R2,F2,L2,B2

function buildPruning(sizeA: number, sizeB: number, moveA: Uint16Array, moveB: Uint16Array, solvedA: number, solvedB: number, moves: number[]): Uint8Array {
  const dist = new Uint8Array(sizeA * sizeB).fill(255);
  const queue = new Int32Array(sizeA * sizeB); let qh = 0, qt = 0;
  const start = solvedA * sizeB + solvedB; dist[start] = 0; queue[qt++] = start;
  while (qh < qt) {
    const cur = queue[qh++]; const a = Math.floor(cur / sizeB), b = cur % sizeB; const d = dist[cur] + 1;
    for (const m of moves) {
      const na = moveA[a * 18 + m], nb = moveB[b * 18 + m];
      const nidx = na * sizeB + nb;
      if (dist[nidx] === 255) { dist[nidx] = d; queue[qt++] = nidx; }
    }
  }
  return dist;
}
const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);
const pruneTwistSlice = buildPruning(2187, 495, twistMove, sliceMove, 0, SLICE_SOLVED, ALL_MOVES);
const pruneFlipSlice = buildPruning(2048, 495, flipMove, sliceMove, 0, SLICE_SOLVED, ALL_MOVES);
const pruneTwistFlip = buildPruning(2187, 2048, twistMove, flipMove, 0, 0, ALL_MOVES);
const FACE_OF = new Int8Array(18);
for (let m = 0; m < 18; m++) FACE_OF[m] = Math.floor(m / 3);
function est1At(tw: number, fl: number, sl: number): number {
  const a = pruneTwistSlice[tw * 495 + sl], b = pruneFlipSlice[fl * 495 + sl], c = pruneTwistFlip[tw * 2048 + fl];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}
const pruneCornSlice = buildPruning(40320, 24, cornMove, slicePermMove, 0, 0, P2_MOVES);
const pruneUDSlice = buildPruning(40320, 24, udMove, slicePermMove, 0, 0, P2_MOVES);

// ---------- search ----------
class BudgetOut {}
const budget = { n: 0, limit: 0 };
function tick(): void { if ((++budget.n & 1023) === 0 && budget.n > budget.limit) throw new BudgetOut(); }

const MAXD = 40;
const path = new Int8Array(MAXD);
const sTw = new Int32Array(MAXD + 1), sFl = new Int32Array(MAXD + 1), sSl = new Int32Array(MAXD + 1);
const sCn = new Int32Array(MAXD + 1), sUd = new Int32Array(MAXD + 1), sSp = new Int32Array(MAXD + 1);

// Phase 2 DFS: state at depth d is (sCn[d], sUd[d], sSp[d]); fill `limit` more moves. Returns true on solve.
function dfs2(d: number, limit: number): boolean {
  tick();
  const cn = sCn[d], ud = sUd[d], sp = sSp[d];
  if (limit === 0) return cn === 0 && ud === 0 && sp === 0;
  const est = Math.max(pruneCornSlice[cn * 24 + sp], pruneUDSlice[ud * 24 + sp]);
  if (est > limit) return false;
  const lastFace = d === 0 ? -1 : FACE_OF[path[d - 1]];
  for (const m of P2_MOVES) {
    const f = FACE_OF[m];
    if (f === lastFace) continue;
    const opp = f < 3 ? f + 3 : f - 3;
    if (lastFace >= 0 && opp === lastFace && f < lastFace) continue; // canonical order for opposite faces
    path[d] = m;
    sCn[d + 1] = cornMove[cn * 18 + m]; sUd[d + 1] = udMove[ud * 18 + m]; sSp[d + 1] = slicePermMove[sp * 18 + m];
    if (dfs2(d + 1, limit - 1)) return true;
  }
  return false;
}

// Allocation-free multiply: out = a * b (out must not alias a or b).
function multiplyInto(a: Cubie, b: Cubie, out: Cubie): void {
  for (let to = 0; to < 8; to++) { const from = b[to]; out[to] = a[from]; out[8 + to] = (a[8 + from] + b[8 + to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = b[16 + to]; out[16 + to] = a[16 + from]; out[28 + to] = (a[28 + from] + b[28 + to]) % 2; }
}
// Phase-2 coordinates are only defined inside G1, so at a phase-1 endpoint they
// are computed from the replayed cubie state (endpoints are rare compared with
// internal nodes, and the replay uses ping-pong buffers, no allocation).
const replayA = identityCubie(), replayB = identityCubie();
function endpointEst2(d: number): number {
  let cur = replayA, nxt = replayB;
  cur.set(rootCubie);
  for (let i = 0; i < d; i++) { multiplyInto(cur, MOVES[path[i]], nxt); const t = cur; cur = nxt; nxt = t; }
  sCn[d] = cornCoord(cur); sUd[d] = udCoord(cur); sSp[d] = slicePermCoord(cur);
  return Math.max(pruneCornSlice[sCn[d] * 24 + sSp[d]], pruneUDSlice[sUd[d] * 24 + sSp[d]]);
}
let foundLen = 0;

// Phase 1 enumeration to an exact depth d1; at each endpoint, finish with phase 2
// inside the total cap. Returns true at the first complete solution found.
function dfs1(d: number, d1: number, totalCap: number): boolean {
  tick();
  const tw = sTw[d], fl = sFl[d], sl = sSl[d];
  const est = est1At(tw, fl, sl);
  if (est > d1 - d) return false;
  if (d === d1) {
    if (tw !== 0 || fl !== 0 || sl !== SLICE_SOLVED) return false;
    const est2 = endpointEst2(d);
    for (let p2 = est2; p2 <= totalCap - d1; p2++) if (dfs2(d, p2)) { foundLen = d1 + p2; return true; }
    return false;
  }
  const lastFace = d === 0 ? -1 : FACE_OF[path[d - 1]];
  for (let m = 0; m < 18; m++) {
    const f = FACE_OF[m];
    if (f === lastFace) continue;
    const opp = f < 3 ? f + 3 : f - 3;
    if (lastFace >= 0 && opp === lastFace && f < lastFace) continue;
    path[d] = m;
    sTw[d + 1] = twistMove[tw * 18 + m]; sFl[d + 1] = flipMove[fl * 18 + m]; sSl[d + 1] = sliceMove[sl * 18 + m];
    if (dfs1(d + 1, d1, totalCap)) return true;
  }
  return false;
}

// Improvement pass: enumerate every phase-1 endpoint at exact depth d1 and keep
// any complete solution shorter than state.best (which tightens as we go).
const improveState = { best: 0, bestPath: [] as number[] };
function dfsEnum(d: number, d1: number): void {
  tick();
  const tw = sTw[d], fl = sFl[d], sl = sSl[d];
  const est = est1At(tw, fl, sl);
  if (est > d1 - d) return;
  if (d === d1) {
    if (tw !== 0 || fl !== 0 || sl !== SLICE_SOLVED) return;
    const est2 = endpointEst2(d);
    for (let p2 = est2; p2 <= improveState.best - 1 - d1; p2++) {
      if (dfs2(d, p2)) {
        improveState.best = d1 + p2;
        improveState.bestPath = Array.from(path.slice(0, d1 + p2));
        break;
      }
    }
    return;
  }
  const lastFace = d === 0 ? -1 : FACE_OF[path[d - 1]];
  for (let m = 0; m < 18; m++) {
    const f = FACE_OF[m];
    if (f === lastFace) continue;
    const opp = f < 3 ? f + 3 : f - 3;
    if (lastFace >= 0 && opp === lastFace && f < lastFace) continue;
    path[d] = m;
    sTw[d + 1] = twistMove[tw * 18 + m]; sFl[d + 1] = flipMove[fl * 18 + m]; sSl[d + 1] = sliceMove[sl * 18 + m];
    dfsEnum(d + 1, d1);
  }
}

let rootCubie: Cubie = identityCubie();
function setRoot(c: Cubie): void {
  rootCubie = c;
  sTw[0] = twistCoord(c); sFl[0] = flipCoord(c); sSl[0] = sliceCoord(c);
  sCn[0] = cornCoord(c); sUd[0] = udCoord(c); sSp[0] = slicePermCoord(c);
}
function rootEst1(): number { return est1At(sTw[0], sFl[0], sSl[0]); }

// Find a first solution with total length <= cap (phase-1 lengths increasing).
function searchFirst(cap: number): number[] | null {
  const e1 = rootEst1();
  for (let d1 = e1; d1 <= cap; d1++) {
    if (dfs1(0, d1, cap)) return Array.from(path.slice(0, foundLen));
  }
  return null;
}

// Quick solve of one cubie: a first solution, tightened over the shallow
// phase-1 depths while the per-cube node budget remains.
function solveQuick(c: Cubie, nodeLimit: number): number[] {
  budget.n = 0; budget.limit = nodeLimit;
  setRoot(c);
  let best: number[] | null = null;
  try { best = searchFirst(24); } catch (e) { if (!(e instanceof BudgetOut)) throw e; }
  if (best === null) { // extremely defensive: inverse cube quick pass
    const inv = invertCubie(c); setRoot(inv);
    try { const b2 = searchFirst(24); if (b2) best = invertMoves(b2); } catch (e) { if (!(e instanceof BudgetOut)) throw e; }
    setRoot(c);
  }
  if (best === null) throw new Error('no solution found');
  improveState.best = best.length; improveState.bestPath = best;
  for (const variant of [c, invertCubie(c)]) {
    const isInv = variant !== c;
    setRoot(variant);
    const e1 = rootEst1();
    for (let d1 = e1; d1 < improveState.best && d1 <= QUICK_MAX_D1; d1++) {
      const before = improveState.best;
      try { dfsEnum(0, d1); } catch (e) { if (e instanceof BudgetOut) return best; throw e; }
      if (improveState.best < before) best = isInv ? invertMoves(improveState.bestPath) : improveState.bestPath;
    }
  }
  setRoot(c);
  return best;
}
const QUICK_MAX_D1 = 11;

// One deepening step of the global improvement pass: enumerate phase-1 depth
// exactly d1 on one variant (axis rotation + optional inverse) of one cube.
function improveOne(rot: Cubie, axis: number, isInv: boolean, d1: number, best: number[]): number[] {
  const variant = isInv ? invertCubie(rot) : rot;
  setRoot(variant);
  improveState.best = best.length; improveState.bestPath = best;
  dfsEnum(0, d1);
  if (improveState.best < best.length) {
    const uninv = isInv ? invertMoves(improveState.bestPath) : improveState.bestPath;
    return mapMovesBack(uninv, axis);
  }
  return best;
}

// ---------- main ----------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const QUICK_BUDGET_PER_CUBE = 6_000_000;
const GLOBAL_IMPROVE_NODES = 400_000_000;
const ids = readdirSync(I).sort();
const cubes: Cubie[] = [];
const rots: Cubie[][] = []; // rots[i][axis] = cube i described in rotated frame axis
const bests: number[][] = [];
function writeSolution(i: number): void {
  const sol = bests[i];
  if (!isSolved(applyMoves(cubes[i], sol))) throw new Error(`${ids[i]}: internal error, solution does not solve`);
  mkdirSync(join(O, ids[i]), { recursive: true });
  writeFileSync(join(O, ids[i], 'solution.txt'), sol.map((m) => MOVE_NAME[m]).join(' ') + '\n');
}
// Quick phase: solve every cube on all three axes and write the answers out
// immediately, so a valid entry exists on disk before the long improvement pass.
for (const id of ids) {
  const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(s);
  cubes.push(cube);
  const rc: Cubie[] = [cube, fromFacelets(rotateString(s, 1)), fromFacelets(rotateString(s, 2))];
  rots.push(rc);
  let best: number[] | null = null;
  for (let axis = 0; axis < 3; axis++) {
    const sol = mapMovesBack(solveQuick(rc[axis], QUICK_BUDGET_PER_CUBE), axis);
    if (best === null || sol.length < best.length) best = sol;
  }
  bests.push(best as number[]);
  writeSolution(bests.length - 1);
}
// Global improvement: deepen phase-1 enumeration level by level, worst cubes
// first, across all axis/inverse variants; flush each improvement to disk.
budget.n = 0; budget.limit = GLOBAL_IMPROVE_NODES;
try {
  for (let d1 = QUICK_MAX_D1 + 1; d1 <= 14; d1++) {
    // From depth 13 on, spend only on cubes still at 18+ moves: the rest are
    // already near the score ceiling and their enumerations eat the budget.
    const order = cubes.map((_, i) => i).filter((i) => d1 <= 12 || bests[i].length >= 18).sort((a, b) => bests[b].length - bests[a].length);
    for (const i of order) {
      for (let axis = 0; axis < 3; axis++) {
        for (const isInv of [false, true]) {
          if (d1 >= bests[i].length) continue;
          const before = bests[i].length;
          bests[i] = improveOne(rots[i][axis], axis, isInv, d1, bests[i]);
          if (bests[i].length < before) writeSolution(i);
        }
      }
    }
  }
} catch (e) { if (!(e instanceof BudgetOut)) throw e; }
