/* Shifa Twin in 3D (Future page): a glass body with glowing vessels and organs, turned gently from
   side to side; drag to spin it. The body mesh is js/twin-body.js (built from a smooth blend of
   simple shapes). The organ behind the card main.js highlights (.hot.on) glows: the heart for blood
   pressure, the pancreas for HbA1c, the teeth for dental recall. If WebGL is not available, the flat
   illustration stays. */
import * as THREE from './vendor/three.module.min.js';

const fig = document.querySelector('#twin .twin-fig');
if (fig) start(fig).catch(() => fig.classList.remove('is-3d'));

async function start(fig) {
  const img = fig.querySelector('img');
  const hots = [...document.querySelectorAll('#twin .hot')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = document.createElement('canvas');
  canvas.className = 'twin-gl';
  canvas.setAttribute('aria-hidden', 'true');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch (e) { return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);

  const { default: b64 } = await import('./twin-body.js');
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const body = decode(bytes.buffer);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(23, 538 / 720, 0.1, 20);
  camera.position.set(0, 0.95, 4.7);
  camera.lookAt(0, 0.89, 0);
  const rig = new THREE.Group();
  scene.add(rig);

  const U = {
    uTime: { value: 0 },
    uRim: { value: new THREE.Color() },
    uFill: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uAlpha: { value: 1 },
  };

  // 1. glowing insides, drawn first so the glass skin lies over them
  const inner = new THREE.Group();
  rig.add(inner);
  addVessels(inner, U);
  const organsTick = addOrgans(inner, U);
  addSparks(inner, U);
  addSpine(inner, U);

  // 2. the skin: a depth-only pass, then one translucent layer on the nearest surface only
  // transparent too, so it is sorted with (and after) the glowing insides
  const pre = new THREE.Mesh(body, new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }));
  pre.renderOrder = 10;
  const skin = new THREE.Mesh(body, new THREE.ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        vY = position.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform vec3 uRim; uniform vec3 uFill; uniform float uAlpha; uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        vec3 n = normalize(vN);
        float f = 1.0 - clamp(dot(n, vV), 0.0, 1.0);
        float rim = pow(f, 2.2);
        float key = clamp(dot(n, normalize(vec3(-0.5, 0.8, 0.6))), 0.0, 1.0);
        vec3 c = mix(uFill, uRim, rim) + key * 0.06;
        float scan = smoothstep(0.035, 0.0, abs(vY - mod(uTime * 0.16, 2.3) + 0.25));
        c += uRim * scan * 0.35;
        float a = (0.16 + 0.62 * rim + key * 0.06 + scan * 0.12) * uAlpha;
        gl_FragColor = vec4(c, a);
      }`,
  }));
  skin.renderOrder = 11;
  rig.add(pre, skin);

  // 3. soft shadow under the feet
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34), new THREE.MeshBasicMaterial({
    map: radialTexture(), transparent: true, depthWrite: false, opacity: 0.5,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  shadow.renderOrder = -1;
  scene.add(shadow);

  // theme: light glass on a light page, teal glass on a dark one
  const setTheme = () => {
    const dark = isDark(fig);
    U.uRim.value.set(dark ? '#62d9d1' : '#6fb4c8');
    U.uFill.value.set(dark ? '#0d2a2a' : '#e4f1f5');
    U.uGlow.value.set(dark ? '#2fd3c6' : '#16a89c');
    U.uAlpha.value = dark ? 0.9 : 1;
    shadow.material.color.set(dark ? '#000000' : '#5b7f86');
    shadow.material.opacity = dark ? 0.55 : 0.28;
    inner.traverse(o => { if (o.material && o.material.userData.additive !== undefined) setBlend(o.material, dark); });
  };
  setTheme();
  new MutationObserver(setTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', setTheme);

  // size: the canvas covers the illustration's box, which keeps its place in the layout
  const resize = () => {
    const w = fig.clientWidth, h = fig.clientHeight || w * 720 / 538;
    if (!w) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  };
  new ResizeObserver(resize).observe(fig);

  // turning: with a mouse it turns to follow the pointer across the page (left of the figure turns it
  // one way, right the other); on touch screens it sways slowly and can be dragged round, easing
  // back into the sway after letting go
  let angle = 0, vel = 0, drag = null, lastInput = -1e9, t0 = performance.now(), lastNow = t0;
  let follow = null;
  const sway = t => Math.sin(t * 0.00035) * 0.62;
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || drag) return;
    const r = fig.getBoundingClientRect();
    const x = (e.clientX - (r.left + r.width / 2)) / (innerWidth * 0.5);
    follow = Math.max(-1, Math.min(1, x)) * 1.15;
    wake();
  }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => { follow = null; lastInput = performance.now() - 1600; });
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    drag = { x: e.clientX, a: angle };
    canvas.setPointerCapture(e.pointerId);
    fig.classList.add('grab');
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const next = drag.a + (e.clientX - drag.x) * 0.011;
    vel = next - angle;
    angle = next;
    lastInput = performance.now();
    wake();
  });
  const release = () => { drag = null; fig.classList.remove('grab'); lastInput = performance.now(); };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  function draw() {
    rig.rotation.y = angle;
    rig.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  let running = false, visible = false, raf = 0;
  function frame(now) {
    raf = 0;
    if (!running) return;
    const t = now - t0;
    U.uTime.value = reduce ? 4 : t / 1000;
    organsTick(hots.findIndex(h => h.classList.contains('on')));
    const dt = Math.min(0.1, (now - lastNow) / 1000);
    lastNow = now;
    if (!drag) {
      if (Math.abs(vel) > 0.0004) { angle += vel; vel *= 0.94; }
      else if (follow !== null) {
        const goal = follow + Math.round((angle - follow) / (Math.PI * 2)) * Math.PI * 2;
        angle += (goal - angle) * (1 - Math.exp(-dt * 4));
      } else if (!reduce) {
        // after a spin, come back to the nearest turn of the sway
        const target = sway(t);
        const idle = now - lastInput;
        const k = idle > 1600 ? 0.035 : 0;
        const turns = Math.round((angle - target) / (Math.PI * 2)) * Math.PI * 2;
        angle += (target + turns - angle) * k;
        if (Math.abs(target + turns - angle) < 0.002 && idle > 1600) angle = target + turns;
      }
    }
    draw();
    const chasing = follow !== null && Math.abs(((angle - follow) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI) > 0.002;
    if (!reduce || drag || chasing || Math.abs(vel) > 0.0004) raf = requestAnimationFrame(frame);
    else running = false;
  }
  function wake() {
    running = visible && !document.hidden;
    if (running && !raf) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(entries => {
    visible = entries.some(en => en.isIntersecting);
    wake();
  }).observe(fig);
  document.addEventListener('visibilitychange', wake);

  fig.appendChild(canvas);
  fig.classList.add('is-3d');
  if (img) img.style.visibility = 'hidden';
  resize();
  U.uTime.value = 4;
  draw();
}

/* ---------- pieces ---------- */

function decode(buf) {
  const dv = new DataView(buf);
  const nv = dv.getUint32(4, true), nf = dv.getUint32(8, true);
  let o = 12;
  const S = 1.9 / 32767;
  const qp = new Int16Array(buf, o, nv * 3); o += nv * 6;
  const qn = new Int16Array(buf, o, nv * 3); o += nv * 6;
  const idx = new Uint16Array(buf, o, nf * 3);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) { pos[i] = qp[i] * S; nor[i] = qn[i] / 32767; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

function isDark(el) {
  const c = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g);
  if (!c) return false;
  const [r, g, b] = c.map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
}

// on a light page additive light vanishes into the white, so the insides are drawn normally there
function setBlend(m, dark) {
  m.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
  m.needsUpdate = true;
}

function glowMaterial(U, { strength = 1, pulse = 0, edge = 0 } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...U, uStrength: { value: strength }, uPulse: { value: pulse }, uEdge: { value: edge }, uFocus: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform vec3 uGlow; uniform float uTime; uniform float uStrength; uniform float uPulse; uniform float uEdge; uniform float uFocus;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = 1.0 - abs(dot(normalize(vN), vV));
        // organs (uEdge 1) read by their outline, vessels by their whole width
        float body = mix(0.45 + 0.55 * edge, 0.12 + 1.1 * pow(edge, 1.6), uEdge);
        float p = uPulse > 0.0 ? smoothstep(0.9, 1.0, fract(vUv.x * uPulse - uTime * 0.35)) : 0.0;
        // the organ behind the highlighted card (uFocus 1) glows and pulses
        float g = uFocus * (0.6 + 0.4 * sin(uTime * 4.0));
        gl_FragColor = vec4(uGlow * (1.0 + p * 1.6 + g * 1.2), (body * 0.8 + p) * uStrength * (1.0 + g * 3.0) + g * 0.25);
      }`,
  });
  m.userData.additive = true;
  return m;
}

