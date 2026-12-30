/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { BasisFunctions, getBoundarySides } from "../elements/basisFunctions.js";
import { NumericalIntegration } from "../elements/numericalIntegration.js";
import { debugLog } from "../utilities/logging.js";

/**
 * Class to handle boundary conditions for the 2D structural plate model
 *
 * The conditions are keyed by boundary name, one per boundary:
 *
 *   boundaryConditions = {
 *     left: ["fixed"],                // clamped edge: u = 0, v = 0
 *     right: ["edgeLoad", 1750, 0],   // pulled along x with 1750 N per metre of edge
 *   };
 *
 * Supported condition types:
 *  - ["fixed"]                       Essential: u = 0 and v = 0
 *  - ["constantDisplacement", u, v]  Essential: prescribed displacements
 *  - ["edgeLoad", px, py]            Natural: uniform load along the edge, as force per unit length
 *  - ["stressFree"]                  Natural: no load, no assembly needed (the same as no condition)
 */
export class PlateBoundaryConditions {
  /**
   * Constructor to initialize the PlateBoundaryConditions class
   * @param {object} boundaryConditions - Object containing boundary conditions, keyed by boundary name
   * @param {object} meshData - Object containing prepared mesh data
   * @param {number} dofsPerNode - Number of degrees of freedom per node (2: x-displacement, y-displacement)
   */
  constructor(boundaryConditions, meshData, dofsPerNode) {
    this.boundaryConditions = boundaryConditions;
    this.meshData = meshData;
    this.dofsPerNode = dofsPerNode;
  }

  /**
   * Function to get the nodes of each element side on a boundary
   * @param {string} boundaryKey - The boundary name
   * @returns {array} One array of global (0-based) node indices per element side, in order along the side
   */
  getSideNodes(boundaryKey) {
    const { nop, boundaryElements, meshDimension, elementOrder, elementShape } = this.meshData;
    const boundarySides = getBoundarySides(meshDimension, elementOrder, elementShape);
    return boundaryElements[boundaryKey].map(([elementIndex, side]) =>
      boundarySides[side].map((localNodeIndex) => nop[elementIndex][localNodeIndex] - 1),
    );
  }

  /**
   * Function to impose edge loads (Neumann-type), as F_i = ∫ psi_i p ds along each loaded element side
   * This must be called BEFORE imposeEssentialBoundaryConditions(), since essential conditions override the
   * equation row at a constrained DOF
   * @param {array} residualVector - The residual (load) vector to be modified
   */
  imposeEdgeLoadBoundaryConditions(residualVector) {
    const { nodesXCoordinates, nodesYCoordinates, elementOrder } = this.meshData;

    // Along a side, the basis functions of triangles and quadrilaterals are those of a 1D element
    const basisFunctions = new BasisFunctions({ meshDimension: "1D", elementOrder });
    const numericalIntegration = new NumericalIntegration({ meshDimension: "1D", elementOrder });
    const { gaussPoints, gaussWeights } = numericalIntegration.getGaussPointsAndWeights();

    Object.keys(this.boundaryConditions).forEach((boundaryKey) => {
      const [conditionType, px, py] = this.boundaryConditions[boundaryKey];
      if (conditionType !== "edgeLoad") return;
      debugLog(`Boundary ${boundaryKey}: Applying edge load px=${px}, py=${py} per unit length (natural BC)`);

      this.getSideNodes(boundaryKey).forEach((sideNodes) => {
        for (let gaussPointIndex = 0; gaussPointIndex < gaussPoints.length; gaussPointIndex++) {
          const { basisFunction, basisFunctionDerivKsi } = basisFunctions.getBasisFunctions(
            gaussPoints[gaussPointIndex],
          );

          // Tangent vector of the side. Its length converts dksi to the physical length ds
          let tangentX = 0;
          let tangentY = 0;
          sideNodes.forEach((globalNodeIndex, sideNodeIndex) => {
            tangentX += nodesXCoordinates[globalNodeIndex] * basisFunctionDerivKsi[sideNodeIndex];
            tangentY += nodesYCoordinates[globalNodeIndex] * basisFunctionDerivKsi[sideNodeIndex];
          });
          const weightFactor = gaussWeights[gaussPointIndex] * Math.hypot(tangentX, tangentY);

          sideNodes.forEach((globalNodeIndex, sideNodeIndex) => {
            const uDOF = this.dofsPerNode * globalNodeIndex;
            const vDOF = uDOF + 1;
            residualVector[uDOF] += weightFactor * basisFunction[sideNodeIndex] * px;
            residualVector[vDOF] += weightFactor * basisFunction[sideNodeIndex] * py;
          });
        }
      });
    });
  }

  /**
   * Function to impose essential (displacement) boundary conditions (Dirichlet-type)
   * This must be called AFTER imposeEdgeLoadBoundaryConditions()
   * @param {array} residualVector - The residual vector to be modified
   * @param {SparseMatrix} jacobianMatrix - The Jacobian matrix to be modified
   */
  imposeEssentialBoundaryConditions(residualVector, jacobianMatrix) {
    // A node shared by two boundaries takes the condition applied last
    const prescribedValues = new Map();

    Object.keys(this.boundaryConditions).forEach((boundaryKey) => {
      const [conditionType, uValue = 0, vValue = 0] = this.boundaryConditions[boundaryKey];
      if (conditionType !== "fixed" && conditionType !== "constantDisplacement") return;
      debugLog(`Boundary ${boundaryKey}: Applying displacement u=${uValue}, v=${vValue} (essential BC)`);

      this.getSideNodes(boundaryKey)
        .flat()
        .forEach((globalNodeIndex) => {
          const uDOF = this.dofsPerNode * globalNodeIndex;
          const vDOF = uDOF + 1;
          prescribedValues.set(uDOF, uValue);
          prescribedValues.set(vDOF, vValue);
        });
    });

    jacobianMatrix.imposeDirichletValues(prescribedValues, residualVector);
  }
}
