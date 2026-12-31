import * as THREE from 'three';
import { damp } from './kit';
import { FILM, loadPicture, loadShapes } from './light';
import models from './models.json';
import { roomKind } from './roomKinds';
import type { SkyName } from './skies';

/**
 * One room with the front walls taken off, like a doll's house. Furniture, bedding and light were made beforehand in Blender
 * (scripts/3d/room.py): one picture has all the colours, one the daylight and one the light of the lamps in the evening.
 */

export interface RoomFacts {
  category: string;
  bedType: string;
  sizeSquareMeters: number;
}

export interface RoomScene {
  setSky(name: SkyName): void;
  dispose(): void;
}

const HEIGHT = 2.9;
const GROUND = { day: new THREE.Color('#e6ebe8'), night: new THREE.Color('#1d2333') };

export const createRoomScene = async (container: HTMLElement, room: RoomFacts, options: { sky: SkyName; still: boolean; onReady(): void }): Promise<RoomScene> => {
  const { still, onReady } = options;
  const { key, size } = roomKind(room);
  const facts = (models.rooms as Record<string, { width: number; depth: number; window: number[]; light: { day: number; night: number } }>)[key];
  const [shapes, ...pictures] = await Promise.all([
    loadShapes(`room-${key}`),
    ...[`room-${key}-color`, `room-${key}-day`, `room-${key}-night`, 'outside-day', 'outside-night'].map((name) => loadPicture(name))
  ]);
  const [color, day, night, outsideDay, outsideNight] = pictures;
  const { width: W, depth: D } = facts;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  color.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab;outline-offset:-3px';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `3D picture of a room of ${size} square metres with its furniture. Use the left and right arrow keys to turn it.`);
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const ground = new THREE.Color();
  scene.background = ground;
  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 200);

  // ---- The room --------------------------------------------------------------------------------
  /** 0 = by day, 1 = in the evening with the lamps on */
  const dark = { value: options.sky === 'night' || options.sky === 'evening' ? 1 : 0 };
  let wantedDark = dark.value;
  const shape = shapes.room;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(shape.position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(shape.light, 2));
  geometry.setAttribute('glow', new THREE.BufferAttribute(Float32Array.from(shape.material, (m) => (shape.materials[m].startsWith('shade') ? 1 : 0)), 1));
  geometry.setIndex(new THREE.BufferAttribute(shape.index, 1));
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { color: { value: color }, day: { value: day }, night: { value: night }, dark, top: { value: new THREE.Vector2(facts.light.day * 1.4, facts.light.night * 1.5) } },
    vertexShader: 'attribute float glow; varying float vGlow; varying vec2 at; void main() { at = uv; vGlow = glow; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D color, day, night; uniform float dark; uniform vec2 top; varying float vGlow; varying vec2 at;
      ${FILM}
      void main() {
        vec3 light = mix(texture2D(day, at).rgb * top.x, texture2D(night, at).rgb * top.y, dark);
        gl_FragColor = vec4(film(texture2D(color, at).rgb * light + vec3(1.0, 0.62, 0.32) * vGlow * dark * 4.0), 1.0);
        #include <colorspace_fragment>
      }`
  });
  scene.add(new THREE.Mesh(geometry, material));

  // The view from the window. It moves a little against the frame when the room is turned.
  const [w0, w1] = facts.window;
  const lean = { value: 0 };
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(w1 - w0, HEIGHT - 0.3).rotateY(Math.PI / 2).translate(-W / 2 - 0.16, HEIGHT / 2 - 0.1, (w0 + w1) / 2),
    new THREE.ShaderMaterial({
      uniforms: { a: { value: outsideDay }, b: { value: outsideNight }, dark, lean, ratio: { value: ((w1 - w0) / (HEIGHT - 0.3)) * (21 / 46) } },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D a, b; uniform float dark, lean, ratio; varying vec2 at;
        void main() {
          vec2 q = vec2(0.5 + (at.x - 0.5) * min(ratio, 0.86) + lean * 0.07, at.y);
          gl_FragColor = vec4(mix(texture2D(a, q).rgb * 1.08, texture2D(b, q).rgb, dark), 1.0);
          #include <colorspace_fragment>
        }`
    })
  );
  scene.add(glass);

  // Its shadow on the ground
  const [sx, sz] = [W * 1.5, D * 1.6];
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2).translate(0.25, -0.31, 0.2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { dark, inner: { value: new THREE.Vector2((W + 0.1) / sx, (D + 0.1) / sz) } },
      vertexShader: 'varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform float dark; uniform vec2 inner; varying vec2 at; void main() { vec2 q = max(abs(at) - inner, 0.0) / (1.0 - inner); float d = clamp(1.0 - length(q), 0.0, 1.0); gl_FragColor = vec4(vec3(0.02, 0.05, 0.04), d * d * mix(0.42, 0.6, dark)); }'
    })
  );
  shadow.renderOrder = -1;
  scene.add(shadow);

  // ---- Camera: turns between the two open sides --------------------------------------------------
  let angle = still ? 0.62 : 1.15;
  let wantedAngle = 0.62;
  let width = 1;
  let height = 1;
  let frameId = 0;
  let last = 0;
  let gone = false;
  let drag: { x: number; from: number } | null = null;
  const placeCamera = () => {
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const across = (W + D) * 0.78 + 0.6;
    const distance = Math.max(across / (2 * half * (width / height)), ((W + D) * 0.4 + HEIGHT * 1.05) / (2 * half)) * 1.05;
    const lift = 0.62;
    camera.position.set(Math.sin(angle) * Math.cos(lift) * distance, Math.sin(lift) * distance + 0.7, Math.cos(angle) * Math.cos(lift) * distance);
    camera.lookAt(0, 0.7, 0);
    lean.value = angle - 0.62;
  };
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frameId = 0;
    let moving = false;
    const go = (value: number, goal: number, speed: number) => {
      if (still || Math.abs(value - goal) < 0.001) return goal;
      moving = true;
      return damp(value, goal, speed, dt);
    };
    angle = go(angle, wantedAngle, drag ? 12 : 3.2);
    dark.value = go(dark.value, wantedDark, 5);
    ground.copy(GROUND.day).lerp(GROUND.night, dark.value);
    placeCamera();
    renderer.render(scene, camera);
    if (moving) frameId = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (!frameId && !gone) {
      last = performance.now();
      frameId = requestAnimationFrame(tick);
    }
  };
  const turnTo = (value: number) => {
    wantedAngle = THREE.MathUtils.clamp(value, 0.08, 1.45);
    wake();
  };
  const resize = () => {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    wake();
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(container);

  const down = (event: PointerEvent) => {
    drag = { x: event.clientX, from: wantedAngle };
    canvas.style.cursor = 'grabbing';
  };
  const move = (event: PointerEvent) => drag && turnTo(drag.from - ((event.clientX - drag.x) / width) * 2.2);
  const up = () => {
    drag = null;
    canvas.style.cursor = 'grab';
  };
  canvas.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  canvas.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    turnTo(wantedAngle + (event.key === 'ArrowLeft' ? 0.2 : -0.2));
  });

  resize();
  requestAnimationFrame(() => !gone && onReady());

  return {
    setSky(name) {
      wantedDark = name === 'night' || name === 'evening' ? 1 : 0;
      wake();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(frameId);
      watcher.disconnect();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      for (const mesh of scene.children as THREE.Mesh[]) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      pictures.forEach((picture) => picture.dispose());
      renderer.dispose();
      canvas.remove();
    }
  };
};