function mirror(pts) { return pts.map(([x, y, z]) => [-x, y, z]); }

function tube(points, radius, U, opts) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, Math.max(16, points.length * 10), radius, 6, false);
  return new THREE.Mesh(g, glowMaterial(U, opts));
}

function addVessels(group, U) {
  const main = [
    [[0, 1.44, 0.012], [0.008, 1.36, 0.03], [0.022, 1.27, 0.04], [0.004, 1.12, 0.02], [0, 0.96, 0.012]],
  ];
  const sides = [
    [[0.01, 1.4, 0.01], [0.1, 1.405, 0.0], [0.19, 1.375, -0.012], [0.222, 1.25, -0.018], [0.245, 1.12, -0.022], [0.268, 1.0, -0.01], [0.288, 0.88, 0.004], [0.3, 0.8, 0.012]],
    [[0, 0.96, 0.012], [0.06, 0.9, 0.018], [0.085, 0.72, 0.024], [0.094, 0.5, 0.012], [0.098, 0.3, -0.004], [0.1, 0.12, -0.012], [0.108, 0.035, 0.03]],
    [[0.016, 1.43, 0.012], [0.022, 1.52, 0.02], [0.03, 1.6, 0.03], [0.04, 1.67, 0.02]],
    [[0.03, 1.5, -0.03], [0.0, 1.32, -0.045], [0.0, 1.0, -0.04]],
  ];
  main.forEach(p => group.add(tube(p, 0.0045, U, { strength: 1, pulse: 3 })));
  sides.forEach((p, i) => {
    if (i === 3) { group.add(tube(p, 0.003, U, { strength: 0.5 })); return; }
    group.add(tube(p, 0.0036, U, { strength: 0.95, pulse: 2 }));
    group.add(tube(mirror(p), 0.0036, U, { strength: 0.95, pulse: 2 }));
  });
  // fine branches that wander off the main lines, the same on both sides
  const rnd = seeded(7);
  const trunks = [sides[0], sides[1], main[0]];
  for (let k = 0; k < 34; k++) {
    const trunk = trunks[k % 3];
    const curve = new THREE.CatmullRomCurve3(trunk.map(p => new THREE.Vector3(...p)));
    const s = 0.15 + rnd() * 0.75;
    const a = curve.getPoint(s), tan = curve.getTangent(s);
    const out = new THREE.Vector3(-tan.y, tan.x, 0).normalize().multiplyScalar(rnd() < 0.5 ? 1 : -1);
    const pts = [[a.x, a.y, a.z]];
    const p = a.clone();
    // limbs are thin, so branches there run mostly along the limb and stay inside it
    const limb = trunk !== main[0];
    const len = 0.04 + rnd() * 0.06, spread = limb ? 0.006 : 0.02;
    for (let j = 1; j <= 3; j++) {
      p.addScaledVector(tan, (rnd() - 0.3) * len * 0.9).addScaledVector(out, spread);
      p.z += (rnd() - 0.5) * 0.008;
      pts.push([p.x, p.y, p.z]);
    }
    group.add(tube(pts, 0.0019, U, { strength: 0.55 }));
    if (trunk !== main[0]) group.add(tube(mirror(pts), 0.0019, U, { strength: 0.55 }));
  }
}

