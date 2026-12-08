
import test from "node:test";
import assert from "node:assert/strict";

import { BasisFunctions } from "../../src/elements/basisFunctions.js";
import { NumericalIntegration } from "../../src/elements/numericalIntegration.js";
import {
  performIsoparametricMapping1D,
  performIsoparametricMapping2D,
  getIntegrationPoints2D,
} from "../../src/elements/isoparametricMapping.js";

const TOLERANCE = 1e-12;

function close(actual, expected, tolerance = TOLERANCE) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `Expected ${actual} to be close to ${expected}`,
  );
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

// 1D integration tests: linear and quadratic elements.
for (const elementOrder of ["linear", "quadratic"]) {
  test(`1D ${elementOrder}: integration of Jacobian gives element length`, () => {
    const nodesXCoordinates =
      elementOrder === "linear" ? [2, 7] : [2, 6, 7];

    const nodesPerElement = nodesXCoordinates.length;
    const localToGlobalMap = nodesXCoordinates.map((_, index) => index);

    const basis = new BasisFunctions({
      meshDimension: "1D",
      elementOrder,
    });

    const integration = new NumericalIntegration({
      meshDimension: "1D",
      elementOrder,
    });

    const { gaussPoints, gaussWeights } =
      integration.getGaussPointsAndWeights();

    const weightedJacobians = gaussPoints.map((ksi, index) => {
      const { basisFunction, basisFunctionDerivKsi } =
        basis.getBasisFunctions(ksi);

      const result = performIsoparametricMapping1D({
        basisFunction,
        basisFunctionDerivKsi,
        nodesXCoordinates,
        localToGlobalMap,
        nodesPerElement,
      });

      return result.detJacobian * gaussWeights[index];
    });

    close(sum(weightedJacobians), 5);
  });
}

// Distorted quadrilateral defined by its four corner nodes.
// Node order: (0,0), (0,1), (1,0), (1,1).
const quadMap = (ksi, eta) => ({
  x: 1 + 5 * ksi - eta + ksi * eta,
  y: 1 - ksi + 4 * eta + ksi * eta,
});

// Triangle node order: (0,0), (0,1), (1,0).
const triangleMap = (ksi, eta) => ({
  x: 1 + 5 * ksi + eta,
  y: 1 - ksi + 4 * eta,
});

