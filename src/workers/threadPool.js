/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// The worker pool of one solve. The matrix and the vectors of an iterative solver are put into SharedArrayBuffers
// once; then each operation (a matrix-vector product, a dot product, a vector update) is split among the threads by
// rows, and the threads meet at a barrier (Atomics.wait and notify) after it, with no message per iteration.
//
// The iterations themselves run in the first worker, the leader, which can block at the barrier (the main thread of
// a page cannot), and the calling thread awaits one message at the end. Every worker owns a range of whole blocks
// of rows (see reductions.js), so the result is the same, bit for bit, on any number of threads and on one.
//
// The workers run a small piece of code of their own, created here from the source of kernelWorker and of the
// iterations (pcgIterations.js), so they load no file and no library: they start in milliseconds and need no
// workerUrl. They start at the first threaded solve and are kept for the next ones; in Node.js they do not keep
// the process alive between solves. The lite build replaces this module with one that has no workers
// (rollup.lite.config.js)

// Internal imports
import { gmresIterations, jacobiIterations, pcgIterations } from "../solvers/iterations.js";
import { reductionBlockSize } from "../linalg/reductions.js";
import { FEAScriptError } from "../utilities/errors.js";

const isNode =
  typeof process !== "undefined" && Boolean(process.versions?.node) && typeof window === "undefined";

// A Node.js built-in module, imported only when running in Node.js. The specifier is built at run time, so that
// bundlers leave the import as it is and browsers never try to load it
const importNodeModule = (name) => import(/* webpackIgnore: true */ `node:${name}`);

/**
 * Function to tell whether one solve can run on several threads here: it needs SharedArrayBuffer, which Node.js
 * always has and a browser has only on a cross-origin isolated page (served with the COOP and COEP headers)
 * @returns {boolean} Whether a threaded solve is possible
 */
export function sharedMemoryAvailable() {
  if (typeof SharedArrayBuffer !== "function" || typeof Atomics !== "object") return false;
  return isNode || globalThis.crossOriginIsolated === true;
}

/**
 * The code of each worker of the pool. It is sent to the worker as its source, so it uses nothing from outside its
 * body and its arguments. Each message is a job: the shared buffers, the index of this worker and the number of
 * threads. The leader (index 0) runs the iterations, starting each operation on every thread; the others wait at
 * the barrier for the next operation until the leader stops them
 * @param {object} port - listen(handler), called with each message, and send(message), to the calling thread
 * @param {object} routines - The iterations by name (see iterations.js): pcg, jacobi and gmres
 */
