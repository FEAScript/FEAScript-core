/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to solve a system of non-linear equations using the Newton-Raphson method
 * @param {function} assembleMat - Matrix assembler based on the physical model
 * @param {object} context - Context object containing simulation data and options. When
 *  `solverMethod` is "frontal", it must also contain `assembleFront` (element assembler, which
 *  receives the current iterate as `solutionVector`) and `boundaryConditionsHandler`
 *  (see runFrontalSolver). An optional `linearSolverOptions` ({ maxIterations, tolerance }) is passed to the
 *  linear solver of each iteration
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 *  - increment: The norm of the last increment, ‖Δu‖₂ (the convergence measure)
 *  - linearIterations: The iterations of the linear solver, summed over the Newton-Raphson iterations (null
 *    for direct solvers)
 *  - multigrid: The levels of the "amg" preconditioner in the last iteration (null without it)
 */
export function newtonRaphson(assembleMat: Function, context?: object): object;
/**
 * Function to drive the steps of a solve on this thread: each linear system that the steps yield is solved with
 * solveLinearSystem, and its result sent back
 * @param {Generator} steps - The steps, e.g. of newtonRaphsonSteps or of FEAScriptModel.solve; each yields a linear
 *  system { solverMethod, jacobianMatrix, residualVector, options } and returns its result
 * @returns {*} What the steps return
 */
export function runLinearSolves(steps: Generator): any;
/**
 * Function to run the Newton-Raphson method as steps that yield each linear system to solve, so that it can be
 * driven on this thread (newtonRaphson) or with the threaded solvers of solveAsync. The arguments and the result are
 * those of newtonRaphson
 * @param {function} assembleMat - Matrix assembler based on the physical model
 * @param {object} context - Context object containing simulation data and options (see newtonRaphson)
 * @yields {object} A linear system { solverMethod, jacobianMatrix, residualVector, options }, to be answered with
 *  what solveLinearSystem returns for it
 * @returns {object} What newtonRaphson returns
 */
export function newtonRaphsonSteps(assembleMat: Function, context?: object): object;
