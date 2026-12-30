/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { initializeFEA } from "../elements/feaInitialization.js";
import { performIsoparametricMapping2D } from "../elements/isoparametricMapping.js";
import { SparseMatrix } from "../linalg/sparseMatrix.js";
import { PlateBoundaryConditions } from "./plateBoundaryConditions.js";
import { FEAScriptError } from "../utilities/errors.js";
import { basicLog } from "../utilities/logging.js";

/**
 * Function to assemble the Jacobian matrix and residual vector for the 2D structural plate model
 *
 * The plate is thin, elastic and isotropic, and is loaded in its own plane (plane stress). It stretches and
 * shears, but does not bend. The stresses follow from the displacements u (along x) and v (along y):
 *   sigma_x  = c11 du/dx + c12 dv/dy
 *   sigma_y  = c12 du/dx + c11 dv/dy
 *   sigma_xy = c66 (du/dy + dv/dx)
 * with c11 = E / (1 - nu²), c12 = nu c11 and c66 = E / (2 (1 + nu)).
 *
 * The weak form (element level) couples every pair of nodes i, j through four terms:
 *   K_uu = ∫ thickness [ c11 dpsi_i/dx dpsi_j/dx + c66 dpsi_i/dy dpsi_j/dy ] dx dy
 *   K_uv = ∫ thickness [ c12 dpsi_i/dx dpsi_j/dy + c66 dpsi_i/dy dpsi_j/dx ] dx dy
 *   K_vu = ∫ thickness [ c12 dpsi_i/dy dpsi_j/dx + c66 dpsi_i/dx dpsi_j/dy ] dx dy
 *   K_vv = ∫ thickness [ c66 dpsi_i/dx dpsi_j/dx + c11 dpsi_i/dy dpsi_j/dy ] dx dy
 * where psi_i are the basis functions of the mesh (linear or quadratic, triangles or quadrilaterals). See J.N.
 * Reddy, "An Introduction to the Finite Element Method", 2nd ed., McGraw-Hill, 1993, Eq. (10.29b).
 *
 * Each mesh node carries 2 degrees of freedom, [u, v], ordered consecutively per node:
 * [u_0, v_0, u_1, v_1, ...].
 *
 * @param {object} meshData - Object containing prepared mesh data
 * @param {object} boundaryConditions - Object containing boundary conditions, keyed by boundary name (see
 *  plateBoundaryConditions.js for the supported condition types)
 * @param {object} coefficientFunctions - Functions of (x, y) for the plate model:
 *  - E(x, y): Young's modulus
 *  - nu(x, y): Poisson's ratio
 *  - thickness(x, y): plate thickness
 * @returns {object} An object containing:
 *  - jacobianMatrix: The assembled (sparse) Jacobian (stiffness) matrix
 *  - residualVector: The assembled residual (load) vector
 *  - dofsPerNode: Number of degrees of freedom per node (2)
 *  - totalDOFs: Total number of degrees of freedom in the assembled system
 *
 * For consistency across both linear and nonlinear formulations,
 * this project always refers to the assembled right-hand side vector
 * as `residualVector` and the assembled system matrix as `jacobianMatrix`.
 *
 * In linear problems `jacobianMatrix` is equivalent to the
 * classic stiffness matrix and `residualVector` corresponds to the traditional load (RHS) vector.
 */