/* Organs, placed and sized as in an adult of about 1.75 m. The body faces +z, so its left side is +x:
   heart, stomach and spleen sit on +x, liver and gallbladder on -x. Shapes are bent spheres and
   tubes of varying width; the heart beats and the lungs breathe through the returned tick. */
function addOrgans(group, U) {
  const shaped = (fn, segs = 32) => {
    const g = new THREE.SphereGeometry(1, segs, Math.round(segs * 0.7));
    const pos = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); fn(v); pos.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals();
    return g;
  };
  const place = (geo, c, r, s, rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, glowMaterial(U, { strength: s, edge: 1 }));
    m.position.set(...c); m.scale.set(...r); m.rotation.set(...rot);
    group.add(m);
    return m;
  };
  // a tube whose width follows w(u), u running 0..1 along it
  const vessel = (pts, w, s, pulse = 0) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
    const n = Math.max(40, pts.length * 14);
    const g = new THREE.TubeGeometry(curve, n, 1, 10, false);
    const pos = g.attributes.position, uv = g.attributes.uv, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i), c = curve.getPointAt(Math.min(u, 1));
      v.fromBufferAttribute(pos, i).sub(c).multiplyScalar(typeof w === 'function' ? w(u) : w).add(c);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, glowMaterial(U, { strength: s, pulse, edge: pulse ? 0 : 0.7 }));
    group.add(m);
    return m;
  };
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lungShape = side => shaped(v => {
    v.x *= 0.55 + 0.45 * sm(1, -0.2, v.y); v.z *= 0.6 + 0.4 * sm(1, -0.2, v.y); // narrow apex
    if (v.x * side < -0.25) v.x = side * (-0.25 + (v.x * side + 0.25) * 0.35); // flat inner face
    if (v.y < 0) v.y += 0.45 * Math.max(0, 1 - v.x * v.x - v.z * v.z) * -v.y; // domed base on the diaphragm
  });

  // head and neck
  const brain = place(shaped(v => { v.multiplyScalar(1 - 0.09 * Math.exp(-v.x * v.x * 60) * Math.max(0, v.y)); }), [0, 1.66, -0.006], [0.061, 0.05, 0.073], 0.26);
  place(shaped(v => { v.y *= 0.8; }), [0, 1.613, -0.05], [0.036, 0.022, 0.026], 0.3);
  vessel([[0, 1.62, -0.03], [0, 1.58, -0.025], [0, 1.53, -0.02]], 0.009, 0.3);
  // teeth: upper and lower arches inside the mouth
  const teeth = [1.592, 1.578].map(y => vessel(Array.from({ length: 9 }, (_, i) => {
    const a = (i / 8 - 0.5) * Math.PI * 0.95;
    return [Math.sin(a) * 0.026, y, 0.03 + Math.cos(a) * 0.036];
  }), 0.0045, 0.4));
  for (const s of [1, -1]) place(shaped(v => {}), [s * 0.013, 1.468, 0.03], [0.008, 0.015, 0.008], 0.45);
  vessel([[0, 1.57, 0.026], [0, 1.47, 0.02], [0, 1.39, 0.012]], 0.0075, 0.4);
  for (const s of [1, -1]) vessel([[0, 1.39, 0.012], [s * 0.022, 1.365, 0.006], [s * 0.045, 1.33, 0.0]], u => 0.0062 - u * 0.002, 0.4);
  vessel([[0, 1.56, 0.0], [0.002, 1.42, -0.01], [0.006, 1.3, -0.022], [0.022, 1.2, -0.004], [0.04, 1.165, 0.012]], 0.0055, 0.3);

  // chest
  const lungs = [
    place(lungShape(-1), [-0.072, 1.29, -0.004], [0.06, 0.105, 0.058], 0.2),
    place(lungShape(1), [0.074, 1.282, -0.008], [0.054, 0.098, 0.055], 0.2),
  ];
  const heart = place(shaped(v => {
    const k = 0.62 + 0.38 * sm(-1, 0.6, v.y);
    v.x *= k; v.z *= k; if (v.y < 0) v.y *= 1.25;
  }), [0.02, 1.255, 0.032], [0.034, 0.042, 0.03], 0.65, [0.15, 0, 0.55]);
  const arch = vessel([[0.012, 1.285, 0.035], [0.006, 1.33, 0.028], [-0.004, 1.35, 0.008], [0.004, 1.335, -0.02], [0.012, 1.3, -0.03], [0.01, 1.2, -0.03]], 0.0075, 0.5, 2);

  // upper abdomen
  place(shaped(v => {
    const u = (v.x + 1) / 2;               // 0 at the body's right, 1 towards its left
    v.y *= 1.15 - 0.85 * u;                // thick right lobe thinning to the left
    if (v.y > 0) v.y *= 0.8;
  }), [-0.03, 1.165, 0.012], [0.1, 0.05, 0.065], 0.24, [0, 0, -0.12]);
  place(shaped(v => { v.y *= 1.1; }), [-0.052, 1.128, 0.05], [0.011, 0.019, 0.01], 0.4, [0, 0, 0.4]);
  vessel([[0.04, 1.168, 0.014], [0.072, 1.165, 0.02], [0.082, 1.135, 0.03], [0.066, 1.1, 0.04], [0.035, 1.095, 0.042], [0.012, 1.11, 0.035]],
    u => 0.017 + 0.022 * Math.sin(Math.PI * Math.min(1, u * 1.2)) - 0.01 * u, 0.24);
  place(shaped(v => { if (v.x < 0) v.x *= 0.7; }), [0.1, 1.15, -0.032], [0.02, 0.038, 0.017], 0.32, [0, 0, 0.35]);
  const pancreas = vessel([[-0.03, 1.095, 0.012], [0.0, 1.105, -0.002], [0.04, 1.115, -0.012], [0.075, 1.13, -0.022]], u => 0.012 - u * 0.006, 0.32);
  for (const s of [1, -1]) {
    const y = s > 0 ? 1.09 : 1.075;
    place(shaped(v => { if (v.x * -s > 0) v.x -= -s * 0.35 * Math.exp(-v.y * v.y * 6) * v.x * -s; }), [s * 0.056, y, -0.046], [0.02, 0.036, 0.016], 0.38, [0, 0, -s * 0.2]);
    vessel([[s * 0.048, y - 0.01, -0.04], [s * 0.05, 1.0, -0.035], [s * 0.042, 0.93, -0.01], [s * 0.016, 0.9, 0.03]], 0.0022, 0.45);
  }

  // lower abdomen: the colon frames the coiled small intestine
  vessel([[-0.068, 0.975, 0.034], [-0.076, 1.03, 0.03], [-0.072, 1.08, 0.036], [-0.04, 1.075, 0.052], [0.0, 1.068, 0.056], [0.045, 1.078, 0.05], [0.078, 1.095, 0.032],
    [0.084, 1.04, 0.026], [0.08, 0.97, 0.03], [0.05, 0.925, 0.045], [0.018, 0.925, 0.03], [0.0, 0.9, -0.02], [0.0, 0.86, -0.02]],
    u => 0.014 - 0.004 * u, 0.24);
  const coil = [];
  for (let i = 0; i <= 140; i++) {
    const t = i / 140, a = t * Math.PI * 9;
    const r = 0.042 * (0.35 + 0.65 * Math.abs(Math.sin(t * Math.PI * 3.3)));
    coil.push([Math.cos(a) * r * 1.15, 1.0 + Math.sin(a) * r * 0.75 + (0.5 - t) * 0.03, 0.038 + Math.sin(a * 0.5) * 0.01]);
  }
  vessel(coil, 0.0068, 0.2);
  place(shaped(v => { if (v.y > 0) v.y *= 0.8; }), [0, 0.895, 0.04], [0.03, 0.025, 0.026], 0.34);

  // in card order: blood pressure, HbA1c, dental recall
  const focus = [[heart, arch], [pancreas], teeth];
  const levels = [0, 0, 0];
  let last = 0;
  return active => {
    const t = U.uTime.value;
    // eased by time, not frames, so slow devices fade at the same pace
    const k = 1 - Math.exp(-Math.max(0, Math.min(0.25, t - last)) * 5);
    last = t;
    focus.forEach((parts, i) => {
      levels[i] += ((i === active ? 1 : 0) - levels[i]) * k;
      parts.forEach(m => { m.material.uniforms.uFocus.value = levels[i]; });
    });
    const beat = Math.pow(Math.max(0, Math.sin(t * 7.2)), 6) * 0.07;
    heart.scale.set(0.034 * (1 + beat), 0.042 * (1 + beat * 0.8), 0.03 * (1 + beat));
    heart.material.uniforms.uStrength.value = 0.65 * (1 + beat * 9);
    const breath = Math.sin(t * 1.25) * 0.035;
    lungs.forEach((l, i) => { const b = i ? [0.054, 0.098, 0.055] : [0.06, 0.105, 0.058]; l.scale.set(b[0] * (1 + breath), b[1] * (1 + breath * 0.6), b[2] * (1 + breath)); });
  };
}

