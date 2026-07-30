// SPECIMEN 02 — LIQUID. No rigid bodies: a real-time GPU fluid. A stable-fluids
// solver (advection → curl/vorticity → divergence → Jacobi pressure → gradient
// subtract) runs in WebGL2 half-float buffers; the pointer injects ink and
// velocity. Dye is mapped to the warm world (cream → amber → sepia → oxblood).
// The sim runs at half resolution and upscales — frame rate is never traded.
import { preload, type Shell } from "./shell";

const SIM_RES = 128; // velocity/pressure field resolution
const DYE_RES = 512; // dye field resolution (upscaled to the canvas)
const PRESSURE_ITERS = 20;
const CURL = 28;
const VEL_DISSIPATION = 0.3;
const DYE_DISSIPATION = 0.28; // ink lingers — the field stays dense and alive
const SPLAT_RADIUS = 0.25;

const BASE_VERT = `#version 300 es
precision highp float;
in vec2 aPosition;
out vec2 vUv; out vec2 vL; out vec2 vR; out vec2 vT; out vec2 vB;
uniform vec2 texelSize;
void main(){
  vUv = aPosition*0.5+0.5;
  vL = vUv - vec2(texelSize.x,0.0);
  vR = vUv + vec2(texelSize.x,0.0);
  vT = vUv + vec2(0.0,texelSize.y);
  vB = vUv - vec2(0.0,texelSize.y);
  gl_Position = vec4(aPosition,0.0,1.0);
}`;

