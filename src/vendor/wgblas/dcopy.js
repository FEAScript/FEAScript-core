/**
 * @license
 * wgblas 2.6.0 (https://github.com/manit2004/wgblas)
 * SPDX-License-Identifier: Apache-2.0
 */
import{shaderSources as C}from"./core.js";var G=`

// dcopy: y = x, double-double (Dekker) f64 emulation of scopy. A copy is
// pure data movement \u2014 hi and lo are transferred verbatim, with no
// arithmetic at all \u2014 so (unlike dscal/daxpy/ddot) this needs no
// ddMulProtected/ddAddProtected renormalizing barrier, and so no
// ragged-tail-with-barrier split; a plain grid-stride loop is safe, same
// shape as scopy.wesl itself.
@group(0) @binding(0) var<storage, read> xHi: array<f32>;

@group(0) @binding(1) var<storage, read> xLo: array<f32>;

@group(0) @binding(2) var<storage, read_write> yHi: array<f32>;

@group(0) @binding(3) var<storage, read_write> yLo: array<f32>;

struct Params {
  n: u32,
  x_inc: u32,
  y_inc: u32,
}


@group(0) @binding(4) var<uniform> params: Params;

const WGS: u32 = 64;

@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) num_wg: vec3u) {
  for (var id = gid.x; id < params.n; id += num_wg.x * WGS) {
    let ix = id * params.x_inc;
    let iy = id * params.y_inc;
    yHi[iy] = xHi[ix];
    yLo[iy] = xLo[ix];
  }
}`;import{uploadBuffer as b,createParamsBuffer as P,stageReadbackPair as D,destroyBuffers as l}from"./core.js";import{createBindGroup as S}from"./core.js";import{runComputePass as V,submit as I}from"./core.js";import{extractResultPair as N}from"./core.js";import{extractTimestamp as W}from"./core.js";import{getPipeline as q}from"./core.js";import{calcWorkgroups as z}from"./core.js";import{GpuVector as A}from"./core.js";import{splitDoubleDouble as E,mergeDoubleDoubleExact as M}from"./core.js";import{requireGpuDevice as R,requireSameDevice as T}from"./core.js";async function j(r,a,e,f,o,p){let n=e instanceof A,t=o instanceof A;if(R(r),T(r,"dcopy",{x:e,y:o}),!Number.isInteger(a)||!Number.isInteger(f)||!Number.isInteger(p))throw new Error("n, incx, and incy must be integers.");if(f<=0||p<=0)throw new Error("incx and incy must be positive.");if(!(e instanceof Float64Array)&&!n)throw new Error("x must be a Float64Array or GpuVector.");if(!(o instanceof Float64Array)&&!t)throw new Error("y must be a Float64Array or GpuVector.");if(n&&e.dtype!==Float64Array)throw new Error("x must be a Float64Array-backed GpuVector.");if(t&&o.dtype!==Float64Array)throw new Error("y must be a Float64Array-backed GpuVector.");if(n!==t)throw new Error("x and y must be the same type (both Float64Array or both GpuVector).");if(a<=0)return t?{}:{y:o};if(e.length<(a-1)*f+1)throw new Error("x does not have enough elements for the given n and incx.");if(o.length<(a-1)*p+1)throw new Error("y does not have enough elements for the given n and incy.");let h=await q(r,"dcopy"),m=null,d=null,u=null,s=null,y=null,c=null;try{if(n)m=e._buf,d=e._loBuf,u=o._buf,s=o._loBuf;else{let i=E(e),B=E(o);m=b(r,i.hi,"dcopy-xHi",!1),d=b(r,i.lo,"dcopy-xLo",!1),u=b(r,B.hi,"dcopy-yHi",!0),s=b(r,B.lo,"dcopy-yLo",!0)}y=P(r,[{value:a,type:"u32"},{value:f,type:"u32"},{value:p,type:"u32"}],"dcopy-params");let F=S(r,h.getBindGroupLayout(0),[m,d,u,s,y]),{commandEncoder:w,ts:k}=V(r,h,F,z(r,a));c=t?null:D(r,w,u,s),I(r,w);let g=await W(k);if(t)return g!==void 0?{gpuTimeMs:g}:{};let{hi:v,lo:H}=await N(c);c=null;let x=Float64Array.from(o);for(let i=0;i<a;i++)x[i*p]=e[i*f];let _=M(v,H,x);return g!==void 0?{y:_,gpuTimeMs:g}:{y:_}}finally{!n&&m&&l(m),!n&&d&&l(d),!t&&u&&l(u),!t&&s&&l(s),y&&l(y),c&&l(c)}}Object.assign(C,{dcopy:G});export{j as dcopy};