function kernelWorker(port, routines) {
  // The operations, and the slots of the control array that the leader and the others share
  const STOP = 0;
  const MULTIPLY = 1;
  const DOT = 2;
  const AXPY = 3;
  const SUBTRACT = 4;
  const PRECONDITION = 5;
  const COPY = 6;
  const UPDATE = 7;
  const DIVIDE = 8;
  const ZERO = 9;
  const JACOBI_SWEEP = 10;
  const GENERATION = 0; // Raised by the leader to start each operation
  const ARRIVED = 1; // The workers other than the leader that have finished the operation
  const OPERATION = 2;
  const FIRST = 3; // The vectors of the operation
  const SECOND = 4;
  const THIRD = 5;
  const FOURTH = 6;
  const FAILED = 7; // Set by a worker whose operation threw

  port.listen((job) => {
    const { index, threads, n, blockSize, buffers } = job;
    const rowPointers = new Int32Array(buffers.rowPointers);
    const columnIndices = new Int32Array(buffers.columnIndices);
    const values = new Float64Array(buffers.values);
    const diagonal = new Float64Array(buffers.diagonal);
    const inverseDiagonal = new Float64Array(buffers.inverseDiagonal);
    const vectors = buffers.vectors.map((buffer) => new Float64Array(buffer));
    const control = new Int32Array(buffers.control);
    const scalars = new Float64Array(buffers.scalars);
    const partials = new Float64Array(buffers.partials);

    // The rows of this worker: whole blocks, so that each block sum is the one a single thread computes
    const blocks = Math.ceil(n / blockSize);
    const firstBlock = Math.floor((blocks * index) / threads);
    const lastBlock = Math.floor((blocks * (index + 1)) / threads);
    const low = firstBlock * blockSize;
    const high = Math.min(n, lastBlock * blockSize);

    // The same arithmetic, entry by entry, as createKernels (iterations.js) and blockedDot on one thread
    const run = (operation, first, second, third, fourth, alpha) => {
      if (operation === MULTIPLY) {
        const from = vectors[first];
        const to = vectors[second];
        for (let i = low; i < high; i++) {
          let sum = 0;
          for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) sum += values[k] * from[columnIndices[k]];
          to[i] = sum;
        }
      } else if (operation === DOT) {
        const a = vectors[first];
        const c = vectors[second];
        for (let block = firstBlock; block < lastBlock; block++) {
          const end = Math.min(n, (block + 1) * blockSize);
          let sum = 0;
          for (let i = block * blockSize; i < end; i++) sum += a[i] * c[i];
          partials[block] = sum;
        }
      } else if (operation === AXPY) {
        const from = vectors[first];
        const to = vectors[second];
        for (let i = low; i < high; i++) to[i] += alpha * from[i];
      } else if (operation === SUBTRACT) {
        const a = vectors[first];
        const c = vectors[second];
        const to = vectors[third];
        for (let i = low; i < high; i++) to[i] = a[i] - c[i];
      } else if (operation === PRECONDITION) {
        const from = vectors[first];
        const to = vectors[second];
        for (let i = low; i < high; i++) to[i] = inverseDiagonal[i] * from[i];
      } else if (operation === COPY) {
        const from = vectors[first];
        const to = vectors[second];
        for (let i = low; i < high; i++) to[i] = from[i];
      } else if (operation === UPDATE) {
        const from = vectors[first];
        const to = vectors[second];
        for (let i = low; i < high; i++) to[i] = from[i] + alpha * to[i];
      } else if (operation === DIVIDE) {
        const to = vectors[first];
        for (let i = low; i < high; i++) to[i] /= alpha;
      } else if (operation === ZERO) {
        vectors[first].fill(0, low, high);
      } else if (operation === JACOBI_SWEEP) {
        const x = vectors[first];
        const updated = vectors[second];
        const residual = vectors[third];
        const b = vectors[fourth];
        for (let i = low; i < high; i++) {
          let offDiagonalSum = 0;
          for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
            const j = columnIndices[k];
            if (j !== i) offDiagonalSum += values[k] * x[j];
          }
          updated[i] = (b[i] - offDiagonalSum) / diagonal[i];
          residual[i] = diagonal[i] * (updated[i] - x[i]);
        }
      }
    };

    if (index !== 0) {
      // Wait for each operation, run its part, and tell the leader; the last to finish wakes it
      let generation = 0;
      for (;;) {
        Atomics.wait(control, GENERATION, generation);
        generation = Atomics.load(control, GENERATION);
        const operation = control[OPERATION];
        if (operation !== STOP) {
          try {
            run(operation, control[FIRST], control[SECOND], control[THIRD], control[FOURTH], scalars[0]);
          } catch {
            Atomics.store(control, FAILED, 1);
          }
        }
        if (Atomics.add(control, ARRIVED, 1) + 1 === threads - 1) Atomics.notify(control, ARRIVED);
        if (operation === STOP) return;
      }
    }

    // The leader: start an operation on every worker, run its own part, and wait for the others
    const dispatch = (operation, first = 0, second = 0, third = 0, fourth = 0, alpha = 0) => {
      control[OPERATION] = operation;
      control[FIRST] = first;
      control[SECOND] = second;
      control[THIRD] = third;
      control[FOURTH] = fourth;
      scalars[0] = alpha;
      Atomics.store(control, ARRIVED, 0);
      Atomics.add(control, GENERATION, 1);
      Atomics.notify(control, GENERATION);
      if (operation !== STOP) run(operation, first, second, third, fourth, alpha);
      for (let arrived = Atomics.load(control, ARRIVED); arrived < threads - 1; ) {
        Atomics.wait(control, ARRIVED, arrived);
        arrived = Atomics.load(control, ARRIVED);
      }
      if (Atomics.load(control, FAILED))
        throw new Error("An operation failed in a worker of the thread pool.");
    };
    const kernels = {
      multiply: (source, target) => dispatch(MULTIPLY, source, target),
      dot(first, second) {
        dispatch(DOT, first, second);
        let total = 0;
        for (let block = 0; block < blocks; block++) total += partials[block];
        return total;
      },
      axpy: (alpha, source, target) => dispatch(AXPY, source, target, 0, 0, alpha),
      subtract: (first, second, target) => dispatch(SUBTRACT, first, second, target),
      divide: (target, divisor) => dispatch(DIVIDE, target, 0, 0, 0, divisor),
      zero: (target) => dispatch(ZERO, target),
      copy: (source, target) => dispatch(COPY, source, target),
      update: (source, beta, target) => dispatch(UPDATE, source, target, 0, 0, beta),
      precondition: (source, target) => dispatch(PRECONDITION, source, target),
      jacobiSweep: (x, updated, difference, b) => dispatch(JACOBI_SWEEP, x, updated, difference, b),
    };
    let outcome;
    let failure = null;
    try {
      outcome = routines[job.routine](kernels, job.parameters);
    } catch (error) {
      failure = String(error?.message ?? error);
    } finally {
      dispatch(STOP);
    }
    port.send(failure ? { failure } : { outcome });
  });
}

