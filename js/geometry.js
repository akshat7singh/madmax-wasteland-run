// Procedural mesh builders: position, normal, uv + derived tangent (for normal mapping).
(function (MM) {
  'use strict';

  const M = MM.M;

  class MeshBuilder {
    constructor() {
      this.p = [];
      this.n = [];
      this.uv = [];
    }

    tri(a, b, c, ua, ub, uc, na, nb, nc) {
      const e1 = M.vec3.sub(b, a), e2 = M.vec3.sub(c, a);
      const fn = M.vec3.norm(M.vec3.cross(e1, e2));
      this.p.push(...a, ...b, ...c);
      this.n.push(...(na || fn), ...(nb || fn), ...(nc || fn));
      this.uv.push(...ua, ...ub, ...uc);
      return this;
    }

    quad(a, b, c, d, uvs, normals) {
      const u0 = uvs ? uvs[0] : [0, 0];
      const u1 = uvs ? uvs[1] : [1, 0];
      const u2 = uvs ? uvs[2] : [1, 1];
      const u3 = uvs ? uvs[3] : [0, 1];
      this.tri(a, b, c, u0, u1, u2, normals && normals[0], normals && normals[1], normals && normals[2]);
      this.tri(a, c, d, u0, u2, u3, normals && normals[0], normals && normals[2], normals && normals[3]);
      return this;
    }

    // Subdivided bilinear quad for vertex-animated cloth (waving flags / banners).
    subdivQuad(a, b, c, d, uvs, su = 12, sv = 6) {
      const U = uvs || [[0,0],[0,1],[1,1],[1,0]];
      const lerp3 = (p, q, t) => [p[0] + (q[0]-p[0])*t, p[1] + (q[1]-p[1])*t, p[2] + (q[2]-p[2])*t];
      const lerp2 = (p, q, t) => [p[0] + (q[0]-p[0])*t, p[1] + (q[1]-p[1])*t];
      const at = (u, v) => lerp3(lerp3(a, d, u), lerp3(b, c, u), v);
      const uvAt = (u, v) => lerp2(lerp2(U[0], U[3], u), lerp2(U[1], U[2], u), v);
      for (let j = 0; j < sv; j++) for (let i = 0; i < su; i++) {
        const u0 = i / su, u1 = (i + 1) / su, v0 = j / sv, v1 = (j + 1) / sv;
        this.quad(at(u0,v0), at(u0,v1), at(u1,v1), at(u1,v0),
          [uvAt(u0,v0), uvAt(u0,v1), uvAt(u1,v1), uvAt(u1,v0)]);
      }
      return this;
    }

    box(cx, cy, cz, sx, sy, sz, rotY = 0, uvScale = 1) {
      const hx = sx / 2, hy = sy / 2, hz = sz / 2;
      const c = Math.cos(rotY), s = Math.sin(rotY);
      const T = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
      const Nn = (x, y, z) => [x * c + z * s, y, -x * s + z * c];
      const u = hz * uvScale, v = hy * uvScale, w = hx * uvScale;
      // +Z
      this.quad(T(-hx, -hy, hz), T(hx, -hy, hz), T(hx, hy, hz), T(-hx, hy, hz),
        [[0, 0], [u, 0], [u, v], [0, v]], [Nn(0,0,1), Nn(0,0,1), Nn(0,0,1), Nn(0,0,1)]);
      // -Z
      this.quad(T(hx, -hy, -hz), T(-hx, -hy, -hz), T(-hx, hy, -hz), T(hx, hy, -hz),
        [[0, 0], [u, 0], [u, v], [0, v]], [Nn(0,0,-1), Nn(0,0,-1), Nn(0,0,-1), Nn(0,0,-1)]);
      // +X
      this.quad(T(hx, -hy, hz), T(hx, -hy, -hz), T(hx, hy, -hz), T(hx, hy, hz),
        [[0, 0], [u, 0], [u, v], [0, v]], [Nn(1,0,0), Nn(1,0,0), Nn(1,0,0), Nn(1,0,0)]);
      // -X
      this.quad(T(-hx, -hy, -hz), T(-hx, -hy, hz), T(-hx, hy, hz), T(-hx, hy, -hz),
        [[0, 0], [u, 0], [u, v], [0, v]], [Nn(-1,0,0), Nn(-1,0,0), Nn(-1,0,0), Nn(-1,0,0)]);
      // +Y
      this.quad(T(-hx, hy, hz), T(hx, hy, hz), T(hx, hy, -hz), T(-hx, hy, -hz),
        [[0, 0], [w, 0], [w, u], [0, u]], [Nn(0,1,0), Nn(0,1,0), Nn(0,1,0), Nn(0,1,0)]);
      // -Y
      this.quad(T(-hx, -hy, -hz), T(hx, -hy, -hz), T(hx, -hy, hz), T(-hx, -hy, hz),
        [[0, 0], [w, 0], [w, u], [0, u]], [Nn(0,-1,0), Nn(0,-1,0), Nn(0,-1,0), Nn(0,-1,0)]);
      return this;
    }

    // Angled armoured plate / wedge (front nose slopes up from zFront to zBack).
    wedge(cx, cy, cz, sx, sy, sz, rise = 0.5) {
      const hx = sx / 2, hy = sy / 2, hz = sz / 2;
      const A = [cx - hx, cy - hy, cz - hz], B = [cx + hx, cy - hy, cz - hz];
      const C = [cx + hx, cy - hy + rise, cz + hz], D = [cx - hx, cy - hy + rise, cz + hz];
      const E = [cx - hx, cy + hy, cz - hz], F = [cx + hx, cy + hy, cz - hz];
      const G = [cx + hx, cy + hy, cz + hz], H = [cx - hx, cy + hy, cz + hz];
      this.quad(A, B, C, D, [[0,0],[sx,0],[sx,sz],[0,sz]]); // bottom
      this.quad(E, H, G, F, [[0,0],[sx,0],[sx,sz],[0,sz]]); // top
      this.quad(D, C, G, H, [[0,0],[sx,0],[sx,sy],[0,sy]]); // front slope
      this.quad(B, A, E, F, [[0,0],[sx,0],[sx,sy],[0,sy]]); // back
      this.quad(A, D, H, E, [[0,0],[sz,0],[sz,sy],[0,sy]]); // left
      this.quad(C, B, F, G, [[0,0],[sz,0],[sz,sy],[0,sy]]); // right
      return this;
    }

    cylinder(cx, cy, cz, rTop, rBot, h, segs = 12, axis = 'y') {
      const T = (p) => axis === 'y' ? [cx + p[0], cy + p[1], cz + p[2]]
        : axis === 'x' ? [cx + p[1], cy + p[0], cz + p[2]]
        : [cx + p[0], cy + p[2], cz + p[1]];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
        const b0 = [Math.cos(a0) * rBot, -h / 2, Math.sin(a0) * rBot];
        const b1 = [Math.cos(a1) * rBot, -h / 2, Math.sin(a1) * rBot];
        const t0 = [Math.cos(a0) * rTop, h / 2, Math.sin(a0) * rTop];
        const t1 = [Math.cos(a1) * rTop, h / 2, Math.sin(a1) * rTop];
        this.quad(T(b0), T(b1), T(t1), T(t0), [[i/segs*3,0],[(i+1)/segs*3,0],[(i+1)/segs*3,h],[i/segs*3,h]]);
        this.tri(T([0, h/2, 0]), T(t0), T(t1), [0.5,0.5], [0,0], [1,0]);
        this.tri(T([0, -h/2, 0]), T(b1), T(b0), [0.5,0.5], [1,0], [0,0]);
      }
      return this;
    }

    // Cylinder between two arbitrary points (roll cage tubes, rebar, branches, spikes).
    tube(a, b, r0, r1 = r0, segs = 8) {
      const axis = M.vec3.norm(M.vec3.sub(b, a));
      const ref = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const u = M.vec3.norm(M.vec3.cross(ref, axis));
      const v = M.vec3.cross(axis, u);
      const ring = (center, r, i) => {
        const ang = (i / segs) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
        return M.vec3.add(center, M.vec3.add(M.vec3.scale(u, c * r), M.vec3.scale(v, s * r)));
      };
      for (let i = 0; i < segs; i++) {
        const a0 = ring(a, r0, i), a1 = ring(a, r0, i + 1);
        const b0 = ring(b, r1, i), b1 = ring(b, r1, i + 1);
        this.quad(a0, a1, b1, b0, [[i/segs*2,0],[(i+1)/segs*2,0],[(i+1)/segs*2,1],[i/segs*2,1]]);
        this.tri(a, b0, b1, [0.5,0.5], [0,0], [1,0]);
        this.tri(b, b1, b0, [0.5,0.5], [0,0], [1,0]);
      }
      return this;
    }

    // Irregular rock / scrap monolith built from a displaced icosphere-like stack.
    rock(cx, cy, cz, rx, ry, rz, seed = 0) {
      const rings = 6, segs = 9;
      const pt = (j, i) => {
        const phi = (j / rings) * Math.PI;
        const theta = (i / segs) * Math.PI * 2;
        const n = 0.78 + MM.Noise.fbm2(Math.cos(theta) * 2 + seed, Math.sin(theta) * 2 + j * 0.7, 3, seed + 9) * 0.35;
        return [
          cx + Math.sin(phi) * Math.cos(theta) * rx * n,
          cy + Math.cos(phi) * ry * n,
          cz + Math.sin(phi) * Math.sin(theta) * rz * n,
        ];
      };
      for (let j = 0; j < rings; j++) {
        for (let i = 0; i < segs; i++) {
          const a = pt(j, i), b = pt(j, i + 1), c = pt(j + 1, i + 1), d = pt(j + 1, i);
          this.quad(a, b, c, d, [[i/segs*2,j/rings*2],[(i+1)/segs*2,j/rings*2],[(i+1)/segs*2,(j+1)/rings*2],[i/segs*2,(j+1)/rings*2]]);
        }
      }
      return this;
    }

    build(gl) {
      const count = this.p.length / 3;
      const data = new Float32Array(count * 11);
      for (let i = 0; i < count; i++) {
        data[i * 11 + 0] = this.p[i * 3 + 0];
        data[i * 11 + 1] = this.p[i * 3 + 1];
        data[i * 11 + 2] = this.p[i * 3 + 2];
        data[i * 11 + 3] = this.n[i * 3 + 0];
        data[i * 11 + 4] = this.n[i * 3 + 1];
        data[i * 11 + 5] = this.n[i * 3 + 2];
        data[i * 11 + 6] = this.uv[i * 2 + 0];
        data[i * 11 + 7] = this.uv[i * 2 + 1];
      }
      // Derive tangent per triangle from UV derivatives, orthogonalised against normal.
      for (let t = 0; t < count; t += 3) {
        const o = t * 11;
        const p0 = [data[o], data[o + 1], data[o + 2]];
        const p1 = [data[o + 11], data[o + 12], data[o + 13]];
        const p2 = [data[o + 22], data[o + 23], data[o + 24]];
        const u0 = [data[o + 6], data[o + 7]], u1 = [data[o + 17], data[o + 18]], u2 = [data[o + 28], data[o + 29]];
        const e1 = M.vec3.sub(p1, p0), e2 = M.vec3.sub(p2, p0);
        const du1 = u1[0] - u0[0], dv1 = u1[1] - u0[1];
        const du2 = u2[0] - u0[0], dv2 = u2[1] - u0[1];
        const det = du1 * dv2 - du2 * dv1;
        let tan = Math.abs(det) > 1e-7
          ? M.vec3.norm([
              (e1[0] * dv2 - e2[0] * dv1) / det,
              (e1[1] * dv2 - e2[1] * dv1) / det,
              (e1[2] * dv2 - e2[2] * dv1) / det,
            ])
          : [1, 0, 0];
        for (let k = 0; k < 3; k++) {
          const b = o + k * 11;
          const nn = [data[b + 3], data[b + 4], data[b + 5]];
          const d = M.vec3.dot(tan, nn);
          tan = M.vec3.norm([tan[0] - nn[0] * d, tan[1] - nn[1] * d, tan[2] - nn[2] * d]);
          data[b + 8] = tan[0]; data[b + 9] = tan[1]; data[b + 10] = tan[2];
        }
      }
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 11 * 4;
      const loc = [0, 1, 2, 3]; // position, normal, uv, tangent
      const size = [3, 3, 2, 3];
      const off = [0, 3, 6, 8];
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(loc[i]);
        gl.vertexAttribPointer(loc[i], size[i], gl.FLOAT, false, stride, off[i] * 4);
      }
      gl.bindVertexArray(null);
      return { vao, vbo, count };
    }
  }

  MM.MeshBuilder = MeshBuilder;
})(window.MM = window.MM || {});
