// Minimal column-major mat4 / vec3 math for the WebGL2 renderer.
(function (MM) {
  'use strict';

  const M = {};

  M.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  M.lerp = (a, b, t) => a + (b - a) * t;
  M.smoothstep = (a, b, x) => {
    const t = M.clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  M.deg = (d) => (d * Math.PI) / 180;

  M.vec3 = {
    create: (x = 0, y = 0, z = 0) => [x, y, z],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    norm: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
  };

  M.mat4 = {
    identity() {
      return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    },
    mul(a, b, out = new Float32Array(16)) {
      for (let c = 0; c < 4; c++) {
        const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
        out[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
        out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
        out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
        out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
      }
      return out;
    },
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2);
      const nf = 1 / (near - far);
      return new Float32Array([
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, 2 * far * near * nf, 0,
      ]);
    },
    ortho(l, r, b, t, n, f) {
      return new Float32Array([
        2 / (r - l), 0, 0, 0,
        0, 2 / (t - b), 0, 0,
        0, 0, -2 / (f - n), 0,
        -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1,
      ]);
    },
    lookAt(eye, center, up) {
      const z = M.vec3.norm(M.vec3.sub(eye, center));
      const x = M.vec3.norm(M.vec3.cross(up, z));
      const y = M.vec3.cross(z, x);
      return new Float32Array([
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -M.vec3.dot(x, eye), -M.vec3.dot(y, eye), -M.vec3.dot(z, eye), 1,
      ]);
    },
    translate(x, y, z) {
      const m = M.mat4.identity();
      m[12] = x; m[13] = y; m[14] = z;
      return m;
    },
    scale(x, y = x, z = x) {
      const m = M.mat4.identity();
      m[0] = x; m[5] = y; m[10] = z;
      return m;
    },
    rotateY(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    },
    rotateX(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    },
    rotateZ(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    },
    invert(a) {
      const m = new Float32Array(16);
      const b00 = a[0]*a[5]-a[1]*a[4], b01 = a[0]*a[6]-a[2]*a[4];
      const b02 = a[0]*a[7]-a[3]*a[4], b03 = a[1]*a[6]-a[2]*a[5];
      const b04 = a[1]*a[7]-a[3]*a[5], b05 = a[2]*a[7]-a[3]*a[6];
      const b06 = a[8]*a[13]-a[9]*a[12], b07 = a[8]*a[14]-a[10]*a[12];
      const b08 = a[8]*a[15]-a[11]*a[12], b09 = a[9]*a[14]-a[10]*a[13];
      const b10 = a[9]*a[15]-a[11]*a[13], b11 = a[10]*a[15]-a[11]*a[14];
      let det = b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06;
      if (!det) return M.mat4.identity();
      det = 1 / det;
      m[0] = (a[5]*b11-a[6]*b10+a[7]*b09)*det;
      m[1] = (a[2]*b10-a[1]*b11-a[3]*b09)*det;
      m[2] = (a[13]*b05-a[14]*b04+a[15]*b03)*det;
      m[3] = (a[10]*b04-a[9]*b05-a[11]*b03)*det;
      m[4] = (a[6]*b08-a[4]*b11-a[7]*b07)*det;
      m[5] = (a[0]*b11-a[2]*b08+a[3]*b07)*det;
      m[6] = (a[14]*b02-a[12]*b05-a[15]*b01)*det;
      m[7] = (a[8]*b05-a[10]*b02+a[11]*b01)*det;
      m[8] = (a[4]*b10-a[5]*b08+a[7]*b06)*det;
      m[9] = (a[1]*b08-a[0]*b10-a[3]*b06)*det;
      m[10] = (a[12]*b04-a[13]*b02+a[15]*b00)*det;
      m[11] = (a[9]*b02-a[8]*b04-a[11]*b00)*det;
      m[12] = (a[5]*b07-a[4]*b09-a[6]*b06)*det;
      m[13] = (a[0]*b09-a[1]*b07+a[2]*b06)*det;
      m[14] = (a[13]*b01-a[12]*b03-a[14]*b00)*det;
      m[15] = (a[8]*b03-a[9]*b01+a[10]*b00)*det;
      return m;
    },
    transpose(a) {
      return new Float32Array([
        a[0], a[4], a[8], a[12],
        a[1], a[5], a[9], a[13],
        a[2], a[6], a[10], a[14],
        a[3], a[7], a[11], a[15],
      ]);
    },
    // Reflection of a camera/view matrix across the plane y = h.
    reflectY(view, h) {
      const R = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * h, 0, 1]);
      return M.mat4.mul(view, R);
    },
    transformPoint(m, p) {
      const x = p[0], y = p[1], z = p[2];
      return [
        m[0]*x + m[4]*y + m[8]*z + m[12],
        m[1]*x + m[5]*y + m[9]*z + m[13],
        m[2]*x + m[6]*y + m[10]*z + m[14],
      ];
    },
  };

  MM.M = M;
})(window.MM = window.MM || {});