// 2D integration tests: quadrilaterals and triangles.
for (const elementOrder of ["linear", "quadratic"]) {
  test(`2D quadrilateral ${elementOrder}: integration of Jacobian gives element area`, () => {
    const naturalNodes =
      elementOrder === "linear"
        ? [[0, 0], [0, 1], [1, 0], [1, 1]]
        : [
            [0, 0], [0, 0.5], [0, 1],
            [0.5, 0], [0.5, 0.5], [0.5, 1],
            [1, 0], [1, 0.5], [1, 1],
          ];

    const physicalNodes = naturalNodes.map(([ksi, eta]) =>
      quadMap(ksi, eta),
    );

    const nodesXCoordinates = physicalNodes.map((point) => point.x);
    const nodesYCoordinates = physicalNodes.map((point) => point.y);

    const nodesPerElement = naturalNodes.length;
    const localToGlobalMap = naturalNodes.map((_, index) => index);

    const basis = new BasisFunctions({
      meshDimension: "2D",
      elementOrder,
      elementShape: "quad",
    });

    const integration = new NumericalIntegration({
      meshDimension: "2D",
      elementOrder,
      elementShape: "quad",
    });

    const { gaussPoints, gaussWeights } =
      integration.getGaussPointsAndWeights();

    const integrationPoints = getIntegrationPoints2D(
  gaussPoints,
  gaussWeights,
  "quad",
);

const weightedJacobians = integrationPoints.map(
  ([ksi, eta, weight]) => {
        const {
          basisFunction,
          basisFunctionDerivKsi,
          basisFunctionDerivEta,
        } = basis.getBasisFunctions(ksi, eta);

        const result = performIsoparametricMapping2D({
          basisFunction,
          basisFunctionDerivKsi,
          basisFunctionDerivEta,
          nodesXCoordinates,
          nodesYCoordinates,
          localToGlobalMap,
          nodesPerElement,
        });

        return result.detJacobian * weight;
      },
    );

    // Exact area of the distorted quadrilateral.
    close(sum(weightedJacobians), 24.5);
  });

  test(`2D triangle ${elementOrder}: integration of Jacobian gives element area`, () => {
    const naturalNodes =
      elementOrder === "linear"
        ? [[0, 0], [0, 1], [1, 0]]
        : [
            [0, 0],
            [0, 0.5],
            [0, 1],
            [0.5, 0],
            [0.5, 0.5],
            [1, 0],
          ];

    const physicalNodes = naturalNodes.map(([ksi, eta]) =>
      triangleMap(ksi, eta),
    );

    const nodesXCoordinates = physicalNodes.map((point) => point.x);
    const nodesYCoordinates = physicalNodes.map((point) => point.y);

    const nodesPerElement = naturalNodes.length;
    const localToGlobalMap = naturalNodes.map((_, index) => index);

    const basis = new BasisFunctions({
      meshDimension: "2D",
      elementOrder,
      elementShape: "triangle",
    });

    const integration = new NumericalIntegration({
      meshDimension: "2D",
      elementOrder,
      elementShape: "triangle",
    });

    const { gaussPoints, gaussWeights } =
      integration.getGaussPointsAndWeights();

    const weightedJacobians = gaussPoints.map(
      ([ksi, eta], index) => {
        const {
          basisFunction,
          basisFunctionDerivKsi,
          basisFunctionDerivEta,
        } = basis.getBasisFunctions(ksi, eta);

        const result = performIsoparametricMapping2D({
          basisFunction,
          basisFunctionDerivKsi,
          basisFunctionDerivEta,
          nodesXCoordinates,
          nodesYCoordinates,
          localToGlobalMap,
          nodesPerElement,
        });

        return result.detJacobian * gaussWeights[index];
      },
    );

    // Triangle area = 1/2 * |det(J)| = 10.5.
    close(sum(weightedJacobians), 10.5);
  });
}

test("1D: mapped coordinate matches shape-function interpolation", () => {
  const nodesXCoordinates = [2, 6, 7];
  const nodesPerElement = 3;
  const localToGlobalMap = [0, 1, 2];

  const basis = new BasisFunctions({
    meshDimension: "1D",
    elementOrder: "quadratic",
  });

  const integration = new NumericalIntegration({
    meshDimension: "1D",
    elementOrder: "quadratic",
  });

  const { gaussPoints } = integration.getGaussPointsAndWeights();

  for (const ksi of gaussPoints) {
    const {
      basisFunction,
      basisFunctionDerivKsi,
    } = basis.getBasisFunctions(ksi);

    const expectedX = sum(
      basisFunction.map(
        (n, i) => n * nodesXCoordinates[localToGlobalMap[i]],
      ),
    );

    const result = performIsoparametricMapping1D({
  ksi,
  nodesPerElement,
  nodesXCoordinates,
  localToGlobalMap,
  basisFunction,
  basisFunctionDerivKsi,
});

    close(result.xCoordinates, expectedX);
  }
});