export function assembleStructuralPlateMat(meshData, boundaryConditions, coefficientFunctions) {
  basicLog("Starting structural plate matrix assembly...");

  // Extract mesh data
  const { nodesXCoordinates, nodesYCoordinates, nop, totalElements, totalNodes, meshDimension } = meshData;

  if (meshDimension !== "2D") {
    throw new FEAScriptError("UNSUPPORTED_MESH", "Structural plate solver requires a 2D mesh");
  }

  // Extract coefficient functions
  const { E, nu, thickness } = coefficientFunctions;

  const dofsPerNode = 2; // [x-displacement u, y-displacement v] at each node
  const totalDOFs = dofsPerNode * totalNodes;

  // Integration points and basis functions. The global matrix is created below, since initializeFEA would
  // create one with a single degree of freedom per node
  const { integrationPoints2D, referenceBasisFunctions, nodesPerElement } = initializeFEA(meshData, {
    withMatrix: false,
  });

  // Initialize global Jacobian matrix and residual vector
  let residualVector = new Array(totalDOFs).fill(0);
  // Map local DOFs [u1, v1, u2, v2, ...] of an element to global DOF indices
  const elementDOFMap = (elementIndex) =>
    nop[elementIndex].flatMap((node) => [dofsPerNode * (node - 1), dofsPerNode * (node - 1) + 1]);
  let jacobianMatrix = SparseMatrix.fromElementDofs(totalDOFs, totalElements, elementDOFMap);

  // Element matrix and basis function derivatives, reused for every element and integration point
  const localDOFs = dofsPerNode * nodesPerElement;
  const localJacobianMatrix = new Float64Array(localDOFs * localDOFs);
  const basisFunctionDerivX = new Float64Array(nodesPerElement);
  const basisFunctionDerivY = new Float64Array(nodesPerElement);

  // Matrix assembly
  for (let elementIndex = 0; elementIndex < totalElements; elementIndex++) {
    // Subtract 1 from nop in order to start numbering from 0
    const localToGlobalMap = nop[elementIndex].map((node) => node - 1);
    localJacobianMatrix.fill(0);

    // Loop over integration points
    for (let pointIndex = 0; pointIndex < integrationPoints2D.length; pointIndex++) {
      const integrationWeight = integrationPoints2D[pointIndex][2];

      // Basis functions on the reference element at this integration point
      const { basisFunction, basisFunctionDerivKsi, basisFunctionDerivEta } =
        referenceBasisFunctions[pointIndex];

      // Perform isoparametric mapping
      const { xCoordinates, yCoordinates, detJacobian } = performIsoparametricMapping2D({
        basisFunction,
        basisFunctionDerivKsi,
        basisFunctionDerivEta,
        nodesXCoordinates,
        nodesYCoordinates,
        localToGlobalMap,
        nodesPerElement,
        basisFunctionDerivX,
        basisFunctionDerivY,
      });

      // Evaluate coefficient functions at this integration point
      const EVal = E(xCoordinates, yCoordinates);
      const nuVal = nu(xCoordinates, yCoordinates);
      const thicknessVal = thickness(xCoordinates, yCoordinates);

      // Plane stress elastic coefficients, including the integration factors common to every pair of local nodes
      const weightFactor = integrationWeight * detJacobian * thicknessVal;
      const c11 = (weightFactor * EVal) / (1 - nuVal ** 2);
      const c12 = nuVal * c11;
      const c66 = (weightFactor * EVal) / (2 * (1 + nuVal));

      // Computation of the element contributions to the Jacobian matrix
      for (let localNodeIndex1 = 0; localNodeIndex1 < nodesPerElement; localNodeIndex1++) {
        const derivX1 = basisFunctionDerivX[localNodeIndex1];
        const derivY1 = basisFunctionDerivY[localNodeIndex1];
        const uRowOffset = dofsPerNode * localNodeIndex1 * localDOFs; // Force balance along x
        const vRowOffset = uRowOffset + localDOFs; // Force balance along y

        for (let localNodeIndex2 = 0; localNodeIndex2 < nodesPerElement; localNodeIndex2++) {
          const derivX2 = basisFunctionDerivX[localNodeIndex2];
          const derivY2 = basisFunctionDerivY[localNodeIndex2];
          const uColumn = dofsPerNode * localNodeIndex2;
          const vColumn = uColumn + 1;

          localJacobianMatrix[uRowOffset + uColumn] += c11 * derivX1 * derivX2 + c66 * derivY1 * derivY2;
          localJacobianMatrix[uRowOffset + vColumn] += c12 * derivX1 * derivY2 + c66 * derivY1 * derivX2;
          localJacobianMatrix[vRowOffset + uColumn] += c12 * derivY1 * derivX2 + c66 * derivX1 * derivY2;
          localJacobianMatrix[vRowOffset + vColumn] += c66 * derivX1 * derivX2 + c11 * derivY1 * derivY2;
        }
      }
    }

    // Add the element contribution to the global Jacobian matrix
    jacobianMatrix.addLocalMatrix(elementDOFMap(elementIndex), localJacobianMatrix);
  }

  // Apply boundary conditions: edge loads first, essential conditions last (essential conditions override the
  // equation row, taking precedence over any load assembled at a node shared by a loaded and a supported edge)
  const plateBoundaryConditions = new PlateBoundaryConditions(boundaryConditions, meshData, dofsPerNode);
  plateBoundaryConditions.imposeEdgeLoadBoundaryConditions(residualVector);
  plateBoundaryConditions.imposeEssentialBoundaryConditions(residualVector, jacobianMatrix);

  basicLog("Structural plate matrix assembly completed");

  return {
    jacobianMatrix,
    residualVector,
    dofsPerNode,
    totalDOFs,
  };
}

/**
 * Function to split the structural plate solution vector into named nodal fields
 * @param {Float64Array} solutionVector - The solution vector [u_0, v_0, u_1, v_1, …]
 * @param {number} dofsPerNode - Number of degrees of freedom per node (2)
 * @returns {object} An object containing one Float64Array per field, each with one value per mesh node:
 *  - displacementMagnitude: The displacement magnitude sqrt(u² + v²)
 *  - u: The x-displacement
 *  - v: The y-displacement
 */
export function extractStructuralPlateFields(solutionVector, dofsPerNode) {
  const u = Float64Array.from(solutionVector.filter((_, dofIndex) => dofIndex % dofsPerNode === 0));
  const v = Float64Array.from(solutionVector.filter((_, dofIndex) => dofIndex % dofsPerNode === 1));
  const displacementMagnitude = u.map((uValue, nodeIndex) => Math.hypot(uValue, v[nodeIndex]));
  return { displacementMagnitude, u, v };
}
