/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for blockedDot (reductions.js):
 *  - An empty vector gives 0
 *  - A vector shorter than one block gives the plain sum, bit for bit
 *  - At a block edge (4,095, 4,096 and 4,097 entries), the result equals the block sums added in order
 *  - A block is summed on its own before it is added to the total
 *  - A plain Array and a Float64Array give the same result
 */

import assert from "node:assert/strict";
import test from "node:test";

import { blockedDot, reductionBlockSize } from "../../src/linalg/reductions.js";

// Values whose products round differently depending on the order they are added in
const vector = (length, offset) => {
  const values = new Float64Array(length);
  for (let i = 0; i < length; i++) values[i] = Math.sin(i + offset) * 10 ** ((i % 7) - 3);
  return values;
};

// The plain sum of x[i] * y[i] for i in [start, end), from first to last
const plainSum = (x, y, start, end) => {
  let sum = 0;
  for (let i = start; i < end; i++) sum += x[i] * y[i];
  return sum;
};

// Each block summed on its own, then the block sums added in order
const blockSums = (x, y) => {
  let total = 0;
  for (let start = 0; start < x.length; start += reductionBlockSize) {
    total += plainSum(x, y, start, Math.min(x.length, start + reductionBlockSize));
  }
  return total;
};

test("An empty vector gives 0", () => {
  assert.equal(blockedDot([], []), 0);
  assert.equal(blockedDot(new Float64Array(0), new Float64Array(0)), 0);
});

test("A vector shorter than one block gives the plain sum, bit for bit", () => {
  for (const length of [1, 2, 100, reductionBlockSize - 1]) {
    const x = vector(length, 1);
    const y = vector(length, 2);
    assert.equal(blockedDot(x, y), plainSum(x, y, 0, length), `length ${length}`);
  }
});

test("At a block edge, the result equals the block sums added in order", () => {
  assert.equal(reductionBlockSize, 4096);
  for (const length of [4095, 4096, 4097]) {
    const x = vector(length, 3);
    const y = vector(length, 4);
    assert.equal(blockedDot(x, y), blockSums(x, y), `length ${length}`);
  }
});

test("A block is summed on its own before it is added to the total", () => {
  // 1e16 + 1 rounds back to 1e16, but 1 + 1 = 2 does not get lost when added to 1e16
  const x = new Float64Array(reductionBlockSize + 2);
  x[0] = 1e16;
  x[reductionBlockSize] = 1;
  x[reductionBlockSize + 1] = 1;
  const y = new Float64Array(x.length).fill(1);
  assert.equal(plainSum(x, y, 0, x.length), 1e16);
  assert.equal(blockedDot(x, y), 1e16 + 2);
  assert.equal(blockedDot(x, y), blockSums(x, y));
});

test("A plain Array and a Float64Array give the same result", () => {
  for (const length of [10, 4097]) {
    const x = vector(length, 5);
    const y = vector(length, 6);
    assert.equal(blockedDot(Array.from(x), Array.from(y)), blockedDot(x, y), `length ${length}`);
  }
});