// 2D coordinate interpolation tests: quadrilaterals and triangles.
for (const elementOrder of ["linear", "quadratic"]) {
  for (const elementShape of ["quad", "triangle"]) {
    test(
      `2D ${elementShape} ${elementOrder}: mapped coordinates match shape-function interpolation`,
      () => {
        const naturalNodes =
          elementShape === "quad"
            ? elementOrder === "linear"
              ? [[0, 0], [0, 1], [1, 0], [1, 1]]
              : [
                  [0, 0], [0, 0.5], [0, 1],
                  [0.5, 0], [0.5, 0.5], [0.5, 1],
                  [1, 0], [1, 0.5], [1, 1],
                ]
            : elementOrder === "linear"
              ? [[0, 0], [0, 1], [1, 0]]
              : [
                  [0, 0],
                  [0, 0.5],
                  [0, 1],
                  [0.5, 0],
                  [0.5, 0.5],
                  [1, 0],
                ];

        const map = elementShape === "quad" ? quadMap : triangleMap;

        const physicalNodes = naturalNodes.map(([ksi, eta]) =>
          map(ksi, eta),
        );

        const nodesXCoordinates = physicalNodes.map((point) => point.x);
        const nodesYCoordinates = physicalNodes.map((point) => point.y);

        const nodesPerElement = naturalNodes.length;
        const localToGlobalMap = naturalNodes.map((_, index) => index);

        const basis = new BasisFunctions({
          meshDimension: "2D",
          elementOrder,
          elementShape,
        });

        const integration = new NumericalIntegration({
          meshDimension: "2D",
          elementOrder,
          elementShape,
        });

        const { gaussPoints, gaussWeights } =
          integration.getGaussPointsAndWeights();

        const points =
          elementShape === "quad"
            ? getIntegrationPoints2D(gaussPoints, gaussWeights, "quad")
            : gaussPoints.map(([ksi, eta], index) => [
                ksi,
                eta,
                gaussWeights[index],
              ]);

        for (const [ksi, eta] of points.map(([ksi, eta]) => [ksi, eta])) {
          const {
            basisFunction,
            basisFunctionDerivKsi,
            basisFunctionDerivEta,
          } = basis.getBasisFunctions(ksi, eta);

          const expectedX = sum(
            basisFunction.map(
              (n, i) => n * nodesXCoordinates[localToGlobalMap[i]],
            ),
          );

          const expectedY = sum(
            basisFunction.map(
              (n, i) => n * nodesYCoordinates[localToGlobalMap[i]],
            ),
          );

          const result = performIsoparametricMapping2D({
            basisFunction,
            basisFunctionDerivKsi,
            basisFunctionDerivEta,
            nodesXCoordinates,
            nodesYCoordinates,
            localToGlobalMap,
            nodesPerElement,
          });

          close(result.xCoordinates, expectedX);
          close(result.yCoordinates, expectedY);
        }
      },
    );
  }
}

for (const elementOrder of ["linear", "quadratic"]) {
  test(`1D ${elementOrder}: physical basis derivatives match finite differences`, () => {
    const nodesXCoordinates =
      elementOrder === "linear" ? [2, 7] : [2, 6, 7];

    const nodesPerElement = nodesXCoordinates.length;
    const localToGlobalMap = nodesXCoordinates.map((_, index) => index);

    const basis = new BasisFunctions({
      meshDimension: "1D",
      elementOrder,
    });

    const integration = new NumericalIntegration({
      meshDimension: "1D",
      elementOrder,
    });

    const { gaussPoints } = integration.getGaussPointsAndWeights();

    const h = 1e-5;
    const tolerance = 1e-8;

    for (const ksi of gaussPoints) {
      const {
        basisFunction,
        basisFunctionDerivKsi,
      } = basis.getBasisFunctions(ksi);

      const result = performIsoparametricMapping1D({
        basisFunction,
        basisFunctionDerivKsi,
        nodesXCoordinates,
        localToGlobalMap,
        nodesPerElement,
      });

      const plus = basis.getBasisFunctions(ksi + h);
      const minus = basis.getBasisFunctions(ksi - h);

      const xPlus = performIsoparametricMapping1D({
        basisFunction: plus.basisFunction,
        basisFunctionDerivKsi: plus.basisFunctionDerivKsi,
        nodesXCoordinates,
        localToGlobalMap,
        nodesPerElement,
      }).xCoordinates;

      const xMinus = performIsoparametricMapping1D({
        basisFunction: minus.basisFunction,
        basisFunctionDerivKsi: minus.basisFunctionDerivKsi,
        nodesXCoordinates,
        localToGlobalMap,
        nodesPerElement,
      }).xCoordinates;

      for (let i = 0; i < nodesPerElement; i++) {
        const numericalDerivative =
          (plus.basisFunction[i] - minus.basisFunction[i]) /
          (xPlus - xMinus);

        close(
          result.basisFunctionDerivX[i],
          numericalDerivative,
          tolerance,
        );
      }
    }
  });
}


