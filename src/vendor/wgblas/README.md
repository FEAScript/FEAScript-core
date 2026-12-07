# wgblas

The browser modules of [wgblas](https://github.com/manit2004/wgblas) used by the WebGPU Jacobi solver
(`src/solvers/webgpuJacobiSolver.js`), copied from the npm package (`node_modules/wgblas/dist/`, whose shaders
are linked when the package is built) with a license header added at the top of each. `LICENSE` is the package's
license. The `wgblas` devDependency in `package.json` gives the version, and the unit tests use it to run the
solver in Node.js.

To update them, install the new version and copy the files again:

```sh
npm install --save-dev wgblas@latest
version=$(node -p 'require("./node_modules/wgblas/package.json").version')
for f in core init GpuVector GpuSparseMatrix dcsrmv dcopy dnrm2; do
  { printf '/**\n * @license\n * wgblas %s (https://github.com/manit2004/wgblas)\n * SPDX-License-Identifier: Apache-2.0\n */\n' "$version"
    cat node_modules/wgblas/dist/$f.js; } > src/vendor/wgblas/$f.js
done
cp node_modules/wgblas/LICENSE src/vendor/wgblas/
```

If the solver imports a new routine, add it to the list. The modules import only `./core.js`.
