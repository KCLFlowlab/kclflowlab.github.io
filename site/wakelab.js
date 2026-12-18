/* KCL FlowLab hero: the WakeLab free-swimming tank, live in the browser.
   The flow is computed, not drawn: WakeLab's WebAssembly kernel (wakelab/worker.js) advances an
   incompressible 3D flow on a graded staggered grid around a moving fish (prescribed inflow,
   convective outlet, free-slip sides). This module renders its output with raw WebGL2: the fish
   from the solver's pose and body wave, a vorticity cut through the fish, the solver's tracers
   and, on request, vortex surfaces. Coordinates are in fish lengths L: x downstream (−3…9),
   y lateral (−3…3), z up (−3…3). The fish faces upstream (−x). */
import {types,model} from './wakelab/species.js';

const GRIDS = [8, 10, 12, 16, 20, 24];
// Free-swimming range of the fish centre (x, y, z in L): the long axis is uniformly resolved; the
// graded lateral grid is finest within |y| < 0.55 L, so turns stay within about ±0.75 L.
const RANGE = {low: [-2.2, -.75, -.45, -1e9, -.5], high: [7.4, .75, .45, 1e9, .5]};
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createWakeLab(canvas, hooks = {}) {
  const gl = canvas.getContext('webgl2', {antialias: true, alpha: false, powerPreference: 'high-performance'});
  if (!gl || typeof WebAssembly !== 'object' || !window.Worker) return null;

  // ---------- Matrices ----------
  const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]], dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
  function perspective(f, aspect, n, far) { const t = 1 / Math.tan(f / 2), nf = 1 / (n - far); return [t/aspect,0,0,0, 0,t,0,0, 0,0,(far+n)*nf,-1, 0,0,2*far*n*nf,0]; }
  function lookAt(e, c, up) { const z = unit(sub(e, c)), x = unit(cross(up, z)), y = cross(z, x); return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,e),-dot(y,e),-dot(z,e),1]; }
  function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k*4+r] * b[c*4+k]; o[c*4+r] = s; } return o; }
  function inverse(m) {
    const [a00,a01,a02,a03,a10,a11,a12,a13,a20,a21,a22,a23,a30,a31,a32,a33] = m;
    const b00=a00*a11-a01*a10,b01=a00*a12-a02*a10,b02=a00*a13-a03*a10,b03=a01*a12-a02*a11,b04=a01*a13-a03*a11,b05=a02*a13-a03*a12;
    const b06=a20*a31-a21*a30,b07=a20*a32-a22*a30,b08=a20*a33-a23*a30,b09=a21*a32-a22*a31,b10=a21*a33-a23*a31,b11=a22*a33-a23*a32;
    const d = 1 / (b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06);
    return [(a11*b11-a12*b10+a13*b09)*d,(a02*b10-a01*b11-a03*b09)*d,(a31*b05-a32*b04+a33*b03)*d,(a22*b04-a21*b05-a23*b03)*d,
      (a12*b08-a10*b11-a13*b07)*d,(a00*b11-a02*b08+a03*b07)*d,(a32*b02-a30*b05-a33*b01)*d,(a20*b05-a22*b02+a23*b01)*d,
      (a10*b10-a11*b08+a13*b06)*d,(a01*b08-a00*b10-a03*b06)*d,(a30*b04-a31*b02+a33*b00)*d,(a21*b02-a20*b04-a23*b00)*d,
      (a11*b07-a10*b09-a12*b06)*d,(a00*b09-a01*b07+a02*b06)*d,(a31*b01-a30*b03-a32*b00)*d,(a20*b03-a21*b01+a22*b00)*d];
  }
  const apply = (m, p) => [0,1,2,3].map(r => m[r]*p[0] + m[4+r]*p[1] + m[8+r]*p[2] + m[12+r]*p[3]);

  // ---------- Shaders ----------
  const LIGHT = `
  vec3 shine(vec3 c, vec3 n, vec3 v){
    vec3 l = normalize(vec3(-.35,-.45,.82));
    if (dot(n, v) < 0.) n = -n;
    float d = max(0., dot(n, l));
    float rim = pow(1. - abs(dot(n, v)), 2.2);
    float hi = pow(max(0., dot(n, normalize(l + v))), 38.);
    return c * (.46 + .52 * d + .10 * max(n.z, 0.)) + vec3(.45,.6,.7) * hi + rim * vec3(.16,.27,.30);
  }`;
  const programs = {
    back: [`#version 300 es
      in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`,
      `#version 300 es
      precision mediump float; uniform vec2 res; uniform float time; out vec4 o;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){
        vec2 uv = gl_FragCoord.xy / res;
        vec3 col = mix(vec3(.004,.022,.034), vec3(.012,.075,.1), smoothstep(0.,.55,uv.y));
        col = mix(col, vec3(.035,.155,.19), smoothstep(.55,1.05,uv.y));
        col += vec3(.04,.13,.14) * exp(-pow((uv.x-.58)*1.5,2.) - pow((1.-uv.y)*2.3,2.)) * .7;
        float x = uv.x * res.x / res.y + uv.y * .32;
        float r = pow(max(0., sin(x*6.5 + time*.05)), 16.) + .8*pow(max(0., sin(x*10.7 - time*.04 + 1.7)), 20.);
        col += vec3(.10,.24,.24) * r * smoothstep(.25,1.,uv.y) * .13;
        vec2 c = uv - .5; col *= 1. - dot(c,c) * .6;
        col += (hash(gl_FragCoord.xy + fract(time)) - .5) / 255.;
        o = vec4(col, 1.);
      }`],
    slice: [`#version 300 es
      in vec3 p; in vec2 t; uniform mat4 vp; out vec2 uv; void main(){ uv = t; gl_Position = vp * vec4(p,1.); }`,
      `#version 300 es
      precision mediump float; in vec2 uv; uniform sampler2D img; uniform float alpha; out vec4 o;
      void main(){
        vec4 c = texture(img, uv);
        float edge = smoothstep(0., .1, uv.x) * smoothstep(1., .78, uv.x) * smoothstep(0., .18, uv.y) * smoothstep(1., .82, uv.y);
        o = vec4(c.rgb, c.a * alpha * edge);
      }`],
    fish: [`#version 300 es
      in vec3 p; in vec3 n; in vec2 t; uniform mat4 vp; out vec3 nor; out vec3 pos; out vec2 coord;
      void main(){ nor = n; pos = p; coord = t; gl_Position = vp * vec4(p,1.); }`,
      `#version 300 es
      precision highp float; in vec3 nor; in vec3 pos; in vec2 coord; uniform int species; uniform vec3 eye; out vec4 o;
      ${LIGHT}
      void main(){
        float x = coord.x, t = coord.y, y = sin(t);
        float stripe = .04 + .085 * sin(5.5*x + .24);
        vec3 color = mix(vec3(.78,.93,.96), vec3(.05,.46,.55), smoothstep(-.68,.55,y));
        color = mix(color, vec3(.036,.23,.32), smoothstep(.4,.94,y));
        float bands = .5 + .5*cos(x*116. + 5.*y + sin(x*29.));
        color *= 1. - .22*smoothstep(.02,.45,y)*smoothstep(.3,.95,bands);
        color = mix(color, vec3(1.,.70,.26), .95*(1.-smoothstep(.025,.075,abs(y-stripe)))*smoothstep(.09,.23,x));
        color *= .97 + .034*(.5 + .5*sin(x*390. + sin(35.*t)*1.5));
        color = mix(color, vec3(.99,.57,.2)*(.9 + .1*cos(t*69.)), smoothstep(.77,.99,x)*.91);
        if (species == 1) {
          vec3 skin = mix(vec3(.86,.87,.56), vec3(.29,.4,.16), smoothstep(-.74,.55,y));
          color = skin * (.9 + .15*(sin(46.*x + 3.*y)*sin(12.*t - 23.*x) + .72*cos(93.*x + 6.*t)));
          color = mix(color, vec3(.75,.9,.27), .5*(1.-smoothstep(.035,.14,abs(y-.12*sin(7.*x)))));
          color = mix(color, vec3(.76,.77,.23), .6*smoothstep(.72,1.,x));
        } else if (species == 2) {
          color = mix(vec3(.96,.99,1.), vec3(.30,.59,.89), smoothstep(-.8,.09,y));
          color = mix(color, vec3(.06,.15,.32), smoothstep(.12,.72,y));
          color *= .93 + .06*sin(28.*t + 180.*x);
          color = mix(color, vec3(1.,.92,.53), .83*(1.-smoothstep(.02,.05,abs(y-.09))));
          color = mix(color, vec3(.19,.32,.56), smoothstep(.84,.96,x));
        } else if (species == 3) {
          color = mix(vec3(1.,.89,.41), vec3(.85,.36,.04), smoothstep(-.85,.94,y));
          vec2 q = vec2(x*13., t*2.6); q.x += mod(floor(q.y), 2.) * .5;
          color = mix(color, vec3(.15,.11,.07), .9*(1.-smoothstep(.13,.21,length(fract(q)-.5)))*smoothstep(.15,.25,x)*(1.-smoothstep(.60,.76,x)));
          color = mix(color, vec3(1.,.69,.24)*(.89 + .11*cos(t*69.)), smoothstep(.77,.86,x));
        }
        float gill = abs(x - .218 + .039*y*y);
        color = mix(color, vec3(.08,.27,.34), .68*(1.-smoothstep(.002,.008,gill))*(1.-smoothstep(.42,.65,abs(y))));
        float e = length(vec2((x-.117)*.99, (y-.15)*.099));
        color = mix(color, vec3(.97,.76,.34), 1.-smoothstep(.021,.025,e));
        color = mix(color, vec3(.012,.042,.053), 1.-smoothstep(.014,.019,e));
        color = mix(color, vec3(1.), 1.-smoothstep(.001,.005,length(vec2(x-.112,(y-.215)*.099))));
        o = vec4(shine(color, normalize(nor), normalize(eye - pos)), 1.);
      }`],
    tracks: [`#version 300 es
      in vec3 p; in float a; uniform mat4 vp; out float alpha; void main(){ alpha = a; gl_Position = vp * vec4(p,1.); }`,
      `#version 300 es
      precision mediump float; in float alpha; out vec4 o;
      void main(){ o = vec4(mix(vec3(.30,.62,.80), vec3(.55,1.,.93), clamp(alpha*1.6,0.,1.)), alpha); }`],
    iso: [`#version 300 es
      in vec3 p; in vec3 n; in float w; uniform mat4 vp; out vec3 nor; out vec3 pos; out float swirl;
      void main(){ nor = n; pos = p; swirl = w; gl_Position = vp * vec4(p,1.); }`,
      `#version 300 es
      precision highp float; in vec3 nor; in vec3 pos; in float swirl; uniform vec3 eye; out vec4 o;
      ${LIGHT}
      void main(){
        vec3 base = swirl < 0. ? vec3(.075,.57,.99) : vec3(1.,.28,.16);
        vec3 tint = swirl < 0. ? vec3(.17,.84,.99) : vec3(1.,.63,.37);
        base = mix(mix(vec3(.73,.86,.91), tint, smoothstep(0.,3.5,abs(swirl))), base, smoothstep(3.5,7.,abs(swirl)));
        o = vec4(shine(base, normalize(nor), normalize(eye - pos)), .72 * (1. - smoothstep(7.6,8.9,pos.x)));
      }`]
  };
  function compile(vs, fs) {
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, make(gl.VERTEX_SHADER, vs)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const u = {}, a = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n); }
    return {p, u, a};
  }
  let P;
  try { P = Object.fromEntries(Object.entries(programs).map(([k, [v, f]]) => [k, compile(v, f)])); }
  catch (error) { console.warn('WakeLab view unavailable:', error.message); return null; }

  // ---------- Geometry and buffers ----------
  function vao(prog, layout, index) {
    const v = gl.createVertexArray(); gl.bindVertexArray(v);
    const buffers = {};
    for (const [name, size, stride, offset, key] of layout) {
      if (!(name in prog.a)) continue;
      if (!buffers[key]) { buffers[key] = gl.createBuffer(); }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[key]); gl.enableVertexAttribArray(prog.a[name]);
      gl.vertexAttribPointer(prog.a[name], size, gl.FLOAT, false, stride, offset);
    }
    let ib = null; if (index) { ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); }
    gl.bindVertexArray(null); return {v, buffers, ib};
  }
  const back = vao(P.back, [['p', 2, 0, 0, 'q']]);
  gl.bindBuffer(gl.ARRAY_BUFFER, back.buffers.q); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);

  // Fish: 193 sections × 49 points around each section, as in WakeLab's renderer.
  const I = 192, J = 48, R = J + 1, COUNT = (I + 1) * R;
  const fishPos = new Float32Array(COUNT * 3), fishNor = new Float32Array(COUNT * 3), fishUV = new Float32Array(COUNT * 2), fishIdx = [];
  for (let i = 0; i <= I; i++) for (let j = 0; j <= J; j++) {
    const k = i * R + j; fishUV[2*k] = i / I; fishUV[2*k+1] = j * Math.PI * 2 / J;
    if (i < I && j < J) fishIdx.push(k, k + 1, k + R, k + 1, k + R + 1, k + R);
  }
  for (let j = 1; j < J - 1; j++) { const k = I * R; fishIdx.push(k, k + j, k + j + 1); }
  const fish = vao(P.fish, [['p', 3, 0, 0, 'p'], ['n', 3, 0, 0, 'n'], ['t', 2, 0, 0, 't']], true);
  gl.bindVertexArray(fish.v);
  gl.bindBuffer(gl.ARRAY_BUFFER, fish.buffers.t); gl.bufferData(gl.ARRAY_BUFFER, fishUV, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fish.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(fishIdx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const co = Array.from({length: R}, (_, j) => Math.cos(j * Math.PI / 24)), si = Array.from({length: R}, (_, j) => Math.sin(j * Math.PI / 24));
  function updateFish(s, b) {
    for (let i = 0; i <= I; i++) {
      const x = i / I - .5, t = i * 4;
      for (let j = 0; j <= J; j++) {
        const y = b[t] + b[t+2] * co[j], z = b[t+3] * si[j], k = 3 * (i * R + j);
        fishPos[k] = s[0] + x*s[6] + y*s[9] + z*s[12]; fishPos[k+1] = s[1] + x*s[7] + y*s[10] + z*s[13]; fishPos[k+2] = s[2] + x*s[8] + y*s[11] + z*s[14];
      }
    }
    // Smooth normals from the surface grid (central differences along and around the body).
    for (let i = 0; i <= I; i++) for (let j = 0; j <= J; j++) {
      const at = (ii, jj) => 3 * (clamp(ii, 0, I) * R + ((jj + J) % J));
      const a = at(i + 1, j), b2 = at(i - 1, j), c = at(i, j + 1), d = at(i, j - 1), k = 3 * (i * R + j);
      const tu = [fishPos[a]-fishPos[b2], fishPos[a+1]-fishPos[b2+1], fishPos[a+2]-fishPos[b2+2]];
      const tv = [fishPos[c]-fishPos[d], fishPos[c+1]-fishPos[d+1], fishPos[c+2]-fishPos[d+2]];
      const n = unit(cross(tu, tv)); fishNor[k] = n[0]; fishNor[k+1] = n[1]; fishNor[k+2] = n[2];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, fish.buffers.p); gl.bufferData(gl.ARRAY_BUFFER, fishPos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, fish.buffers.n); gl.bufferData(gl.ARRAY_BUFFER, fishNor, gl.DYNAMIC_DRAW);
  }

  // Vorticity cut: a horizontal plane through the fish, coloured by ω·n (±7 U/L), calm water left clear.
  // Region of the cut: the fish and its near wake. Row 0 of the image is y0.
  const CUT = {width: 336, height: 176, x0: -1.8, x1: 6.6, y0: -2.2, y1: 2.2};
  const slice = vao(P.slice, [['p', 3, 0, 0, 'p'], ['t', 2, 0, 0, 't']]);
  gl.bindBuffer(gl.ARRAY_BUFFER, slice.buffers.t); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0, 1,0, 0,1, 1,1]), gl.STATIC_DRAW);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const pixels = new Uint8Array(CUT.width * CUT.height * 4);
  const palette = ['#2574dd','#2ab6e1','#16334a','#fa9c50','#ea3e3c'].map(c => [1,3,5].map(i => parseInt(c.slice(i, i+2), 16)));
  const lut = Array.from({length: 1025}, (_, i) => { const j = Math.min(3, i >> 8), t = i / 256 - j; return palette[j].map((v, k) => v * (1 - t) + t * palette[j+1][k]); });
  let sliceZ = 0, region = {...CUT};
  function updateSlice(data, z, at) {
    region = at;
    for (let i = 0; i < data.length; i++) {
      const f = data[i], o = 4 * i;
      if (!(f > -1e11)) { pixels[o+3] = 0; continue; } // body, outside the domain, or undefined
      const c = lut[clamp(Math.round((f + 7) / 14 * 1024), 0, 1024)];
      pixels[o] = c[0]; pixels[o+1] = c[1]; pixels[o+2] = c[2];
      pixels[o+3] = Math.round(255 * Math.min(.9, Math.pow(clamp((Math.abs(f) - .35) / 4.5, 0, 1), .7)));
    }
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, CUT.width, CUT.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    sliceZ = z;
    gl.bindBuffer(gl.ARRAY_BUFFER, slice.buffers.p);
    const {x0, x1, y0, y1} = region;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0,y0,z, x1,y0,z, x0,y1,z, x1,y1,z]), gl.DYNAMIC_DRAW);
  }

  // Tracers: the solver's 2100 particles, drawn as fading trails over their last positions.
  const NP = 2100, HIST = 7;
  const hist = new Float32Array(NP * HIST * 3), alive = new Float32Array(NP * HIST);
  let histHead = 0, histCount = 0;
  const trackData = new Float32Array(NP * (HIST - 1) * 2 * 4);
  const tracks = vao(P.tracks, [['p', 3, 16, 0, 'v'], ['a', 1, 16, 12, 'v']]);
  let trackVerts = 0;
  function updateTracks(v) {
    histHead = (histHead + 1) % HIST; histCount = Math.min(HIST, histCount + 1);
    for (let i = 0; i < NP; i++) {
      const o = (i * HIST + histHead) * 3;
      hist[o] = v[4*i]; hist[o+1] = v[4*i+1]; hist[o+2] = v[4*i+2];
      alive[i * HIST + histHead] = v[4*i+3] < 0 ? -1 : Math.max(0, v[4*i+3]);
    }
    let n = 0;
    for (let i = 0; i < NP; i++) for (let k = 0; k < histCount - 1; k++) {
      const a = (histHead - k + HIST) % HIST, b = (a - 1 + HIST) % HIST;
      if (alive[i*HIST + a] < 0) break;
      const fade = (1 - k / (HIST - 1)), w = clamp(alive[i*HIST + a] * 2.8, 0, 1), alpha = fade * fade * (.16 + .62 * w);
      for (const [h, al] of [[a, alpha], [b, alpha * .55]]) {
        const o = (i * HIST + h) * 3; trackData.set([hist[o], hist[o+1], hist[o+2], al], n * 4); n++;
      }
    }
    trackVerts = n;
    gl.bindBuffer(gl.ARRAY_BUFFER, tracks.buffers.v); gl.bufferData(gl.ARRAY_BUFFER, trackData.subarray(0, n * 4), gl.DYNAMIC_DRAW);
  }

  // Vortex surfaces (optional): the solver's iso-surface, 7 floats per vertex (position, normal, swirl).
  const iso = vao(P.iso, [['p', 3, 28, 0, 'v'], ['n', 3, 28, 12, 'v'], ['w', 1, 28, 24, 'v']], true);
  let isoCount = 0;
  function updateIso(d) {
    isoCount = d ? d.ids.length : 0; if (!isoCount) return;
    gl.bindVertexArray(iso.v);
    gl.bindBuffer(gl.ARRAY_BUFFER, iso.buffers.v); gl.bufferData(gl.ARRAY_BUFFER, d.verts, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iso.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.ids, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);
  }

  // ---------- Camera ----------
  let W = 1, H = 1, dpr = 1, vp = null, inv = null, eye = [0, 0, 0];
  const view = {focus: [1.35, 0, -.15], az: -.35, el: .62, dist: 7};
  const smoothCam = [0, 0], follow = [1.35, 0];
  function camera() {
    const aspect = W / H;
    // Frame the fish and its near wake (about −1.4…5 L downstream) whatever the screen shape.
    // Portrait screens frame a shorter stretch of wake so the fish stays large.
    const fov = .62, span = aspect < 1 ? 2.9 : 6.6, need = span / 2 / Math.tan(fov / 2) / Math.min(aspect, 1.9);
    // Follow the fish along the tank, a little towards its wake.
    view.focus[0] = clamp(follow[0], -1.2, 6.4);
    view.dist = clamp(need, 3.2, 16);
    const az = view.az + smoothCam[0] * .12, el = clamp(view.el + smoothCam[1] * .08, .2, 1.2);
    eye = [view.focus[0] + view.dist * Math.cos(el) * Math.sin(-az) * -1, view.focus[1] - view.dist * Math.cos(el) * Math.cos(az), view.focus[2] + view.dist * Math.sin(el)];
    vp = mul(perspective(fov, aspect, .1, 80), lookAt(eye, view.focus, [0, 0, 1])); inv = inverse(vp);
  }
  function resize() {
    const r = canvas.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); camera(); draw();
  }
  function toPlane(nx, ny, z) {
    const a = apply(inv, [nx, ny, -1, 1]), b = apply(inv, [nx, ny, 1, 1]);
    const p0 = a.slice(0, 3).map(v => v / a[3]), p1 = b.slice(0, 3).map(v => v / b[3]), t = (z - p0[2]) / (p1[2] - p0[2]);
    return [p0[0] + (p1[0]-p0[0]) * t, p0[1] + (p1[1]-p0[1]) * t];
  }
  function screenOf(p) { const c = apply(vp, [...p, 1]); return [(c[0] / c[3] * .5 + .5) * W, (.5 - c[1] / c[3] * .5) * H]; }

  // ---------- Draw ----------
  const layers = {slice: true, tracks: true, iso: false};
  let latest = null, time = 0, frames = 0;
  function draw() {
    if (!vp) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(.01, .05, .07, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(P.back.p); gl.uniform2f(P.back.u.res, canvas.width, canvas.height); gl.uniform1f(P.back.u.time, time);
    gl.bindVertexArray(back.v); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!latest) { gl.bindVertexArray(null); return; }
    const vpf = new Float32Array(vp);
    // The cut goes first without writing depth, so the whole fish stays visible above its own plane.
    gl.enable(gl.DEPTH_TEST);
    if (layers.slice) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.useProgram(P.slice.p); gl.uniformMatrix4fv(P.slice.u.vp, false, vpf); gl.uniform1f(P.slice.u.alpha, layers.iso ? .55 : .9);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(P.slice.u.img, 0);
      gl.bindVertexArray(slice.v); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND);
    }
    gl.depthMask(true);
    gl.useProgram(P.fish.p); gl.uniformMatrix4fv(P.fish.u.vp, false, vpf); gl.uniform3fv(P.fish.u.eye, eye); gl.uniform1i(P.fish.u.species, species);
    gl.bindVertexArray(fish.v); gl.drawElements(gl.TRIANGLES, fishIdx.length, gl.UNSIGNED_SHORT, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (layers.iso && isoCount) {
      gl.useProgram(P.iso.p); gl.uniformMatrix4fv(P.iso.u.vp, false, vpf); gl.uniform3fv(P.iso.u.eye, eye);
      gl.bindVertexArray(iso.v); gl.drawElements(gl.TRIANGLES, isoCount, gl.UNSIGNED_INT, 0);
    }
    gl.depthMask(false);
    if (layers.tracks && trackVerts) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(P.tracks.p); gl.uniformMatrix4fv(P.tracks.u.vp, false, vpf);
      gl.bindVertexArray(tracks.v); gl.drawArrays(gl.LINES, 0, trackVerts);
    }
    gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
    frames++;
  }
  function report() {
    const d = canvas.dataset;
    d.renderer = 'wakelab'; d.mode = mode; d.grid = grid; d.species = types[species].id; d.frame = latest ? latest.frame : 0; d.frames = frames;
    if (latest) { const c = screenOf([latest.s[0], latest.s[1], latest.s[2]]); d.fishX = c[0].toFixed(1); d.fishY = c[1].toFixed(1); d.yaw = latest.s[18].toFixed(3); d.y = latest.s[1].toFixed(3); d.x = latest.s[0].toFixed(3); d.cycles = latest.cycles.toFixed(2); d.freq = latest.freq.toFixed(3); d.kappa = fishState.kappa.toFixed(2); d.solveMs = latest.ms.toFixed(1); }
    d.layers = Object.keys(layers).filter(k => layers[k]).join(' ');
    d.re = params.re; d.amp = params.amp; d.inflow = params.inflow; d.freqSet = params.freq.toFixed(4);
  }

  // ---------- Solver and swimming ----------
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Live parameters (applied from the next frame, no restart): Re, tail-beat frequency f* (cycles per L/U),
  // amplitude factor A and inflow U (in U0). The default tank is still water: a free-swimming pool.
  const params = {re: 2000, freq: 1 / .64, amp: 1, inflow: 0};
  let worker = null, ready = false, inflight = false, grid = 12, species = 0, mode = 'intro';
  let paused = false, visible = true, activeUntil = 0, dart = 0, readySent = false, started = 0;
  const target = [-1.6, .2, 0], pointer = {active: false, moved: -1e9};
  const keys = new Set(); let lastKey = -1e9;
  // Swimming state. Heading ψ is the yaw of the body; the nose points along (−cos ψ, sin ψ).
  const fishState = {x: 1.2, y: 0, z: 0, psi: 0, rate: 0, v: 0, kappa: 0};
  let laps = 0;
  const now = () => performance.now() / 1000;
  const autoplay = () => !paused && !reduced.matches;
  const allowed = () => visible && !document.hidden && !(hooks.isBlocked && hooks.isBlocked());
  // Kinematic swimming model (dt = 0.02 L/U per frame). The fish turns towards its goal with a bounded
  // turn rate, swims along its heading at v = 0.42 f* A relative to the water and is carried by the
  // inflow. Its body bends along the path with curvature κ = ψ̇ / v. The solver then moves this body
  // through the fluid; the flow, wake and loads are computed.
  function swim(dt) {
    const f = fishState, boost = dart > 0 ? 1 : 0, amp = params.amp * (1 + .25 * boost), freq = params.freq * (1 + .45 * boost);
    const dx = target[0] - f.x, dy = target[1] - f.y, dist = Math.hypot(dx, dy);
    const cruise = .42 * freq * amp;
    let rate = 0;
    if (dist > .35) rate = clamp(2.4 * wrap(Math.atan2(dy, -dx) - f.psi), -1.6, 1.6); // close to the goal: keep heading, glide through
    f.rate += (rate - f.rate) * Math.min(1, dt * 8);
    const v = cruise * clamp(dist / .9, .35, 1);
    f.v += (v - f.v) * Math.min(1, dt * 3);
    f.psi += f.rate * dt;
    f.x = clamp(f.x + (-Math.cos(f.psi) * f.v + params.inflow) * dt, RANGE.low[0], RANGE.high[0]);
    f.y = clamp(f.y + Math.sin(f.psi) * f.v * dt, RANGE.low[1], RANGE.high[1]);
    f.z += clamp(target[2] - f.z, -.6 * dt, .6 * dt);
    f.kappa = clamp(f.rate / Math.max(f.v, .25), -2.5, 2.5);
    const pitch = clamp(-1.4 * (target[2] - f.z), RANGE.low[4], RANGE.high[4]);
    return [f.x, f.y, f.z, f.psi, pitch, amp, freq, species, 0, 1, .45, params.inflow, 1 / params.re, params.re, f.kappa];
  }
  // Without input the fish swims laps of the tank, turning at each end.
  function wander() {
    const f = fishState;
    if (Math.hypot(target[0] - f.x, target[1] - f.y) < .5 || mode === 'intro' && laps === 0 && target[0] > 0) {
      laps++; const west = target[0] > 2.6;
      target[0] = west ? -1.7 : 6.6; target[1] = (west ? .25 : -.25) * (laps % 3 ? 1 : -1); target[2] = .12 * Math.sin(laps);
    }
  }
  function step() {
    if (!ready || inflight || !allowed()) return;
    const t = now() - started;
    if (mode === 'intro' && t > 2.6) ready_();
    if (keys.size) {
      // Arrow keys give a swimming direction on screen (← upstream, → downstream, ↑ / ↓ across); W / S rise and sink.
      const go = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0), dx = go('right', 'left'), dy = go('up', 'down');
      if (dx || dy) { const n = Math.hypot(dx, dy); target[0] = clamp(fishState.x + 1.6 * dx / n, RANGE.low[0], RANGE.high[0]); target[1] = clamp(fishState.y + 1.6 * dy / n, RANGE.low[1], RANGE.high[1]); }
      target[2] = clamp(target[2] + .012 * go('rise', 'sink'), RANGE.low[2], RANGE.high[2]);
    } else if (!(pointer.active && now() - pointer.moved < 6) && now() - lastKey > 6) wander(); // input holds its goal for 6 s
    if (dart > 0) dart -= 1;
    const command = swim(.02);
    follow[0] += (fishState.x + .9 - follow[0]) * .04;
    const cx = clamp(follow[0], -1.2, 6.4), plane = layers.slice ? {...CUT, x0: Math.max(-3, cx - 4.2), x1: Math.min(9, cx + 4.2)} : null;
    inflight = true;
    worker.postMessage({command, plane, iso: layers.iso ? {level: .48, kind: 2} : null});
  }
  function receive(e) {
    const d = e.data;
    if (d.error) { hooks.onError?.(d.error); ready = false; return; }
    if (d.ready) { ready = true; started = now(); step(); return; }
    inflight = false; latest = d; time = d.frame * .02;
    updateFish(d.s, d.body); updateTracks(d.particles);
    if (d.slice) updateSlice(d.slice, d.s[2], d.region);
    updateIso(d.iso);
    camera(); draw(); if (d.frame % 3 === 0 || !running()) report();
    if (running()) step(); else report();
  }
  const running = () => allowed() && (autoplay() || now() < activeUntil || mode === 'intro' && !reduced.matches);
  function boot() {
    if (worker) worker.terminate();
    ready = false; inflight = false; latest = null; histCount = 0; isoCount = 0; trackVerts = 0;
    Object.assign(fishState, {x: 1.2, y: 0, z: 0, psi: 0, rate: 0, v: 0, kappa: 0}); laps = 0;
    target[0] = -1.6; target[1] = .2; target[2] = 0; follow[0] = 2.1;
    worker = new Worker(new URL('./wakelab/worker.js', import.meta.url), {type: 'module'});
    worker.onmessage = receive; worker.onerror = e => hooks.onError?.(e.message || 'worker');
    worker.postMessage({init: true, h: grid, range: RANGE, pose: [fishState.x, fishState.y, fishState.z]});
    report();
  }
  function ready_() { if (mode === 'intro') mode = 'free'; if (!readySent) { readySent = true; hooks.onReady?.(); } }
  function kick() { if (running()) step(); }
  function interact(seconds = 3, decisive = true) { activeUntil = Math.max(activeUntil, now() + seconds); if (decisive) ready_(); kick(); }

  // ---------- Input ----------
  let lastClient = null;
  const goal = (e) => {
    const r = canvas.getBoundingClientRect(), p = toPlane((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2, fishState.z);
    target[0] = clamp(p[0], RANGE.low[0], RANGE.high[0]); target[1] = clamp(p[1], RANGE.low[1], RANGE.high[1]);
  };
  canvas.addEventListener('pointermove', e => {
    const moved = lastClient && Math.hypot(e.clientX - lastClient[0], e.clientY - lastClient[1]) > .5; lastClient = [e.clientX, e.clientY];
    const r = canvas.getBoundingClientRect(), nx = (e.clientX - r.left) / r.width * 2 - 1, ny = 1 - (e.clientY - r.top) / r.height * 2;
    if (moved) { smoothCam[0] += (nx - smoothCam[0]) * .05; smoothCam[1] += (ny - smoothCam[1]) * .05; }
    if (!moved || mode === 'intro') return;
    goal(e); pointer.active = true; pointer.moved = now();
    if (e.pointerType === 'mouse') interact(2.5, false);
  });
  canvas.addEventListener('pointerleave', () => { pointer.active = false; });
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    goal(e); pointer.active = e.pointerType === 'mouse'; pointer.moved = now(); dart = 40; interact(3.5);
  });
  const keyMap = {ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'up', ArrowDown: 'down', w: 'rise', W: 'rise', s: 'sink', S: 'sink'};
  addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!(hooks.canSteer ? hooks.canSteer(e) : document.activeElement === canvas)) return;
    if (e.key === 'Shift') { dart = 40; interact(3); return; }
    const k = keyMap[e.key]; if (!k) return;
    e.preventDefault(); keys.add(k); lastKey = now(); interact(3);
  });
  addEventListener('keyup', e => { const k = keyMap[e.key]; if (k) { keys.delete(k); lastKey = now(); } });
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); worker?.terminate(); hooks.onLost?.(); });
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
  reduced.addEventListener('change', () => { if (reduced.matches) ready_(); kick(); });

  // ---------- Start ----------
  // Phones start on the coarse grid; desktops on H12 (about 14 ms per frame on one CPU core).
  grid = (Math.min(innerWidth, innerHeight) < 600 || (navigator.hardwareConcurrency || 4) < 4) ? 8 : 12;
  resize(); boot();
  if (reduced.matches) ready_();

  return {
    types, grids: GRIDS,
    get species() { return species; }, get grid() { return grid; }, get layers() { return {...layers}; },
    setSpecies(k) { if (k !== species && types[k]) { species = k; boot(); interact(3, false); } },
    setGrid(h) { if (GRIDS.includes(h) && h !== grid) { grid = h; boot(); interact(3, false); } },
    params: () => ({...params}),
    // Live parameters: Re 500–20,000, f* 0–2.5, A 0–1.2, U 0–1.5 (U0). Applied from the next frame.
    setParam(name, value) {
      const limits = {re: [500, 20000], freq: [0, 2.5], amp: [0, 1.2], inflow: [0, 1.5]};
      if (!(name in limits) || !Number.isFinite(value)) return;
      params[name] = clamp(value, ...limits[name]); report(); interact(2, false);
    },
    setLayer(name, on) { if (name in layers) { layers[name] = !!on; draw(); report(); interact(2, false); } },
    setVisible(v) { visible = v; if (v) kick(); },
    // Pause is immediate: it also ends any grace period left by earlier input.
    setPaused(v) { paused = v; if (v) activeUntil = 0; else kick(); report(); },
    get paused() { return paused; },
    kick, resize,
    silhouette(k, color = 'currentColor') {
      const data = model(k), pts = [];
      for (let j = 0; j <= 192; j += 4) pts.push([(j / 192 * 92 + 4).toFixed(1), (data.samples[j].h * 80).toFixed(1)]);
      const top = pts.map(([x, y]) => x + ',' + (16 - y)).join(' '), bottom = pts.reverse().map(([x, y]) => x + ',' + (16 + +y)).join(' ');
      return '<svg viewBox="0 0 100 32" aria-hidden="true"><polygon fill="' + color + '" points="' + top + ' ' + bottom + '"/></svg>';
    }
  };
}
window.createWakeLab = createWakeLab;