const FINITE_DIFFERENCE_STEP = 1e-5;
const DERIVATIVE_TOLERANCE = 1e-7;

for (const elementOrder of ["linear", "quadratic"]) {
  for (const elementShape of ["quad", "triangle"]) {
    test(
      `2D ${elementShape} ${elementOrder}: physical basis derivatives match finite differences`,
      () => {
        const naturalNodes =
          elementShape === "quad"
            ? elementOrder === "linear"
              ? [[0, 0], [0, 1], [1, 0], [1, 1]]
              : [
                  [0, 0], [0, 0.5], [0, 1],
                  [0.5, 0], [0.5, 0.5], [0.5, 1],
                  [1, 0], [1, 0.5], [1, 1],
                ]
            : elementOrder === "linear"
              ? [[0, 0], [0, 1], [1, 0]]
              : [
                  [0, 0],
                  [0, 0.5],
                  [0, 1],
                  [0.5, 0],
                  [0.5, 0.5],
                  [1, 0],
                ];

        const map = elementShape === "quad" ? quadMap : triangleMap;
        const physicalNodes = naturalNodes.map(([ksi, eta]) =>
          map(ksi, eta),
        );

        const nodesXCoordinates = physicalNodes.map((point) => point.x);
        const nodesYCoordinates = physicalNodes.map((point) => point.y);
        const nodesPerElement = naturalNodes.length;
        const localToGlobalMap = naturalNodes.map((_, index) => index);

        const basis = new BasisFunctions({
          meshDimension: "2D",
          elementOrder,
          elementShape,
        });

        const integration = new NumericalIntegration({
          meshDimension: "2D",
          elementOrder,
          elementShape,
        });

        const { gaussPoints, gaussWeights } =
          integration.getGaussPointsAndWeights();

        const points =
          elementShape === "quad"
            ? getIntegrationPoints2D(gaussPoints, gaussWeights, "quad")
            : gaussPoints.map(([ksi, eta]) => [ksi, eta, 0]);

        const evaluateMapping = (ksi, eta) => {
          const {
            basisFunction,
            basisFunctionDerivKsi,
            basisFunctionDerivEta,
          } = basis.getBasisFunctions(ksi, eta);

          const result = performIsoparametricMapping2D({
            basisFunction,
            basisFunctionDerivKsi,
            basisFunctionDerivEta,
            nodesXCoordinates,
            nodesYCoordinates,
            localToGlobalMap,
            nodesPerElement,
          });

          return { ...result, basisFunction };
        };

        for (const [ksi, eta] of points.map(([ksi, eta]) => [ksi, eta])) {
          const current = evaluateMapping(ksi, eta);
          const h = FINITE_DIFFERENCE_STEP;

          // Recover the natural-coordinate direction for a physical x movement.
          const dKsiDx =
            (current.detJacobian * 0 +
              current.basisFunctionDerivX.reduce(
                (total, derivative, i) =>
                  total +
                  derivative *
                    nodesXCoordinates[localToGlobalMap[i]],
                0,
              ));

          // Compute the mapping Jacobian directly from nodal coordinates.
          const shapeData = basis.getBasisFunctions(ksi, eta);
          let xKsi = 0;
          let xEta = 0;
          let yKsi = 0;
          let yEta = 0;

          for (let i = 0; i < nodesPerElement; i++) {
            const node = localToGlobalMap[i];
            xKsi += nodesXCoordinates[node] * shapeData.basisFunctionDerivKsi[i];
            xEta += nodesXCoordinates[node] * shapeData.basisFunctionDerivEta[i];
            yKsi += nodesYCoordinates[node] * shapeData.basisFunctionDerivKsi[i];
            yEta += nodesYCoordinates[node] * shapeData.basisFunctionDerivEta[i];
          }

          const detJ = xKsi * yEta - xEta * yKsi;

          const directions = {
            x: {
              dKsi: yEta / detJ,
              dEta: -yKsi / detJ,
              coordinate: "xCoordinates",
              derivatives: current.basisFunctionDerivX,
            },
            y: {
              dKsi: -xEta / detJ,
              dEta: xKsi / detJ,
              coordinate: "yCoordinates",
              derivatives: current.basisFunctionDerivY,
            },
          };

          for (const direction of Object.values(directions)) {
            const plus = evaluateMapping(
              ksi + h * direction.dKsi,
              eta + h * direction.dEta,
            );

            const minus = evaluateMapping(
              ksi - h * direction.dKsi,
              eta - h * direction.dEta,
            );

            const physicalDistance =
              plus[direction.coordinate] - minus[direction.coordinate];

            for (let i = 0; i < nodesPerElement; i++) {
              const numericalDerivative =
                (plus.basisFunction[i] - minus.basisFunction[i]) /
                physicalDistance;

              close(
                direction.derivatives[i],
                numericalDerivative,
                DERIVATIVE_TOLERANCE,
              );
            }
          }

          // Keep the mapping's Jacobian-based derivative calculation exercised.
          assert.ok(Number.isFinite(dKsiDx));
        }
      },
    );
  }
}