// The source of the workers, in Node.js (worker_threads, CommonJS) and in a browser (a classic worker)
const routinesSource = `{ pcg: (${pcgIterations}), jacobi: (${jacobiIterations}), gmres: (${gmresIterations}) }`;
const nodeWorkerSource =
  `const { parentPort } = require("node:worker_threads");\n(${kernelWorker})(` +
  `{ listen: (handle) => parentPort.on("message", handle), send: (message) => parentPort.postMessage(message) }, ` +
  `${routinesSource});\n`;
const browserWorkerSource =
  `(${kernelWorker})(` +
  `{ listen: (handle) => (self.onmessage = (event) => handle(event.data)), ` +
  `send: (message) => self.postMessage(message) }, ${routinesSource});\n`;

/**
 * Function to start a worker of the pool, in Node.js or in a browser, behind one small interface
 * @returns {Promise<object>} The worker: post(message), on(handlers) with message and failure, hold() and
 *  release() (whether it keeps Node.js running), stop()
 */
async function startKernelWorker() {
  let handlers = {};
  if (isNode) {
    const { Worker } = await importNodeModule("worker_threads");
    // As in batchPool.js: --input-type (of node -e scripts) would make the worker's code a module, without require
    const inputType = process.execArgv.some((option) => option.startsWith("--input-type"));
    const worker = new Worker(nodeWorkerSource, {
      eval: true,
      ...(inputType && { execArgv: process.execArgv.filter((option) => !option.startsWith("--input-type")) }),
    });
    worker.unref();
    worker.on("message", (message) => handlers.message?.(message));
    worker.on("error", (error) => handlers.failure?.(error?.message ?? String(error)));
    worker.on("exit", (code) => handlers.failure?.(`it stopped (exit code ${code})`));
    return {
      post: (message) => worker.postMessage(message),
      on: (next) => (handlers = next),
      hold: () => worker.ref(),
      release: () => worker.unref(),
      stop: () => worker.terminate(),
    };
  }
  if (typeof Worker === "undefined") {
    throw new FEAScriptError("WORKER_UNAVAILABLE", "This page cannot start web workers.");
  }
  const url = URL.createObjectURL(new Blob([browserWorkerSource], { type: "application/javascript" }));
  const worker = new Worker(url);
  URL.revokeObjectURL(url);
  worker.addEventListener("message", (event) => handlers.message?.(event.data));
  worker.addEventListener("error", (event) => {
    event.preventDefault?.();
    handlers.failure?.(event.message || "it could not run");
  });
  return {
    post: (message) => worker.postMessage(message),
    on: (next) => (handlers = next),
    hold: () => {},
    release: () => {},
    stop: () => worker.terminate(),
  };
}