const F_HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
out vec4 fragColor;`;

const SPLAT = `${F_HEAD}
uniform sampler2D uTarget; uniform float aspectRatio; uniform vec3 color;
uniform vec2 point; uniform float radius;
void main(){
  vec2 p = vUv - point; p.x *= aspectRatio;
  vec3 splat = exp(-dot(p,p)/radius)*color;
  fragColor = vec4(texture(uTarget,vUv).xyz + splat, 1.0);
}`;

const ADVECT = `${F_HEAD}
uniform sampler2D uVelocity; uniform sampler2D uSource; uniform vec2 texelSize;
uniform float dt; uniform float dissipation;
void main(){
  vec2 coord = vUv - dt*texture(uVelocity,vUv).xy*texelSize;
  fragColor = texture(uSource,coord)/(1.0+dissipation*dt);
}`;

const DIVERGENCE = `${F_HEAD}
uniform sampler2D uVelocity;
void main(){
  float L=texture(uVelocity,vL).x; float R=texture(uVelocity,vR).x;
  float T=texture(uVelocity,vT).y; float B=texture(uVelocity,vB).y;
  vec2 C=texture(uVelocity,vUv).xy;
  if(vL.x<0.0)L=-C.x; if(vR.x>1.0)R=-C.x; if(vT.y>1.0)T=-C.y; if(vB.y<0.0)B=-C.y;
  fragColor=vec4(0.5*(R-L+T-B),0.0,0.0,1.0);
}`;

const CURL_SHADER = `${F_HEAD}
uniform sampler2D uVelocity;
void main(){
  float L=texture(uVelocity,vL).y; float R=texture(uVelocity,vR).y;
  float T=texture(uVelocity,vT).x; float B=texture(uVelocity,vB).x;
  fragColor=vec4(0.5*(R-L-(T-B)),0.0,0.0,1.0);
}`;

const VORTICITY = `${F_HEAD}
uniform sampler2D uVelocity; uniform sampler2D uCurl; uniform float curl; uniform float dt;
void main(){
  float L=texture(uCurl,vL).x; float R=texture(uCurl,vR).x;
  float T=texture(uCurl,vT).x; float B=texture(uCurl,vB).x; float C=texture(uCurl,vUv).x;
  vec2 force=0.5*vec2(abs(T)-abs(B), abs(R)-abs(L));
  force/=length(force)+0.0001; force*=curl*C; force.y*=-1.0;
  vec2 vel=texture(uVelocity,vUv).xy + force*dt;
  fragColor=vec4(clamp(vel,-1000.0,1000.0),0.0,1.0);
}`;

const PRESSURE = `${F_HEAD}
uniform sampler2D uPressure; uniform sampler2D uDivergence;
void main(){
  float L=texture(uPressure,vL).x; float R=texture(uPressure,vR).x;
  float T=texture(uPressure,vT).x; float B=texture(uPressure,vB).x;
  float div=texture(uDivergence,vUv).x;
  fragColor=vec4((L+R+B+T-div)*0.25,0.0,0.0,1.0);
}`;

const GRAD_SUB = `${F_HEAD}
uniform sampler2D uPressure; uniform sampler2D uVelocity;
void main(){
  float L=texture(uPressure,vL).x; float R=texture(uPressure,vR).x;
  float T=texture(uPressure,vT).x; float B=texture(uPressure,vB).x;
  vec2 v=texture(uVelocity,vUv).xy - vec2(R-L,T-B);
  fragColor=vec4(v,0.0,1.0);
}`;

const CLEAR = `${F_HEAD}
uniform sampler2D uTexture; uniform float value;
void main(){ fragColor = value*texture(uTexture,vUv); }`;

// dye density → the warm world ramp (matches specimen-02.jpg)
const DISPLAY = `${F_HEAD}
uniform sampler2D uDye;
void main(){
  float d = clamp(texture(uDye,vUv).r, 0.0, 1.0);
  vec3 cream=vec3(0.925,0.894,0.824);
  vec3 amber=vec3(0.60,0.35,0.16);
  vec3 sepia=vec3(0.36,0.16,0.08);
  vec3 oxblood=vec3(0.17,0.06,0.04);
  vec3 col=cream;
  col=mix(col,amber,smoothstep(0.0,0.35,d));
  col=mix(col,sepia,smoothstep(0.30,0.70,d));
  col=mix(col,oxblood,smoothstep(0.65,1.0,d));
  fragColor=vec4(col,1.0);
}`;

interface FBO {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
  texelX: number;
  texelY: number;
}
interface DoubleFBO {
  read: FBO;
  write: FBO;
  swap(): void;
  w: number;
  h: number;
  texelX: number;
  texelY: number;
}

export async function start(shell: Shell): Promise<() => void> {
  // poster shows first and cross-dissolves to the live sim once it is warm
  const poster = document.createElement("img");
  poster.className = "spec-still";
  poster.src = shell.posterUrl;
  poster.alt = document.body.dataset.alt || "";
  poster.style.zIndex = "2";
  shell.stage.appendChild(poster);
  await preload(shell.posterUrl);

  const canvas = document.createElement("canvas");
  canvas.style.zIndex = "1";
  shell.stage.insertBefore(canvas, poster);

  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  });

  // Fallback: no WebGL2 / no float targets → just leave the poster up.
  if (!gl || !gl.getExtension("EXT_color_buffer_float")) {
    poster.style.zIndex = "1";
    canvas.remove();
    return () => poster.remove();
  }
  gl.getExtension("OES_texture_float_linear");

  // --- GL plumbing ---
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(s) || "shader compile failed");
    return s;
  };
  const vert = compile(gl.VERTEX_SHADER, BASE_VERT);
  const makeProgram = (fragSrc: string) => {
    const p = gl.createProgram()!;
    gl.attachShader(p, vert);
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) || "link failed");
    const uniforms: Record<string, WebGLUniformLocation> = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i)!.name;
      uniforms[name] = gl.getUniformLocation(p, name)!;
    }
    return { program: p, uniforms };
  };

  let programs;
  try {
    programs = {
      splat: makeProgram(SPLAT),
      advect: makeProgram(ADVECT),
      divergence: makeProgram(DIVERGENCE),
      curl: makeProgram(CURL_SHADER),
      vorticity: makeProgram(VORTICITY),
      pressure: makeProgram(PRESSURE),
      gradSub: makeProgram(GRAD_SUB),
      clear: makeProgram(CLEAR),
      display: makeProgram(DISPLAY),
    };
  } catch {
    poster.style.zIndex = "1";
    canvas.remove();
    return () => poster.remove();
  }

  // fullscreen triangle
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);

  const RGBA16F = gl.RGBA16F;
  const createFBO = (w: number, h: number, filter: number): FBO => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h, texelX: 1 / w, texelY: 1 / h };
  };
  const createDouble = (w: number, h: number, filter: number): DoubleFBO => {
    let a = createFBO(w, h, filter);
    let b = createFBO(w, h, filter);
    return {
      w, h, texelX: 1 / w, texelY: 1 / h,
      get read() { return a; },
      get write() { return b; },
      swap() { const t = a; a = b; b = t; },
    };
  };

  let velocity = createDouble(SIM_RES, SIM_RES, gl.LINEAR);
  let dye = createDouble(DYE_RES, DYE_RES, gl.LINEAR);
  const divergence = createFBO(SIM_RES, SIM_RES, gl.NEAREST);
  const curlFBO = createFBO(SIM_RES, SIM_RES, gl.NEAREST);
  let pressure = createDouble(SIM_RES, SIM_RES, gl.NEAREST);

  const blit = (target: FBO | null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : gl.drawingBufferWidth, target ? target.h : gl.drawingBufferHeight);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const bindTex = (u: WebGLUniformLocation, tex: WebGLTexture, unit: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(u, unit);
  };

  // --- canvas sizing ---
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
  };
  resize();
  window.addEventListener("resize", resize);

  // --- input ---
  interface Splat { x: number; y: number; dx: number; dy: number; amount: number }
  const queue: Splat[] = [];
  let lastX = 0;
  let lastY = 0;
  let have = false;
  const onMove = (e: PointerEvent) => {
    const x = e.clientX / window.innerWidth;
    const y = 1 - e.clientY / window.innerHeight;
    if (have) {
      queue.push({ x, y, dx: (x - lastX) * 3000, dy: (y - lastY) * 3000, amount: 0.9 });
    }
    lastX = x;
    lastY = y;
    have = true;
  };
  window.addEventListener("pointermove", onMove);

  const applySplat = (s: Splat) => {
    const aspect = canvas.width / canvas.height;
    // velocity
    gl.useProgram(programs.splat.program);
    gl.uniform1f(programs.splat.uniforms.aspectRatio, aspect);
    gl.uniform2f(programs.splat.uniforms.point, s.x, s.y);
    gl.uniform1f(programs.splat.uniforms.radius, (SPLAT_RADIUS / 100) * (1 + aspect) * 0.5);
    bindTex(programs.splat.uniforms.uTarget, velocity.read.tex, 0);
    gl.uniform3f(programs.splat.uniforms.color, s.dx, s.dy, 0);
    blit(velocity.write);
    velocity.swap();
    // dye density (stored in .r)
    bindTex(programs.splat.uniforms.uTarget, dye.read.tex, 0);
    gl.uniform3f(programs.splat.uniforms.color, s.amount, s.amount, s.amount);
    blit(dye.write);
    dye.swap();
  };

  // --- ambient life ---
  // A continuous stir at a slowly DRIFTING point (never accumulates a jet at one
  // spot) keeps the fluid alive under a still cursor; plus a denser ink pulse
  // every few seconds.
  let pulseT = 0;
  const ambient = (dt: number, t: number) => {
    const sx = 0.5 + 0.32 * Math.sin(t * 0.5);
    const sy = 0.5 + 0.26 * Math.cos(t * 0.41);
    queue.push({ x: sx, y: sy, dx: Math.cos(t * 1.3) * 42, dy: Math.sin(t * 0.9) * 42, amount: 0.015 });
    pulseT += dt;
    if (pulseT > 3.0) {
      pulseT = 0;
      const x = 0.5 + 0.3 * Math.sin(t * 0.7);
      const y = 0.45 + 0.22 * Math.cos(t * 0.37);
      queue.push({ x, y, dx: Math.cos(t) * 90, dy: Math.sin(t * 1.3) * 90, amount: 0.55 });
    }
  };

  // --- sim step ---
  const texel = (p: { texelX: number; texelY: number }, u: WebGLUniformLocation | undefined) => {
    if (u) gl.uniform2f(u, p.texelX, p.texelY);
  };
  const step = (dt: number) => {
    gl.disable(gl.BLEND);

    // curl
    gl.useProgram(programs.curl.program);
    texel(velocity, programs.curl.uniforms.texelSize);
    bindTex(programs.curl.uniforms.uVelocity, velocity.read.tex, 0);
    blit(curlFBO);

    // vorticity
    gl.useProgram(programs.vorticity.program);
    texel(velocity, programs.vorticity.uniforms.texelSize);
    bindTex(programs.vorticity.uniforms.uVelocity, velocity.read.tex, 0);
    bindTex(programs.vorticity.uniforms.uCurl, curlFBO.tex, 1);
    gl.uniform1f(programs.vorticity.uniforms.curl, CURL);
    gl.uniform1f(programs.vorticity.uniforms.dt, dt);
    blit(velocity.write);
    velocity.swap();

    // divergence
    gl.useProgram(programs.divergence.program);
    texel(velocity, programs.divergence.uniforms.texelSize);
    bindTex(programs.divergence.uniforms.uVelocity, velocity.read.tex, 0);
    blit(divergence);

    // clear pressure (dissipate)
    gl.useProgram(programs.clear.program);
    bindTex(programs.clear.uniforms.uTexture, pressure.read.tex, 0);
    gl.uniform1f(programs.clear.uniforms.value, 0.8);
    blit(pressure.write);
    pressure.swap();

    // jacobi pressure
    gl.useProgram(programs.pressure.program);
    texel(velocity, programs.pressure.uniforms.texelSize);
    bindTex(programs.pressure.uniforms.uDivergence, divergence.tex, 0);
    for (let i = 0; i < PRESSURE_ITERS; i++) {
      bindTex(programs.pressure.uniforms.uPressure, pressure.read.tex, 1);
      blit(pressure.write);
      pressure.swap();
    }

    // gradient subtract
    gl.useProgram(programs.gradSub.program);
    texel(velocity, programs.gradSub.uniforms.texelSize);
    bindTex(programs.gradSub.uniforms.uPressure, pressure.read.tex, 0);
    bindTex(programs.gradSub.uniforms.uVelocity, velocity.read.tex, 1);
    blit(velocity.write);
    velocity.swap();

    // advect velocity
    gl.useProgram(programs.advect.program);
    texel(velocity, programs.advect.uniforms.texelSize);
    bindTex(programs.advect.uniforms.uVelocity, velocity.read.tex, 0);
    bindTex(programs.advect.uniforms.uSource, velocity.read.tex, 1);
    gl.uniform1i(programs.advect.uniforms.uSource, 0);
    gl.uniform1f(programs.advect.uniforms.dt, dt);
    gl.uniform1f(programs.advect.uniforms.dissipation, VEL_DISSIPATION);
    blit(velocity.write);
    velocity.swap();

    // advect dye
    texel(dye, programs.advect.uniforms.texelSize);
    bindTex(programs.advect.uniforms.uVelocity, velocity.read.tex, 0);
    bindTex(programs.advect.uniforms.uSource, dye.read.tex, 1);
    gl.uniform1f(programs.advect.uniforms.dissipation, DYE_DISSIPATION);
    blit(dye.write);
    dye.swap();
  };

  const render = () => {
    gl.useProgram(programs.display.program);
    bindTex(programs.display.uniforms.uDye, dye.read.tex, 0);
    blit(null);
  };

  // A sustained central plume seeded over the first frames (see `seedFrames`),
  // so when the poster dissolves the field already holds a warm ink bloom that
  // drifts gently upward like the reference — not a symmetric exploding ring.
  let seedFrames = 42;
  const seed = () => {
    // DYE ONLY (zero velocity) so it accumulates into dense cores instead of
    // pumping itself away. Ambient stir is held off until seeding finishes.
    queue.push({ x: 0.5, y: 0.5, dx: 0, dy: 0, amount: 0.7 });
    queue.push({ x: 0.44, y: 0.45, dx: 0, dy: 0, amount: 0.5 });
    queue.push({ x: 0.56, y: 0.55, dx: 0, dy: 0, amount: 0.5 });
  };
  // fired once seeding ends: a gentle updraft sets the dense bloom rising
  const kick = () => {
    queue.push({ x: 0.5, y: 0.42, dx: 5, dy: 70, amount: 0 });
    queue.push({ x: 0.46, y: 0.52, dx: 30, dy: 25, amount: 0 });
    queue.push({ x: 0.55, y: 0.5, dx: -25, dy: 20, amount: 0 });
  };

  let raf = 0;
  let last = performance.now();
  let warm = 0;
  let dissolved = false;
  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 60);
    last = now;
    const t = now / 1000;
    if (seedFrames > 0) {
      seed();
      seedFrames--;
      if (seedFrames === 0) kick(); // set the dense bloom moving
    } else {
      ambient(dt, t);
    }
    while (queue.length) applySplat(queue.shift()!);
    step(dt);
    render();

    warm += dt;
    if (!dissolved && warm > 0.7) {
      dissolved = true;
      poster.style.transition = "opacity 1000ms linear";
      poster.style.opacity = "0";
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  // Context loss (GPU reset, backgrounded mobile tab): stop the sim and bring
  // the still poster back — never a black square.
  let contextLost = false;
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    contextLost = true;
    cancelAnimationFrame(raf);
    poster.style.transition = "none";
    poster.style.opacity = "1";
    poster.style.zIndex = "3";
  });

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__spec = {
      contextLost: () => contextLost,
      frame,
      poke: (n = 20) => {
        for (let i = 0; i < n; i++) frame(performance.now() + i * 16.7);
      },
      state: () => ({ warm, dissolved, posterOpacity: poster.style.opacity, err: gl.getError() }),
    };
  }

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("resize", resize);
    const del = (d: DoubleFBO) => {
      gl.deleteTexture(d.read.tex); gl.deleteFramebuffer(d.read.fbo);
      gl.deleteTexture(d.write.tex); gl.deleteFramebuffer(d.write.fbo);
    };
    del(velocity); del(dye); del(pressure);
    gl.deleteTexture(divergence.tex); gl.deleteFramebuffer(divergence.fbo);
    gl.deleteTexture(curlFBO.tex); gl.deleteFramebuffer(curlFBO.fbo);
    canvas.remove();
    poster.remove();
  };
}
