/**
 * @license
 * wgblas 2.6.0 (https://github.com/manit2004/wgblas)
 * SPDX-License-Identifier: Apache-2.0
 */
import{shaderSources as fe}from"./core.js";var F=`

@group(0) @binding(0) var<storage, read> rowPtr: array<u32>;

@group(0) @binding(1) var<storage, read> colIdx: array<u32>;

@group(0) @binding(2) var<storage, read> valuesHi: array<f32>;

@group(0) @binding(3) var<storage, read> valuesLo: array<f32>;

@group(0) @binding(4) var<storage, read> xHi: array<f32>;

@group(0) @binding(5) var<storage, read> xLo: array<f32>;

@group(0) @binding(6) var<storage, read_write> yHi: array<f32>;

@group(0) @binding(7) var<storage, read_write> yLo: array<f32>;

struct Params {
  numRows: u32,
  threadsPerRow: u32,
  numBlocks: u32,
  incx: u32,
  incy: u32,
  alphaHi: f32,
  alphaLo: f32,
  betaHi: f32,
  betaLo: f32,
}


@group(0) @binding(8) var<uniform> params: Params;

const WGS: u32 = 64u;

var<workgroup> rowLengths: array<u32, 64>;

var<workgroup> longestRow: u32;

var<workgroup> partialSums: array<DD, 64>;

@compute @workgroup_size(64) fn main(@builtin(workgroup_id) workgroupId: vec3u, @builtin(local_invocation_id) threadId: vec3u, @builtin(num_workgroups) numWorkgroups: vec3u) {
  let me = threadId.x;
  let threadsPerRow = params.threadsPerRow;
  let laneInRow = me % threadsPerRow;
  let alpha = DD(params.alphaHi, params.alphaLo);
  let beta = DD(params.betaHi, params.betaLo);
  let betaIsZero = params.betaHi == 0.0 && params.betaLo == 0.0;
  for (var block = workgroupId.x; block < params.numBlocks; block += numWorkgroups.x) {
    let row = block * (WGS / threadsPerRow) + me / threadsPerRow;
    let rowExists = row < params.numRows;
    let r = min(row, params.numRows - 1u);
    let start = select(0u, rowPtr[r], rowExists); // a missing row is empty
    let end = select(0u, rowPtr[r + 1u], rowExists);

    // 1. The block's longest row (halving max), shared by every thread.
    rowLengths[me] = end - start;
    workgroupBarrier();
    for (var half = WGS / 2u; half > 0u; half /= 2u) {
      if (me < half) {
        rowLengths[me] = max(rowLengths[me], rowLengths[me + half]);
      }
      workgroupBarrier();
    }
    if (me == 0u) {
      longestRow = rowLengths[0];
    }
    let steps = (workgroupUniformLoad(&longestRow) + threadsPerRow - 1u) / threadsPerRow;

    // 2. This thread's share of its row, padded with 0 * 0.
    var sum = DD(0.0, 0.0);
    for (var s = 0u; s < steps; s++) {
      let k = start + laneInRow + s * threadsPerRow;
      let inRow = k < end;
      let kk = select(0u, k, inRow);
      let col = colIdx[kk] * params.incx;
      let a = DD(select(0.0, valuesHi[kk], inRow), select(0.0, valuesLo[kk], inRow));
      let xk = DD(select(0.0, xHi[col], inRow), select(0.0, xLo[col], inRow));
      sum = ddAddProtected(sum, ddMulProtected(a, xk, me), me);
    }

    // 3. Add the row's partial sums; threads sitting a round out add their
    //    own sum to itself and discard it, so every thread calls ddAdd.
    partialSums[me] = sum;
    workgroupBarrier();
    for (var half = threadsPerRow / 2u; half > 0u; half /= 2u) {
      let keep = laneInRow < half;
      let combined = ddAddProtected(partialSums[me], partialSums[select(me, me + half, keep)], me);
      workgroupBarrier();
      if (keep) {
        partialSums[me] = combined;
      }
      workgroupBarrier();
    }

    // 4. Every thread computes alpha * sum + beta * y; the row's first writes
    //    it. beta = 0: y is written, not read.
    let i = select(0u, row * params.incy, rowExists);
    let product = ddMulProtected(alpha, partialSums[me - laneInRow], me);
    let withBeta = ddAddProtected(product, ddMulProtected(beta, DD(yHi[i], yLo[i]), me), me);
    if (rowExists && laneInRow == 0u) {
      yHi[i] = select(withBeta.hi, product.hi, betaIsZero);
      yLo[i] = select(withBeta.lo, product.lo, betaIsZero);
    }
    workgroupBarrier();
  }
}

// Double-double arithmetic via Dekker's algorithm: how the d* routines
// emulate f64.
//
// A double-double number is a pair (hi, lo) of f32 with hi+lo approximating
// a higher-precision value, hi holding the leading bits and lo the rounding
// error hi lost. ~48 bits of mantissa vs f32's 24, less than real f64's 52.
//
// No bindings, no entry point \u2014 a library. The DD struct lives here; the
// rest of f64/ and every d* kernel import it (\`import
// package::f64::dekker::DD;\`), and WESL's linker emits it once per module.
struct DD {
  hi: f32,
  lo: f32,
}


// Protected double-double addition \u2014 same contract as ddAdd, but exact.
fn ddAddProtected(a: DD, b: DD, threadSlot: u32) -> DD {
  let s = twoSumProtected(a.hi, b.hi, threadSlot);
  let loSum = a.lo + b.lo;
  return fastTwoSumProtected(s.hi, s.lo + loSum, threadSlot);
}

// A third compiler bug (Intel Mesa ANV, via NIR dump): raw.hi never gets
// materialized as one rounded value \u2014 the driver re-fuses a.hi*b.hi with
// ffma at every use site instead, breaking the a+b == s+e identity
// TwoSum-style algorithms depend on. Same fix as ddMulRaw's p.lo: force it
// through workgroup memory + a barrier. (Verified: max forward-error factor
// over 20000 trials dropped from >1e5 to ~3-4, Intel Mesa Iris Xe + NVIDIA GTX 1650.)
fn ddMulProtected(a: DD, b: DD, threadSlot: u32) -> DD {
  let raw = ddMulRaw(a, b, threadSlot);
  dekkerScratch[threadSlot] = raw.hi;
  workgroupBarrier();
  let rawHi = dekkerScratch[threadSlot];
  return fastTwoSumProtected(rawHi, raw.lo, threadSlot);
}

fn twoSumProtected(a: f32, b: f32, threadSlot: u32) -> DD {
  let z = dekkerZero();
  let ha = hide(a, z);
  let hb = hide(b, z);
  dekkerScratch[threadSlot] = ha + hb;
  workgroupBarrier();
  let s = dekkerScratch[threadSlot];
  let v = hide(fsub(s, ha), z);
  let e = hide(fsub(ha, hide(fsub(s, v), z)), z) + hide(fsub(hb, v), z);
  return DD(s, select(0.0, e, isFiniteF(s)));
}

fn fastTwoSumProtected(a: f32, b: f32, threadSlot: u32) -> DD {
  let z = dekkerZero();
  let ha = hide(a, z);
  let hb = hide(b, z);
  dekkerScratch[threadSlot] = ha + hb;
  workgroupBarrier();
  let s = dekkerScratch[threadSlot];
  let e = fsub(hb, hide(fsub(s, ha), z));
  return DD(s, select(0.0, e, isFiniteF(s)));
}

// \u2500\u2500 Metal: relaxed math \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
//
// Dawn compiles every Metal shader under \`#pragma METAL fp math_mode(relaxed)\`
// (strict math is a native-only Dawn option WebGPU doesn't expose), which
// lets the compiler reassociate and simplify float algebra. That folds the
// error terms away by algebra alone, whatever \`s\` is: \`a - (s - (s - a))\`
// is \`a - a\` = 0. Materializing \`s\` can't stop it; the formula itself has to
// be opaque. hide() makes a value opaque: an XOR with a zero the compiler
// can't prove is zero (DEKKER_ZERO_SLOT \u2014 WebGPU zero-initializes workgroup
// memory, and the runtime-indexed stores into the same array keep the
// compiler from knowing that slot's contents). Every input and intermediate
// of an error-free transformation goes through it, so each float op stands
// alone and rounds exactly as written: nothing to reassociate or fuse.
fn dekkerZero() -> u32 {
  return bitcast<u32>(dekkerScratch[DEKKER_ZERO_SLOT]);
}

fn hide(x: f32, zero: u32) -> f32 {
  return bitcast<f32>(bitcast<u32>(x) ^ zero);
}

var<workgroup> dekkerScratch: array<f32, 257>;

fn fsub(a: f32, b: f32) -> f32 {
  return a + negf(b);
}

// IEEE special values: once a rounded result is \xB1Inf or NaN, the error-free
// transformations' error term is meaningless (Inf - Inf = NaN) \u2014 the value
// alone is the answer, so its error is 0. Without this an Inf turns into NaN
// at the next DD op, where f32 (and real f64) would carry the Inf through.
fn isFiniteF(x: f32) -> bool {
  return (bitcast<u32>(x) & 0x7f800000u) != 0x7f800000u;
}

// \u2500\u2500 Protected variants \u2014 use these \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
//
// Bitcast subtraction + workgroup-barrier materialization (verified on
// NVIDIA, Mesa ANV and llvmpipe) + hide() for Metal. Costs a real barrier:
// fine for O(1)-per-thread or O(log n) reduction use, not a long
// per-element loop. A
// workgroupBarrier() requires uniform control flow, so:
//   - \`threadSlot\` must be unique per concurrent caller (e.g. local_invocation_index).
//   - Every thread in the workgroup must call this the same number of times
//     \u2014 including ones whose result gets discarded. Compute unconditionally;
//     only the write-back should be conditional.
// Sized for the largest DD workgroup (dgemm_small, 256 threads), plus
// DEKKER_ZERO_SLOT, which nothing writes (see hide() below).
const DEKKER_ZERO_SLOT: u32 = 256u;

// \u2500\u2500 A real compiler bug \u2014 read before touching anything below \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
//
// twoSum/fastTwoSum's error term \`e\` should be nonzero (that's the point \u2014
// \`s\` is rounded). A front-end-optimizer bug zeros it anyway, on both NVIDIA
// and Mesa (ANV + llvmpipe), via two different mechanisms needing two fixes:
// bitcast-based subtraction (\`fsub\`/\`negf\`, fixes NVIDIA) and materializing
// the sum through workgroup memory + workgroupBarrier() (fixes Mesa). Metal
// needs a third, hide() (see the protected variants below). Use the protected
// ops, which apply all three \u2014 the plain twoSum/fastTwoSum/ddAdd below are
// reference-only, not safe to use.
fn negf(x: f32) -> f32 {
  return bitcast<f32>(bitcast<u32>(x) ^ 0x80000000u);
}

// DD \xD7 DD product (Dekker/Bailey): twoProdBit(a.hi, b.hi) already captures
// the dominant term to full DD precision, and the cross terms are below the
// ~48-bit floor anyway, so folding them in with plain f32 loses nothing.
//
// Another real compiler bug, distinct from add.wesl's twoSum one \u2014 confirmed
// on Intel Mesa ANV: when p.lo feeds straight into \`crossAndLo\` unobserved,
// the compiler folds it away entirely. Materializing p.lo itself through
// workgroup memory + workgroupBarrier() (like twoSumProtected does for its
// sum) is what fixes it, so ddMulRaw now takes threadSlot and always pays
// that barrier \u2014 no longer a plain unprotected batchable helper.
fn ddMulRaw(a: DD, b: DD, threadSlot: u32) -> DD {
  let p = twoProdBit(a.hi, b.hi);
  dekkerScratch[threadSlot] = p.lo;
  workgroupBarrier();
  let pLo = dekkerScratch[threadSlot];
  // Inf/NaN product: the cross terms would add Inf*0 = NaN (see isFiniteF).
  let crossAndLo = select(0.0, pLo + (a.hi * b.lo + a.lo * b.hi), isFiniteF(p.hi));
  return DD(p.hi, crossAndLo);
}

// Every input, product and partial difference goes through hide() (add.wesl)
// so Metal's relaxed math can't reassociate the chain or fuse a product into
// the subtraction after it \u2014 the error term is only exact as written.
fn twoProdBit(a: f32, b: f32) -> DD {
  let z = dekkerZero();
  let ha = hide(a, z);
  let hb = hide(b, z);
  let s = hide(ha * hb, z);
  let aSplit = bitSplit(ha, z);
  let bSplit = bitSplit(hb, z);
  let e1 = hide(fsub(s, hide(aSplit.hi * bSplit.hi, z)), z);
  let e2 = hide(fsub(e1, hide(aSplit.lo * bSplit.hi, z)), z);
  let e3 = hide(fsub(e2, hide(aSplit.hi * bSplit.lo, z)), z);
  let e = fsub(e3, hide(aSplit.lo * bSplit.lo, z));
  // Inf/NaN product: no error term (see isFiniteF in add.wesl).
  return DD(s, select(0.0, negf(e), isFiniteF(s)));
}

fn bitSplit(a: f32, zero: u32) -> DD {
  let bits = bitcast<u32>(a);
  // Top 11 mantissa bits, so hi carries 12 significant bits with the implicit
  // leading 1 \u2014 the halves are multiplied pairwise and f32 holds 24, so a
  // wider split rounds those products and the "exact" error term goes wrong.
  // Matches SPLIT_CONST = 2^12+1 used by the Veltkamp path below.
  let hiBits = bits & 0xFFFFF000u;
  let hi = bitcast<f32>(hiBits);
  let lo = hide(fsub(a, hi), zero); // exact by Sterbenz's lemma (hi, a share an exponent, are close)
  return DD(hi, lo);
}`;var T=`

@group(0) @binding(0) var<storage, read> partialHi: array<f32>;

@group(0) @binding(1) var<storage, read> partialLo: array<f32>;

@group(0) @binding(2) var<storage, read_write> yHi: array<f32>;

@group(0) @binding(3) var<storage, read_write> yLo: array<f32>;

struct Params {
  n: u32,
  chunks: u32,
  incy: u32,
  alphaHi: f32,
  alphaLo: f32,
  betaHi: f32,
  betaLo: f32,
}


@group(0) @binding(4) var<uniform> params: Params;

const WGS: u32 = 64u;

@compute @workgroup_size(64) fn reduce_partials_f64(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_id) lid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let alpha = DD(params.alphaHi, params.alphaLo);
  let beta = DD(params.betaHi, params.betaLo);
  let isBetaNonzero = params.betaHi != 0.0 || params.betaLo != 0.0;
  let stride = nwg.x * WGS;
  let iters = (params.n + stride - 1u) / stride;
  for (var it = 0u; it < iters; it++) {
    let i = gid.x + it * stride;
    let valid = i < params.n;
    let si = select(0u, i, valid);
    var s = DD(0.0, 0.0);
    for (var c = 0u; c < params.chunks; c++) {
      let pi = c * params.n + si;
      s = ddAddProtected(s, DD(partialHi[pi], partialLo[pi]), lid.x);
    }
    let yi = si * params.incy;
    // alpha = 0: the product term is exactly 0, as reference BLAS never reads the
    // operands then \u2014 so NaN or \xB1Infinity in them can't reach the result.
    let scaledRaw = ddMulProtected(alpha, s, lid.x);
    let alphaIsZero = params.alphaHi == 0.0 && params.alphaLo == 0.0;
    let scaled = DD(select(scaledRaw.hi, 0.0, alphaIsZero), select(scaledRaw.lo, 0.0, alphaIsZero));
    let betaTimesY = ddMulProtected(beta, DD(yHi[yi], yLo[yi]), lid.x);
    let withBeta = ddAddProtected(scaled, betaTimesY, lid.x);
    // BLAS beta==0 semantics: y is written, not accumulated \u2014 the result
    // must not depend on y's prior value (though it is still read above).
    let result = DD(select(scaled.hi, withBeta.hi, isBetaNonzero), select(scaled.lo, withBeta.lo, isBetaNonzero));
    if (valid) {
      yHi[yi] = result.hi;
      yLo[yi] = result.lo;
    }
  }
}

// Double-double arithmetic via Dekker's algorithm: how the d* routines
// emulate f64.
//
// A double-double number is a pair (hi, lo) of f32 with hi+lo approximating
// a higher-precision value, hi holding the leading bits and lo the rounding
// error hi lost. ~48 bits of mantissa vs f32's 24, less than real f64's 52.
//
// No bindings, no entry point \u2014 a library. The DD struct lives here; the
// rest of f64/ and every d* kernel import it (\`import
// package::f64::dekker::DD;\`), and WESL's linker emits it once per module.
struct DD {
  hi: f32,
  lo: f32,
}


// A third compiler bug (Intel Mesa ANV, via NIR dump): raw.hi never gets
// materialized as one rounded value \u2014 the driver re-fuses a.hi*b.hi with
// ffma at every use site instead, breaking the a+b == s+e identity
// TwoSum-style algorithms depend on. Same fix as ddMulRaw's p.lo: force it
// through workgroup memory + a barrier. (Verified: max forward-error factor
// over 20000 trials dropped from >1e5 to ~3-4, Intel Mesa Iris Xe + NVIDIA GTX 1650.)
fn ddMulProtected(a: DD, b: DD, threadSlot: u32) -> DD {
  let raw = ddMulRaw(a, b, threadSlot);
  dekkerScratch[threadSlot] = raw.hi;
  workgroupBarrier();
  let rawHi = dekkerScratch[threadSlot];
  return fastTwoSumProtected(rawHi, raw.lo, threadSlot);
}

// Protected double-double addition \u2014 same contract as ddAdd, but exact.
fn ddAddProtected(a: DD, b: DD, threadSlot: u32) -> DD {
  let s = twoSumProtected(a.hi, b.hi, threadSlot);
  let loSum = a.lo + b.lo;
  return fastTwoSumProtected(s.hi, s.lo + loSum, threadSlot);
}

fn twoSumProtected(a: f32, b: f32, threadSlot: u32) -> DD {
  let z = dekkerZero();
  let ha = hide(a, z);
  let hb = hide(b, z);
  dekkerScratch[threadSlot] = ha + hb;
  workgroupBarrier();
  let s = dekkerScratch[threadSlot];
  let v = hide(fsub(s, ha), z);
  let e = hide(fsub(ha, hide(fsub(s, v), z)), z) + hide(fsub(hb, v), z);
  return DD(s, select(0.0, e, isFiniteF(s)));
}

fn fastTwoSumProtected(a: f32, b: f32, threadSlot: u32) -> DD {
  let z = dekkerZero();
  let ha = hide(a, z);
  let hb = hide(b, z);
  dekkerScratch[threadSlot] = ha + hb;
  workgroupBarrier();
  let s = dekkerScratch[threadSlot];
  let e = fsub(hb, hide(fsub(s, ha), z));
  return DD(s, select(0.0, e, isFiniteF(s)));
}

// \u2500\u2500 Metal: relaxed math \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
//
// Dawn compiles every Metal shader under \`#pragma METAL fp math_mode(relaxed)\`
// (strict math is a native-only Dawn option WebGPU doesn't expose), which
// lets the compiler reassociate and simplify float algebra. That folds the
// error terms away by algebra alone, whatever \`s\` is: \`a - (s - (s - a))\`
// is \`a - a\` = 0. Materializing \`s\` can't stop it; the formula itself has to
// be opaque. hide() makes a value opaque: an XOR with a zero the compiler
// can't prove is zero (DEKKER_ZERO_SLOT \u2014 WebGPU zero-initializes workgroup
// memory, and the runtime-indexed stores into the same array keep the
// compiler from knowing that slot's contents). Every input and intermediate
// of an error-free transformation goes through it, so each float op stands
// alone and rounds exactly as written: nothing to reassociate or fuse.
fn dekkerZero() -> u32 {
  return bitcast<u32>(dekkerScratch[DEKKER_ZERO_SLOT]);
}

fn hide(x: f32, zero: u32) -> f32 {
  return bitcast<f32>(bitcast<u32>(x) ^ zero);
}

var<workgroup> dekkerScratch: array<f32, 257>;

fn fsub(a: f32, b: f32) -> f32 {
  return a + negf(b);
}

// IEEE special values: once a rounded result is \xB1Inf or NaN, the error-free
// transformations' error term is meaningless (Inf - Inf = NaN) \u2014 the value
// alone is the answer, so its error is 0. Without this an Inf turns into NaN
// at the next DD op, where f32 (and real f64) would carry the Inf through.
fn isFiniteF(x: f32) -> bool {
  return (bitcast<u32>(x) & 0x7f800000u) != 0x7f800000u;
}

// \u2500\u2500 Protected variants \u2014 use these \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
//
// Bitcast subtraction + workgroup-barrier materialization (verified on
// NVIDIA, Mesa ANV and llvmpipe) + hide() for Metal. Costs a real barrier:
// fine for O(1)-per-thread or O(log n) reduction use, not a long
// per-element loop. A
// workgroupBarrier() requires uniform control flow, so:
//   - \`threadSlot\` must be unique per concurrent caller (e.g. local_invocation_index).
//   - Every thread in the workgroup must call this the same number of times
//     \u2014 including ones whose result gets discarded. Compute unconditionally;
//     only the write-back should be conditional.
// Sized for the largest DD workgroup (dgemm_small, 256 threads), plus
// DEKKER_ZERO_SLOT, which nothing writes (see hide() below).
const DEKKER_ZERO_SLOT: u32 = 256u;

// \u2500\u2500 A real compiler bug \u2014 read before touching anything below \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
//
// twoSum/fastTwoSum's error term \`e\` should be nonzero (that's the point \u2014
// \`s\` is rounded). A front-end-optimizer bug zeros it anyway, on both NVIDIA
// and Mesa (ANV + llvmpipe), via two different mechanisms needing two fixes:
// bitcast-based subtraction (\`fsub\`/\`negf\`, fixes NVIDIA) and materializing
// the sum through workgroup memory + workgroupBarrier() (fixes Mesa). Metal
// needs a third, hide() (see the protected variants below). Use the protected
// ops, which apply all three \u2014 the plain twoSum/fastTwoSum/ddAdd below are
// reference-only, not safe to use.
fn negf(x: f32) -> f32 {
  return bitcast<f32>(bitcast<u32>(x) ^ 0x80000000u);
}

// DD \xD7 DD product (Dekker/Bailey): twoProdBit(a.hi, b.hi) already captures
// the dominant term to full DD precision, and the cross terms are below the
// ~48-bit floor anyway, so folding them in with plain f32 loses nothing.
//
// Another real compiler bug, distinct from add.wesl's twoSum one \u2014 confirmed
// on Intel Mesa ANV: when p.lo feeds straight into \`crossAndLo\` unobserved,
// the compiler folds it away entirely. Materializing p.lo itself through
// workgroup memory + workgroupBarrier() (like twoSumProtected does for its
// sum) is what fixes it, so ddMulRaw now takes threadSlot and always pays
// that barrier \u2014 no longer a plain unprotected batchable helper.
fn ddMulRaw(a: DD, b: DD, threadSlot: u32) -> DD {
  let p = twoProdBit(a.hi, b.hi);
  dekkerScratch[threadSlot] = p.lo;
  workgroupBarrier();
  let pLo = dekkerScratch[threadSlot];
  // Inf/NaN product: the cross terms would add Inf*0 = NaN (see isFiniteF).
  let crossAndLo = select(0.0, pLo + (a.hi * b.lo + a.lo * b.hi), isFiniteF(p.hi));
  return DD(p.hi, crossAndLo);
}

// Every input, product and partial difference goes through hide() (add.wesl)
// so Metal's relaxed math can't reassociate the chain or fuse a product into
// the subtraction after it \u2014 the error term is only exact as written.
fn twoProdBit(a: f32, b: f32) -> DD {
  let z = dekkerZero();
  let ha = hide(a, z);
  let hb = hide(b, z);
  let s = hide(ha * hb, z);
  let aSplit = bitSplit(ha, z);
  let bSplit = bitSplit(hb, z);
  let e1 = hide(fsub(s, hide(aSplit.hi * bSplit.hi, z)), z);
  let e2 = hide(fsub(e1, hide(aSplit.lo * bSplit.hi, z)), z);
  let e3 = hide(fsub(e2, hide(aSplit.hi * bSplit.lo, z)), z);
  let e = fsub(e3, hide(aSplit.lo * bSplit.lo, z));
  // Inf/NaN product: no error term (see isFiniteF in add.wesl).
  return DD(s, select(0.0, negf(e), isFiniteF(s)));
}

fn bitSplit(a: f32, zero: u32) -> DD {
  let bits = bitcast<u32>(a);
  // Top 11 mantissa bits, so hi carries 12 significant bits with the implicit
  // leading 1 \u2014 the halves are multiplied pairwise and f32 holds 24, so a
  // wider split rounds those products and the "exact" error term goes wrong.
  // Matches SPLIT_CONST = 2^12+1 used by the Veltkamp path below.
  let hiBits = bits & 0xFFFFF000u;
  let hi = bitcast<f32>(hiBits);
  let lo = hide(fsub(a, hi), zero); // exact by Sterbenz's lemma (hi, a share an exponent, are close)
  return DD(hi, lo);
}`;import{uploadBuffer as v,createParamsBuffer as Y,stageReadbackPair as $,destroyBuffers as n}from"./core.js";import{createBindGroup as j}from"./core.js";import{runComputePasses as J,submit as Q}from"./core.js";import{extractResultPair as ee}from"./core.js";import{extractTimestamp as te}from"./core.js";import{getPipeline as re}from"./core.js";import{betaScalePassF64 as ae}from"./core.js";import{WGS as oe}from"./core.js";import{splitDoubleDouble as x,mergeDoubleDoubleExact as ie}from"./core.js";import{GpuVector as w}from"./core.js";import{GpuSparseMatrix as H}from"./core.js";import{requireGpuDevice as se,requireSameDevice as le}from"./core.js";import{requireOneOf as ne,requireScalar as O,requireIntegers as de,requirePositive as ue,requireOperand as G}from"./core.js";async function he(e,L,g,r,a,k,z,t,d){let u=a instanceof w,o=t instanceof w;if(se(e),le(e,"dcsrmv",{A:r,x:a,y:t}),ne("trans",L,["no-transpose","transpose"]),de({incx:k,incy:d}),O("alpha",g),O("beta",z),ue({incx:k,incy:d}),!(r instanceof H))throw new Error(`A must be a ${H.typeName}.`);if(r.dtype!==Float64Array)throw new Error("A must hold Float64Array values (scsrmv takes Float32Array).");G("x",a,Float64Array,w),G("y",t,Float64Array,w);for(let[c,m]of[["x",a],["y",t]])if(m instanceof w&&m.dtype!==Float64Array)throw new Error(`${c} must be a Float64Array-backed GpuVector.`);if(u!==o)throw new Error("x and y must both be GpuVector or both be Float64Array.");if(u&&a._buf===t._buf)throw new Error("x and y must not reference the same GPU buffer.");let P=L==="no-transpose",V=P?r.cols:r.rows,B=P?r.rows:r.cols;if(a.length<(V-1)*k+1)throw new Error("x does not have enough elements for A's shape, trans and incx.");if(t.length<(B-1)*d+1)throw new Error("y does not have enough elements for A's shape, trans and incy.");if(g===0&&z===1)return o?{}:{y:t};let I=g===0,i=I||P?r:await r._transposed(),R=I?null:await re(e,"dcsrmv"),{hi:Z,lo:W}=x(new Float64Array([g])),{hi:A,lo:_}=x(new Float64Array([z])),h=null,f=null,s=null,l=null,D=null,p=null,y=null;try{if(o)s=t._buf,l=t._loBuf;else{let b=x(t);s=v(e,b.hi,"dcsrmv-yHi",!0),l=v(e,b.lo,"dcsrmv-yLo",!0)}let c;if(I)y=await ae(e,s,l,B,d,A[0],_[0],"dcsrmv-scale"),c=[y.pass];else{if(u)h=a._buf,f=a._loBuf;else{let M=x(a);h=v(e,M.hi,"dcsrmv-xHi",!1),f=v(e,M.lo,"dcsrmv-xLo",!1)}let b=i._threadsPerRow(),N=Math.ceil(i.rows/(oe/b));D=Y(e,[{value:i.rows,type:"u32"},{value:b,type:"u32"},{value:N,type:"u32"},{value:k,type:"u32"},{value:d,type:"u32"},{value:Z[0],type:"f32"},{value:W[0],type:"f32"},{value:A[0],type:"f32"},{value:_[0],type:"f32"}],"dcsrmv-params"),c=[{pipeline:R,bindGroup:j(e,R.getBindGroupLayout(0),[i._rowPtrBuf,i._colIdxBuf,i._buf,i._loBuf,h,f,s,l,D]),workgroups:Math.min(N,e.limits.maxComputeWorkgroupsPerDimension)}]}let{commandEncoder:m,ts:K}=J(e,c);p=o?null:$(e,m,s,l),Q(e,m);let S=await te(K);if(o)return S!==void 0?{gpuTimeMs:S}:{};let{hi:q,lo:C}=await ee(p);p=null;let E=ie(q,C,t);return S!==void 0?{y:E,gpuTimeMs:S}:{y:E}}finally{!u&&h&&n(h),!u&&f&&n(f),!o&&s&&n(s),!o&&l&&n(l),D&&n(D),p&&n(p),y&&n(...y.buffers)}}Object.assign(fe,{dcsrmv:F,reduce_partials_f64:T});export{he as dcsrmv};