// The workers of the pool, and the job running on them: one job at a time, the next waits for it
const pool = { workers: [], queue: Promise.resolve() };

/**
 * Function to stop every worker of the pool. The next threaded solve starts new ones
 */
export function terminateThreadPool() {
  pool.workers.forEach((worker) => worker.stop());
  pool.workers = [];
}

/**
 * Function to copy an array into a new SharedArrayBuffer
 * @param {Float64ArrayConstructor|Int32ArrayConstructor} Type - The typed array to make
 * @param {ArrayLike<number>} array - The values
 * @returns {SharedArrayBuffer} The buffer
 */
function shared(Type, array) {
  const buffer = new SharedArrayBuffer(Type.BYTES_PER_ELEMENT * Math.max(1, array.length));
  new Type(buffer).set(array);
  return buffer;
}

/**
 * Function to run the iterations of an iterative solver on several threads
 * @param {object} job - The job:
 *  - routine: The iterations to run, "pcg", "jacobi" or "gmres" (see iterations.js)
 *  - csr: The matrix in CSR format: rowPointers, columnIndices, values
 *  - diagonal: The diagonal of the matrix, for the Jacobi method (optional)
 *  - inverseDiagonal: The inverse of the diagonal of the matrix, for the Jacobi preconditioner (optional)
 *  - vectors: The vectors of the iterations, in their order; the first, x, is the initial guess
 *  - parameters: The parameters of the iterations, such as maxIterations and tolerance
 *  - threads: The number of threads, at least 2
 * @returns {Promise<object>} outcome, what the iterations return, and solutionVector, the vector x at the end
 * @throws {FEAScriptError} INTERNAL_ERROR when a worker fails; WORKER_UNAVAILABLE when no worker can start
 */
export function runOnThreads(job) {
  const run = pool.queue.then(() => runJob(job));
  pool.queue = run.catch(() => {});
  return run;
}

async function runJob({ routine, csr, diagonal = [], inverseDiagonal = [], vectors, parameters, threads }) {
  while (pool.workers.length < threads) pool.workers.push(await startKernelWorker());
  const workers = pool.workers.slice(0, threads);
  const n = vectors[0].length;
  const buffers = {
    rowPointers: shared(Int32Array, csr.rowPointers),
    columnIndices: shared(Int32Array, csr.columnIndices),
    values: shared(Float64Array, csr.values),
    diagonal: shared(Float64Array, diagonal),
    inverseDiagonal: shared(Float64Array, inverseDiagonal),
    vectors: vectors.map((vector) => shared(Float64Array, vector)),
    control: new SharedArrayBuffer(8 * Int32Array.BYTES_PER_ELEMENT),
    scalars: new SharedArrayBuffer(Float64Array.BYTES_PER_ELEMENT),
    partials: new SharedArrayBuffer(
      Float64Array.BYTES_PER_ELEMENT * Math.max(1, Math.ceil(n / reductionBlockSize)),
    ),
  };

  try {
    const outcome = await new Promise((resolve, reject) => {
      // A worker that fails leaves the others waiting at the barrier, so the whole pool is stopped
      const fail = (reason) => {
        terminateThreadPool();
        reject(new FEAScriptError("INTERNAL_ERROR", `A worker of the thread pool failed: ${reason}`));
      };
      workers.forEach((worker, index) => {
        worker.on({
          message:
            index === 0
              ? (message) => (message.failure ? fail(message.failure) : resolve(message.outcome))
              : null,
          failure: fail,
        });
        worker.hold();
      });
      workers.forEach((worker, index) =>
        worker.post({ index, threads, n, blockSize: reductionBlockSize, buffers, routine, parameters }),
      );
    });
    return { outcome, solutionVector: Float64Array.from(new Float64Array(buffers.vectors[0])) };
  } finally {
    workers.forEach((worker) => {
      worker.on({});
      worker.release();
    });
  }
}