function addSpine(group, U) {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const mat = glowMaterial(U, { strength: 0.3, edge: 0.6 });
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const y = 1.53 - t * 0.6;
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, y, -0.058 + Math.sin(t * Math.PI) * 0.01);
    const w = 0.011 + t * 0.006;
    m.scale.set(w * 1.5, 0.0085, w);
    group.add(m);
  }
}

function addSparks(group, U) {
  const rnd = seeded(3), n = 90, pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y = 0.15 + rnd() * 1.45;
    const wide = y > 1.15 && y < 1.45 ? 0.12 : y > 0.9 ? 0.09 : 0.11;
    const x = y < 0.92 ? (rnd() < 0.5 ? -1 : 1) * (0.06 + rnd() * 0.05) : (rnd() - 0.5) * 2 * wide;
    pos.set([x, y, (rnd() - 0.4) * 0.07], i * 3);
    seed[i] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aSeed; uniform float uTime; varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vA = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(uTime * (0.8 + aSeed) + aSeed * 40.0), 3.0);
        gl_PointSize = (2.0 + 3.0 * aSeed) * (3.0 / -mv.z) * 1.6;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uGlow; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(uGlow, smoothstep(0.5, 0.0, d) * vA * 0.9);
      }`,
  });
  m.userData.additive = true;
  group.add(new THREE.Points(g, m));
}

function radialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function seeded(s) {
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}
