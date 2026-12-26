/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { getIntegrationPoints2D, performIsoparametricMapping2D } from "../elements/isoparametricMapping.js";
import { BasisFunctions } from "../elements/basisFunctions.js";
import { NumericalIntegration } from "../elements/numericalIntegration.js";
import { SparseMatrix } from "../linalg/sparseMatrix.js";
import { FlowBoundaryConditions } from "./flowBoundaryConditions.js";
import { FEAScriptError } from "../utilities/errors.js";
import { basicLog, debugLog } from "../utilities/logging.js";

/**
 * Function to assemble the Jacobian matrix and residual vector for the steady creeping flow (Stokes) model
 * using Taylor-Hood mixed finite elements (Q2-Q1 on quadrilaterals, P2-P1 on triangles)
 *
 * DOF ordering in the assembled system:
 *   [u_0 … u_{N_2−1}, v_0 … v_{N_2−1}, p_0 … p_{N_1−1}]
 * where N_2 = total velocity nodes (Q2/P2) and N_1 = total pressure nodes (Q1/P1)
 *
 * The viscous term is ∇·(μ(∇u + ∇uᵀ)). For a constant viscosity the part of ∇uᵀ is zero inside the domain, since
 * ∇·u = 0, and it is left out: an open boundary then has μ ∂u/∂n − p n = 0, which lets a developed flow leave a
 * channel undisturbed. For a viscosity that varies over the mesh that part is not zero and is assembled, and an open
 * boundary has zero traction, μ(∇u + ∇uᵀ)·n − p n = 0
 *
 * @param {object} meshData - Object containing prepared mesh data (must use quadratic elements)
 * @param {object} boundaryConditions - Object containing boundary conditions for the finite element analysis
 * @param {object} [coefficientFunctions] - Coefficients of the creeping flow model:
 *  - viscosity: Dynamic viscosity μ, a number or a function of (x, y) (optional, defaults to 1)
 * @returns {object} An object containing:
 *  - jacobianMatrix: The assembled (sparse) Jacobian matrix
 *  - residualVector: The assembled residual vector
 *  - totalNodesVelocity: Number of velocity nodes (Q2)
 *  - totalNodesPressure: Number of pressure nodes (Q1)
 *  - pressureNodeIndices: Array mapping pressure DOF index to global Q2 node index
 *
 * For consistency across both linear and nonlinear formulations,
 * this project always refers to the assembled right-hand side vector
 * as `residualVector` and the assembled system matrix as `jacobianMatrix`.
 *
 * In linear problems `jacobianMatrix` is equivalent to the
 * classic stiffness/conductivity matrix and `residualVector`
 * corresponds to the traditional load (RHS) vector.
 */