test("2D affine quadrilateral: Jacobian determinant is constant", () => {
  const affineMap = (ksi, eta) => ({
    x: 2 + 4 * ksi + eta,
    y: 3 + ksi + 3 * eta,
  });

  for (const elementOrder of ["linear", "quadratic"]) {
    const naturalNodes =
      elementOrder === "linear"
        ? [[0, 0], [0, 1], [1, 0], [1, 1]]
        : [
            [0, 0], [0, 0.5], [0, 1],
            [0.5, 0], [0.5, 0.5], [0.5, 1],
            [1, 0], [1, 0.5], [1, 1],
          ];

    const physicalNodes = naturalNodes.map(([ksi, eta]) =>
      affineMap(ksi, eta),
    );

    const nodesXCoordinates = physicalNodes.map((point) => point.x);
    const nodesYCoordinates = physicalNodes.map((point) => point.y);
    const nodesPerElement = naturalNodes.length;
    const localToGlobalMap = naturalNodes.map((_, index) => index);

    const basis = new BasisFunctions({
      meshDimension: "2D",
      elementOrder,
      elementShape: "quad",
    });

    const integration = new NumericalIntegration({
      meshDimension: "2D",
      elementOrder,
      elementShape: "quad",
    });

    const { gaussPoints, gaussWeights } =
      integration.getGaussPointsAndWeights();

    const integrationPoints = getIntegrationPoints2D(
      gaussPoints,
      gaussWeights,
      "quad",
    );

    for (const [ksi, eta] of integrationPoints.map(
      ([ksi, eta]) => [ksi, eta],
    )) {
      const {
        basisFunction,
        basisFunctionDerivKsi,
        basisFunctionDerivEta,
      } = basis.getBasisFunctions(ksi, eta);

      const result = performIsoparametricMapping2D({
        basisFunction,
        basisFunctionDerivKsi,
        basisFunctionDerivEta,
        nodesXCoordinates,
        nodesYCoordinates,
        localToGlobalMap,
        nodesPerElement,
      });

      close(result.detJacobian, 11);
    }
  }
});