export function assembleCreepingFlowMatrix(meshData, boundaryConditions, coefficientFunctions) {
  basicLog("Starting creeping flow matrix assembly...");

  // Extract mesh data
  const {
    nodesXCoordinates,
    nodesYCoordinates,
    nop,
    boundaryElements,
    totalElements,
    totalNodes,
    meshDimension,
    elementOrder,
    elementShape,
  } = meshData;

  // Validate mesh configuration
  if (meshDimension !== "2D") {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      "Creeping flow requires a 2D mesh. For fully developed 1D channel flow (μ u″ = dp/dx), " +
        "use generalFormPDE or heatConduction.",
    );
  }
  if (elementOrder !== "quadratic") {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      "Creeping flow requires quadratic elements (Taylor-Hood Q2-Q1 / P2-P1); set elementOrder: 'quadratic'. " +
        "Linear (equal-order) elements need stabilization, which is not yet supported.",
    );
  }

  // Number of velocity nodes (Q2/P2) is the total number of nodes in the quadratic mesh
  const totalNodesVelocity = totalNodes;
  const isTriangle = elementShape === "triangle";
  const nodesPerVelocityElement = isTriangle ? 6 : 9; // P2 triangle has 6 nodes, Q2 quadrilateral has 9 nodes
  const nodesPerPressureElement = isTriangle ? 3 : 4; // P1 triangle has 3 nodes, Q1 quadrilateral has 4 nodes

  // Local Q2/P2 indices that correspond to Q1/P1 corner nodes
  // Q2 local numbering:    P2 local numbering:
  //   2 - 5 - 8            2
  //   |       |            | \
  //   1   4   7            1   4
  //   |       |            |     \
  //   0 - 3 - 6            0 - 3 - 5
  // Corner nodes (Q1): 0, 2, 6, 8 - Corner nodes (P1): 0, 2, 5
  const cornerLocalIndices = isTriangle ? [0, 2, 5] : [0, 2, 6, 8];

  // Build pressure node mapping from Q2 corner nodes
  const q2ToPressureMap = new Map();
  const pressureNodeIndices = []; // Maps pressure DOF index to global Q2 node index
  let pressureNodeCount = 0;

  for (let elementIndex = 0; elementIndex < totalElements; elementIndex++) {
    for (let cornerIndex = 0; cornerIndex < cornerLocalIndices.length; cornerIndex++) {
      const globalQ2Node = nop[elementIndex][cornerLocalIndices[cornerIndex]] - 1; // Convert to 0-based
      if (!q2ToPressureMap.has(globalQ2Node)) {
        q2ToPressureMap.set(globalQ2Node, pressureNodeCount);
        pressureNodeIndices.push(globalQ2Node);
        pressureNodeCount++;
      }
    }
  }
  const totalNodesPressure = pressureNodeCount;
  const totalDOFs = 2 * totalNodesVelocity + totalNodesPressure;

  debugLog(
    `Creeping flow DOFs: ${totalNodesVelocity} velocity nodes (Q2), ${totalNodesPressure} pressure nodes (Q1), ${totalDOFs} total DOFs`,
  );

  // Initialize Jacobian matrix and residual vector
  let residualVector = new Array(totalDOFs).fill(0);

  // Local DOF ordering in the element matrix: [u_0 … u_{n_2−1}, v_0 … v_{n_2−1}, p_0 … p_{n_1−1}]
  const localDOFs = 2 * nodesPerVelocityElement + nodesPerPressureElement;

  /**
   * Fill the global DOF index of each local DOF of an element
   * @param {number} elementIndex - Element index
   * @param {array} dofMap - Array of length localDOFs to fill
   * @returns {array} dofMap
   */
  const fillElementDOFMap = (elementIndex, dofMap) => {
    for (let localNodeIndex = 0; localNodeIndex < nodesPerVelocityElement; localNodeIndex++) {
      // Subtract 1 from nop in order to start numbering from 0
      const globalNode = nop[elementIndex][localNodeIndex] - 1;
      dofMap[localNodeIndex] = globalNode; // u-velocity DOF
      dofMap[nodesPerVelocityElement + localNodeIndex] = totalNodesVelocity + globalNode; // v-velocity DOF
    }
    for (let localNodeIndex = 0; localNodeIndex < nodesPerPressureElement; localNodeIndex++) {
      const globalQ2Node = nop[elementIndex][cornerLocalIndices[localNodeIndex]] - 1;
      dofMap[2 * nodesPerVelocityElement + localNodeIndex] =
        2 * totalNodesVelocity + q2ToPressureMap.get(globalQ2Node); // Pressure DOF
    }
    return dofMap;
  };

  // The sparsity pattern of the Jacobian matrix comes from the DOFs of each element
  let jacobianMatrix = SparseMatrix.fromElementDofs(totalDOFs, totalElements, (elementIndex) =>
    fillElementDOFMap(elementIndex, new Array(localDOFs)),
  );

  // Initialize basis functions for velocity (Q2/P2) and pressure (Q1/P1)
  const velocityBasisFunctions = new BasisFunctions({
    meshDimension: "2D",
    elementOrder: "quadratic",
    elementShape,
  });
  const pressureBasisFunctions = new BasisFunctions({
    meshDimension: "2D",
    elementOrder: "linear",
    elementShape,
  });

  // Initialize numerical integration (use quadratic-order Gauss rule)
  const numericalIntegration = new NumericalIntegration({
    meshDimension: "2D",
    elementOrder: "quadratic",
    elementShape,
  });
  let gaussPointsAndWeights = numericalIntegration.getGaussPointsAndWeights();
  let gaussPoints = gaussPointsAndWeights.gaussPoints;
  let gaussWeights = gaussPointsAndWeights.gaussWeights;
  const integrationPoints2D = getIntegrationPoints2D(gaussPoints, gaussWeights, elementShape);

  // Velocity (Q2/P2) and pressure (Q1/P1) basis functions on the reference element at each integration point
  // (the same for every element)
  const velocityReferenceBasisFunctions = integrationPoints2D.map(([ksi, eta]) =>
    velocityBasisFunctions.getBasisFunctions(ksi, eta),
  );
  const pressureReferenceBasisFunctions = integrationPoints2D.map(([ksi, eta]) =>
    pressureBasisFunctions.getBasisFunctions(ksi, eta),
  );

  // Dynamic viscosity, constant or a function of position
  const viscosity = coefficientFunctions?.viscosity ?? 1;
  const viscosityAt = typeof viscosity === "function" ? viscosity : () => viscosity;
  if (typeof viscosity !== "function" && !(viscosity > 0)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Creeping flow viscosity must be a positive number or a function of (x, y); got ${viscosity}.`,
    );
  }

  // The viscosity at each integration point of each element, and whether it varies. A constant can also come as a
  // function, e.g. from a formula, so the values are compared
  const pointsPerElement = integrationPoints2D.length;
  const viscosityValues = new Float64Array(totalElements * pointsPerElement);
  for (let elementIndex = 0; elementIndex < totalElements; elementIndex++) {
    for (let pointIndex = 0; pointIndex < pointsPerElement; pointIndex++) {
      const { basisFunction } = velocityReferenceBasisFunctions[pointIndex];
      let xCoordinate = 0;
      let yCoordinate = 0;
      for (let localNodeIndex = 0; localNodeIndex < nodesPerVelocityElement; localNodeIndex++) {
        const globalNode = nop[elementIndex][localNodeIndex] - 1;
        xCoordinate += nodesXCoordinates[globalNode] * basisFunction[localNodeIndex];
        yCoordinate += nodesYCoordinates[globalNode] * basisFunction[localNodeIndex];
      }
      viscosityValues[elementIndex * pointsPerElement + pointIndex] = viscosityAt(xCoordinate, yCoordinate);
    }
  }
  const viscosityVaries = viscosityValues.some((value) => value !== viscosityValues[0]);

  const localToGlobalDOFMap = new Array(localDOFs);

  // Element matrix and basis function derivatives, reused for every element and integration point
  const localJacobianMatrix = new Float64Array(localDOFs * localDOFs);
  const basisFunctionDerivX = new Float64Array(nodesPerVelocityElement);
  const basisFunctionDerivY = new Float64Array(nodesPerVelocityElement);

  // Matrix assembly
  for (let elementIndex = 0; elementIndex < totalElements; elementIndex++) {
    // Build local-to-global mapping of the element DOFs
    fillElementDOFMap(elementIndex, localToGlobalDOFMap);
    const velLocalToGlobalMap = localToGlobalDOFMap.slice(0, nodesPerVelocityElement); // Velocity nodes (Q2/P2)
    localJacobianMatrix.fill(0);

    // Loop over integration points
    for (let pointIndex = 0; pointIndex < integrationPoints2D.length; pointIndex++) {
      const integrationWeight = integrationPoints2D[pointIndex][2];

      // Velocity (Q2/P2) basis functions on the reference element at this integration point
      const { basisFunction, basisFunctionDerivKsi, basisFunctionDerivEta } =
        velocityReferenceBasisFunctions[pointIndex];

      // Pressure (Q1/P1) basis functions on the reference element at this integration point
      const pressureBasisFunction = pressureReferenceBasisFunctions[pointIndex].basisFunction;

      // Perform isoparametric mapping using Q2/P2 velocity basis functions
      const { detJacobian } = performIsoparametricMapping2D({
        basisFunction,
        basisFunctionDerivKsi,
        basisFunctionDerivEta,
        nodesXCoordinates,
        nodesYCoordinates,
        localToGlobalMap: velLocalToGlobalMap,
        nodesPerElement: nodesPerVelocityElement,
        basisFunctionDerivX,
        basisFunctionDerivY,
      });

      // Gauss integration weight factors
      const weightFactor = integrationWeight * detJacobian;
      const mu = viscosityValues[elementIndex * pointsPerElement + pointIndex]; // Viscosity at this integration point
      const viscousFactor = -weightFactor * mu;

      // Assemble viscous stiffness terms (K block)
      for (let localNodeIndex1 = 0; localNodeIndex1 < nodesPerVelocityElement; localNodeIndex1++) {
        const xVelocityRowOffset = localNodeIndex1 * localDOFs; // u-velocity row
        const yVelocityRowOffset = (nodesPerVelocityElement + localNodeIndex1) * localDOFs; // v-velocity row

        for (let localNodeIndex2 = 0; localNodeIndex2 < nodesPerVelocityElement; localNodeIndex2++) {
          // Viscous stiffness
          const viscousContribution =
            viscousFactor *
            (basisFunctionDerivX[localNodeIndex1] * basisFunctionDerivX[localNodeIndex2] +
              basisFunctionDerivY[localNodeIndex1] * basisFunctionDerivY[localNodeIndex2]);

          // K appears in both u-u and v-v blocks
          localJacobianMatrix[xVelocityRowOffset + localNodeIndex2] += viscousContribution;
          localJacobianMatrix[yVelocityRowOffset + nodesPerVelocityElement + localNodeIndex2] +=
            viscousContribution;

          // The part of ∇uᵀ, which also couples u and v
          if (viscosityVaries) {
            const derivX1 = viscousFactor * basisFunctionDerivX[localNodeIndex1];
            const derivY1 = viscousFactor * basisFunctionDerivY[localNodeIndex1];
            const derivX2 = basisFunctionDerivX[localNodeIndex2];
            const derivY2 = basisFunctionDerivY[localNodeIndex2];
            localJacobianMatrix[xVelocityRowOffset + localNodeIndex2] += derivX1 * derivX2;
            localJacobianMatrix[xVelocityRowOffset + nodesPerVelocityElement + localNodeIndex2] +=
              derivY1 * derivX2;
            localJacobianMatrix[yVelocityRowOffset + localNodeIndex2] += derivX1 * derivY2;
            localJacobianMatrix[yVelocityRowOffset + nodesPerVelocityElement + localNodeIndex2] +=
              derivY1 * derivY2;
          }
        }

        // Assemble pressure-velocity coupling terms
        for (let localPresIndex = 0; localPresIndex < nodesPerPressureElement; localPresIndex++) {
          const pressureLocalDOF = 2 * nodesPerVelocityElement + localPresIndex;
          const pressureRowOffset = pressureLocalDOF * localDOFs;

          const bxContribution =
            weightFactor * pressureBasisFunction[localPresIndex] * basisFunctionDerivX[localNodeIndex1];
          const byContribution =
            weightFactor * pressureBasisFunction[localPresIndex] * basisFunctionDerivY[localNodeIndex1];

          // Pressure gradient in x-momentum
          localJacobianMatrix[xVelocityRowOffset + pressureLocalDOF] += bxContribution;

          // Pressure gradient in y-momentum
          localJacobianMatrix[yVelocityRowOffset + pressureLocalDOF] += byContribution;

          // Continuity equation
          localJacobianMatrix[pressureRowOffset + localNodeIndex1] += -bxContribution;
          localJacobianMatrix[pressureRowOffset + nodesPerVelocityElement + localNodeIndex1] +=
            -byContribution;
        }
      }
    }

    // Add the element contribution to the global Jacobian matrix
    jacobianMatrix.addLocalMatrix(localToGlobalDOFMap, localJacobianMatrix);
  }

  // Apply boundary conditions
  const flowBoundaryConditions = new FlowBoundaryConditions(
    boundaryConditions,
    boundaryElements,
    nop,
    meshDimension,
    elementOrder,
    totalNodesVelocity,
    totalNodesPressure,
    q2ToPressureMap,
    elementShape,
  );

  flowBoundaryConditions.imposeDirichletBoundaryConditions(residualVector, jacobianMatrix);
  basicLog("Creeping flow matrix assembly completed");

  return {
    jacobianMatrix,
    residualVector,
    totalNodesVelocity,
    totalNodesPressure,
    pressureNodeIndices,
  };
}

/**
 * Function to split the creeping flow solution vector into named nodal fields
 *
 * The pressure is solved only at the corner nodes (Q1/P1). It is interpolated linearly to the
 * mid-side (and, for quadrilaterals, centre) nodes, so that every field has one value per mesh node
 *
 * @param {Float64Array} solutionVector - The solution vector [u_0 … u_{N_2−1}, v_0 … v_{N_2−1}, p_0 … p_{N_1−1}]
 * @param {object} meshData - Object containing prepared mesh data
 * @param {number[]} pressureNodeIndices - Array mapping pressure DOF index to global Q2 node index
 * @returns {object} An object containing one Float64Array per field, each with one value per mesh node:
 *  - velocityMagnitude: The velocity magnitude sqrt(u² + v²)
 *  - u: The x-velocity
 *  - v: The y-velocity
 *  - p: The pressure
 */
export function extractCreepingFlowFields(solutionVector, meshData, pressureNodeIndices) {
  const { nop, totalNodes, elementShape } = meshData;

  const u = Float64Array.from(solutionVector.slice(0, totalNodes));
  const v = Float64Array.from(solutionVector.slice(totalNodes, 2 * totalNodes));
  const velocityMagnitude = u.map((uValue, nodeIndex) => Math.hypot(uValue, v[nodeIndex]));

  // Place the pressure at the corner nodes
  const p = new Float64Array(totalNodes);
  pressureNodeIndices.forEach((globalNodeIndex, pressureIndex) => {
    p[globalNodeIndex] = solutionVector[2 * totalNodes + pressureIndex];
  });

  // Interpolate the pressure to the remaining nodes as the average of the corner nodes they lie between
  // Q2 local numbering:    P2 local numbering:
  //   2 - 5 - 8            2
  //   |       |            | \
  //   1   4   7            1   4
  //   |       |            |     \
  //   0 - 3 - 6            0 - 3 - 5
  const interpolatedNodes =
    elementShape === "triangle"
      ? [
          [1, [0, 2]],
          [3, [0, 5]],
          [4, [2, 5]],
        ]
      : [
          [1, [0, 2]],
          [3, [0, 6]],
          [5, [2, 8]],
          [7, [6, 8]],
          [4, [0, 2, 6, 8]],
        ];
  for (const elementNodes of nop) {
    for (const [localNodeIndex, cornerLocalIndices] of interpolatedNodes) {
      const cornerSum = cornerLocalIndices.reduce(
        (sum, cornerLocalIndex) => sum + p[elementNodes[cornerLocalIndex] - 1],
        0,
      );
      p[elementNodes[localNodeIndex] - 1] = cornerSum / cornerLocalIndices.length;
    }
  }

  return { velocityMagnitude, u, v, p };
}
