import * as THREE from 'three';
import { damp, seeded } from './kit';
import { FILM, loadPicture, loadShapes, small, type Shape } from './light';
import models from './models.json';
import type { SkyName } from './skies';

/**
 * The hotel in its street, as real as a photograph. Light, shadows and the city around it were calculated beforehand in
 * Blender for four times of day (scripts/3d/hotel.py); here they are only put together, so it stays fast on a phone.
 * Each window is one real room: the rooms of the chosen type open their curtains and put their lamps on.
 * Nothing is drawn while nothing moves.
 */

export interface Place {
  floor: number;
  spot: number;
}

export interface HotelScene {
  setSky(name: SkyName): void;
  /** 0 = whole hotel behind the headline, 1 = close to the windows beside the room list */
  setProgress(progress: number): void;
  setChosen(places: Place[]): void;
  dispose(): void;
}

interface Options {
  sky: SkyName;
  /** Skip every movement for people who asked their device for less motion */
  still: boolean;
  onReady(): void;
  onPick(place: Place): void;
}

const FLOORS = 4;
const BAYS = 8;
const ROOMS = FLOORS * BAYS;
const BAY = 3.7;
const STOREY = 3.3;
const BASE = 5.2; // top of the lobby
const FACE = 6.55; // front of the balconies
const WIDTH = BAYS * BAY;
const ROOF = BASE + FLOORS * STOREY;
const INSIDE = BAY / 2 - 0.15;

const { eye, view, trees, card, park, exposure, light } = models.hotel;

/** Colour of a material, how much it mirrors, its picture (1 teak, 2 oak) and whether it glows (1 always, 2 with the lamps of its room, 3 headlights) */
const MATERIALS: Record<string, { color: [number, number, number]; shine?: number; wood?: number; glow?: number }> = {
  plaster: { color: [0.78, 0.755, 0.7] },
  stone: { color: [0.2, 0.205, 0.2], shine: 0.5 },
  teak: { color: [1, 1, 1], shine: 0.12, wood: 1 },
  floor: { color: [1, 1, 1], shine: 0.35, wood: 2 },
  deck: { color: [0.46, 0.45, 0.43] },
  bronze: { color: [0.055, 0.048, 0.042], shine: 0.3 },
  screen: { color: [0.05, 0.075, 0.065], shine: 0.4 },
  white: { color: [0.82, 0.81, 0.79] },
  linen: { color: [0.8, 0.77, 0.71] },
  curtain: { color: [0.62, 0.55, 0.45] },
  green: { color: [0.07, 0.16, 0.13] },
  lamp: { color: [0.8, 0.7, 0.55], glow: 2 },
  glow: { color: [0.8, 0.7, 0.55], glow: 1 },
  brass: { color: [0.62, 0.43, 0.18], shine: 0.8 },
  sign: { color: [0.75, 0.55, 0.28], shine: 0.7, glow: 1 },
  paint: { color: [0.8, 0.81, 0.8], shine: 0.7 },
  window: { color: [0.012, 0.015, 0.016], shine: 1 },
  rubber: { color: [0.018, 0.018, 0.019] },
  steel: { color: [0.45, 0.46, 0.47], shine: 0.7 },
  beam: { color: [0.9, 0.9, 0.86], shine: 0.7, glow: 3 },
  red: { color: [0.35, 0.02, 0.015], shine: 0.5 }
};

/** How strong the lamps are at each time of day, and the share of rooms with a light on */
const HOURS: Record<SkyName, { glow: number; lamps: number; awake: number; beam: number }> = {
  morning: { glow: 1.6, lamps: 0.32, awake: 0.22, beam: 0.4 },
  midday: { glow: 0.7, lamps: 0.42, awake: 0, beam: 0 },
  evening: { glow: 2.4, lamps: 0.26, awake: 0.72, beam: 3 },
  night: { glow: 2.4, lamps: 0.34, awake: 0.45, beam: 2.5 }
};

/** Where the camera stands, and which part of the screen the hotel has to fit in. */
interface Shot {
  fov: number;
  turn: number;
  lift: number;
  look: [number, number, number];
  width: number;
  height: number;
  /** Middle of the free area, from -1 to 1, and its size as a share of the screen */
  x: number;
  y: number;
  w: number;
  h: number;
}

const shots = (portrait: boolean, wide: boolean): [Shot, Shot] =>
  portrait
    ? [
        { fov: 38, turn: -0.5, lift: 0.12, look: [0, 9.5, 0], width: 35, height: 26, x: 0.05, y: -0.14, w: 1.02, h: 0.42 },
        { fov: 38, turn: -0.3, lift: 0.1, look: [0, 11.6, 0], width: 33, height: 19, x: 0, y: 0.47, w: 0.98, h: 0.42 }
      ]
    : [
        { fov: 26, turn: -0.56, lift: 0.085, look: [0, 9.5, 0], width: 38, height: 24, x: wide ? 0.36 : 0.3, y: -0.2, w: 0.58, h: 0.66 },
        { fov: 26, turn: -0.34, lift: 0.07, look: [0, 11.4, 0], width: 34, height: 21, x: 0.36, y: -0.03, w: 0.6, h: 0.8 }
      ];

const KINDS = ['view', 'body', 'outer', 'inner', 'van', 'trees', 'mirror'] as const;
type SkyPictures = Record<(typeof KINDS)[number], THREE.Texture>;

export const createHotelScene = async (container: HTMLElement, { sky, still, onReady, onPick }: Options): Promise<HotelScene> => {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small() ? 1.75 : 2));
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y';
  canvas.setAttribute('aria-hidden', 'true');

  // ---- Files: the time of day on screen first, another one when it is asked for ----------------
  const pictures = new Map<SkyName, Promise<SkyPictures>>();
  const fetchSky = (name: SkyName) => {
    let found = pictures.get(name);
    if (!found) {
      found = Promise.all(KINDS.map((kind) => loadPicture(`${kind}-${name}`))).then((all) => Object.fromEntries(KINDS.map((kind, i) => [kind, all[i]])) as SkyPictures);
      pictures.set(name, found);
      found.catch(() => pictures.delete(name));
    }
    return found;
  };
  let shapes: Record<string, Shape>;
  let first: SkyPictures;
  let others: THREE.Texture[];
  try {
    [shapes, first, others] = await Promise.all([
      loadShapes('hotel'),
      fetchSky(sky),
      Promise.all([loadPicture('lamps-inner'), loadPicture('lamps-outer'), loadPicture('tilet', { color: false }), loadPicture('teak', { repeat: true }), loadPicture('oak', { repeat: true })])
    ]);
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  const [lampsInner, lampsOuter, tilet, teak, oak] = others;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 1, 1400);
  const random = seeded(32);

  // ---- Light: a mix of two times of day ----------------------------------------------------------
  const strength = (kind: string, name: SkyName) => (light as Record<string, { top: number }>)[`${kind}-${name}`].top * exposure[name];
  const average = (name: SkyName) => new THREE.Color(...(light as Record<string, { mean: number[] }>)[`outer-${name}`].mean as [number, number, number]).multiplyScalar(exposure[name]);
  let from = { name: sky, pictures: first };
  let to = from;
  let fade = 1;

  const pair = () => ({ a: { value: null as THREE.Texture | null }, b: { value: null as THREE.Texture | null } });
  const now = {
    view: pair(), body: pair(), outer: pair(), inner: pair(), van: pair(), trees: pair(), mirror: pair(),
    fade: { value: 1 },
    curtain: { value: new THREE.Color() },
    glow: { value: 0 },
    lamps: { value: 0 },
    beam: { value: 0 },
    wind: { value: 0 }
  };
  const tops = Object.fromEntries((['body', 'outer', 'inner', 'van', 'mirror'] as const).map((kind) => [kind, { value: new THREE.Vector2() }])) as Record<'body' | 'outer' | 'inner' | 'van' | 'mirror', { value: THREE.Vector2 }>;

  const useSkies = () => {
    for (const kind of KINDS) {
      now[kind].a.value = from.pictures[kind];
      now[kind].b.value = to.pictures[kind];
    }
    for (const kind of Object.keys(tops) as (keyof typeof tops)[]) tops[kind].value.set(strength(kind, from.name), strength(kind, to.name));
  };
  const mixLight = () => {
    now.fade.value = fade;
    now.curtain.value.copy(average(from.name)).lerp(average(to.name), fade);
    for (const key of ['glow', 'lamps', 'beam'] as const) now[key].value = HOURS[from.name][key] + (HOURS[to.name][key] - HOURS[from.name][key]) * fade;
  };

  // ---- One material for everything that is built ---------------------------------------------------
  const material = (kind: 'body' | 'outer' | 'inner' | 'van', options: { rooms?: boolean; tiles?: boolean; screen?: boolean; curtain?: boolean; behind?: boolean } = {}) =>
    new THREE.ShaderMaterial({
      side: options.screen || options.curtain ? THREE.DoubleSide : THREE.FrontSide,
      transparent: Boolean(options.screen),
      depthWrite: !options.screen,
      defines: Object.fromEntries(Object.entries(options).filter(([, on]) => on).map(([key]) => [key.toUpperCase(), ''])),
      uniforms: {
        dayA: now[kind].a, dayB: now[kind].b, top: tops[kind], mirrorA: now.mirror.a, mirrorB: now.mirror.b, mirrorTop: tops.mirror,
        fade: now.fade, glowing: now.glow, lamps: now.lamps, beam: now.beam, curtainLight: now.curtain,
        lampPicture: { value: kind === 'outer' ? lampsOuter : lampsInner }, tilet: { value: tilet }, teak: { value: teak }, oak: { value: oak },
        lampTop: { value: (light as Record<string, { top: number }>)[kind === 'outer' ? 'lamps-outer' : 'lamps-inner'].top }
      },
      vertexShader: /* glsl */ `
        attribute vec2 lightUv; attribute vec3 tint; attribute vec3 traits;
        varying vec2 vUv; varying vec2 vDay; varying vec2 vLamp; varying vec3 vTint; varying vec3 vTraits; varying vec3 vNormal; varying vec3 vSeen; varying float vLit; varying float vDeep; varying vec3 vRoom;
        #ifdef ROOMS
          attribute vec3 place; attribute vec2 tile; attribute vec2 life;
        #endif
        void main() {
          vUv = uv; vLamp = lightUv; vDay = lightUv; vTint = tint; vTraits = traits; vNormal = normal; vLit = 1.0;
          // Seen from the street, a room without a light is much darker than its balcony
          vDeep = 0.0; vRoom = vec3(0.0);
          vec3 p = position;
          #ifdef CURTAIN
            // Each half is pushed to its own side
            float side = p.x < 0.0 ? -1.0 : 1.0;
            float wide = mix(1.0, 0.17, life.y);
            p.x = side * (${INSIDE.toFixed(3)} - (${INSIDE.toFixed(3)} - abs(p.x)) * wide);
            p.z = -1.72 + (p.z + 1.72) * mix(1.0, 1.7, life.y);
            vNormal = normalize(vec3(normal.x / wide, normal.y, normal.z));
          #endif
          #ifdef ROOMS
            vDeep = position.z < -1.52 ? 1.0 : 0.0;
            vRoom = place;
            p += place;
            vLit = life.x;
          #endif
          #ifdef TILES
            vDay = (lightUv + tile) / vec2(${BAYS}.0, ${FLOORS}.0);
          #endif
          vec4 world = modelMatrix * vec4(p, 1.0);
          vSeen = world.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D dayA, dayB, mirrorA, mirrorB, lampPicture, tilet, teak, oak;
        uniform vec2 top, mirrorTop; uniform float fade, glowing, lamps, beam, lampTop; uniform vec3 curtainLight;
        varying vec2 vUv; varying vec2 vDay; varying vec2 vLamp; varying vec3 vTint; varying vec3 vTraits; varying vec3 vNormal; varying vec3 vSeen; varying float vLit; varying float vDeep; varying vec3 vRoom;
        ${FILM}
        void main() {
          vec3 color = vTint;
          if (vTraits.y > 1.5) color *= texture2D(oak, vUv / 2.2).rgb; else if (vTraits.y > 0.5) color *= texture2D(teak, vUv / 1.6).rgb;
          float solid = 1.0;
          #ifdef SCREEN
            solid = texture2D(tilet, vUv).r;
          #endif
          vec3 n = normalize(vNormal);
          #ifdef CURTAIN
            // Daylight from outside, and the lamps of the room shining through
            vec3 shade = curtainLight * (0.5 + 0.4 * abs(n.z)) + vec3(1.0, 0.56, 0.27) * vLit * lamps * (0.5 + 0.5 * abs(n.z)) * 0.9;
          #else
            vec3 shade = mix(texture2D(dayA, vDay).rgb * top.x, texture2D(dayB, vDay).rgb * top.y, fade);
            #ifdef ROOMS
              shade *= 1.0 - 0.6 * vDeep;
              shade += texture2D(lampPicture, vLamp).rgb * lampTop * vLit * lamps;
            #endif
          #endif
          vec3 seen = color * shade;
          if (vTraits.z > 2.5) seen += vec3(1.0, 0.93, 0.8) * beam;
          else if (vTraits.z > 1.5) seen += vec3(1.0, 0.62, 0.3) * 3.0 * vLit * lamps;
          else if (vTraits.z > 0.5) seen += vec3(1.0, 0.64, 0.34) * glowing * (vTraits.x > 0.1 ? 0.35 : 1.0);
          if (vTraits.x > 0.0) {
            vec3 v = normalize(vSeen);
            float edge = 0.05 + 0.95 * pow(1.0 - clamp(abs(dot(v, n)), 0.0, 1.0), 5.0);
            vec2 at = around(reflect(v, n));
            seen += mix(texture2D(mirrorA, at, 1.0).rgb * mirrorTop.x, texture2D(mirrorB, at, 1.0).rgb * mirrorTop.y, fade) * edge * vTraits.x;
          }
          #ifdef BEHIND
            // What the sliding door in front of this point mirrors. The two doors never stand quite in one plane.
            if (vDeep > 0.5) {
              vec3 v = normalize(vSeen);
              float x = cameraPosition.x + v.x * (vRoom.z - 1.49 - cameraPosition.z) / v.z - vRoom.x;
              float door = dot(vRoom.xy, vec2(12.9, 78.2)) + step(0.0, x) * 3.7;
              vec3 m = normalize(vec3(sin(door) * 0.016, sin(door * 1.7) * 0.012, 1.0));
              float edge = 0.08 + 0.92 * pow(1.0 - clamp(abs(dot(v, m)), 0.0, 1.0), 5.0);
              vec2 at = around(reflect(v, m));
              vec3 street = mix(texture2D(mirrorA, at).rgb * mirrorTop.x, texture2D(mirrorB, at).rgb * mirrorTop.y, fade);
              seen = seen * (0.9 - edge) + mix(vec3(dot(street, vec3(0.2126, 0.7152, 0.0722))), street, 0.7) * edge;
            }
          #endif
          gl_FragColor = vec4(film(seen), solid);
          #include <colorspace_fragment>
        }`
    });

  /** Only the faces of some materials */
  const geometry = (shape: Shape, use: (name: string) => boolean = () => true) => {
    const made = new THREE.BufferGeometry();
    const corners = shape.material.length;
    const tint = new Float32Array(corners * 3);
    const traits = new Float32Array(corners * 3);
    for (let i = 0; i < corners; i++) {
      const { color, shine = 0, wood = 0, glow = 0 } = MATERIALS[shape.materials[shape.material[i]]];
      tint.set(color, i * 3);
      traits.set([shine, wood, glow], i * 3);
    }
    made.setAttribute('position', new THREE.BufferAttribute(shape.position, 3));
    made.setAttribute('normal', new THREE.BufferAttribute(shape.normal, 3));
    made.setAttribute('uv', new THREE.BufferAttribute(shape.uv, 2));
    made.setAttribute('lightUv', new THREE.BufferAttribute(shape.light, 2));
    made.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    made.setAttribute('traits', new THREE.BufferAttribute(traits, 3));
    made.setIndex(new THREE.BufferAttribute(shape.index.filter((_, i) => use(shape.materials[shape.material[shape.index[i - (i % 3)]]])), 1));
    return made;
  };
  const add = (made: THREE.BufferGeometry, look: THREE.Material, order = 0) => {
    const mesh = new THREE.Mesh(made, look);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };

  // ---- Everything around the hotel: a wide picture, laid on the ground and on a far wall --------------
  const around = add(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)),
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { a: now.view.a, b: now.view.b, fade: now.fade, back: { value: new THREE.Matrix4() } },
      vertexShader: 'uniform mat4 back; varying vec4 far; void main() { far = back * vec4(position.xy, 1.0, 1.0); gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D a, b; uniform float fade; varying vec4 far;
        const vec3 EYE = vec3(${eye.map((v) => v.toFixed(2)).join()});
        const float FAR = 420.0;
        void main() {
          vec3 d = normalize(far.xyz / far.w - cameraPosition);
          vec3 o = cameraPosition - EYE;
          float h = dot(o, d);
          float t = -h + sqrt(max(h * h - dot(o, o) + FAR * FAR, 0.0));
          if (d.y < 0.0) t = min(t, -cameraPosition.y / d.y);
          // The first houses of the city stand upright too
          if (d.z < 0.0) t = min(t, (-88.0 - cameraPosition.z) / d.z);
          if (abs(d.x) > 0.001) t = min(t, (sign(d.x) * 105.0 - cameraPosition.x) / d.x);
          vec3 p = normalize(o + d * t);
          vec2 at = degrees(vec2(atan(p.x, -p.z), asin(p.y)));
          at = (at - vec2(${view[0].toFixed(1)}, ${view[2].toFixed(1)})) / vec2(${(view[1] - view[0]).toFixed(1)}, ${(view[3] - view[2]).toFixed(1)});
          gl_FragColor = mix(texture2D(a, at), texture2D(b, at), fade);
          #include <colorspace_fragment>
        }`
    }),
    -10
  );
  const aroundMaterial = around.material as THREE.ShaderMaterial;

  // ---- The building ------------------------------------------------------------------------------
  add(geometry(shapes.body), material('body'));
  const sign = geometry(shapes.sign);
  // The letters have no light of their own: they take that of the canopy below them
  sign.attributes.lightUv = new THREE.BufferAttribute(new Float32Array(shapes.sign.material.length * 2).fill(0.5), 2);
  add(sign, new THREE.ShaderMaterial({
    uniforms: { light: now.curtain, glowing: now.glow },
    vertexShader: 'varying vec3 n; void main() { n = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 light; uniform float glowing; varying vec3 n; ${FILM} void main() { gl_FragColor = vec4(film(vec3(0.75, 0.55, 0.28) * light * (0.6 + 0.9 * max(n.z, 0.0) + 0.5 * max(n.y, 0.0)) + vec3(1.0, 0.72, 0.42) * max(glowing - 1.0, 0.0) * 1.1 * max(n.z, 0.0)), 1.0);\n#include <colorspace_fragment>\n}`
  }));

  // 32 rooms share their shapes; each has its own daylight, lamps and curtains
  const place = new THREE.InstancedBufferAttribute(new Float32Array(ROOMS * 3), 3);
  const tile = new THREE.InstancedBufferAttribute(new Float32Array(ROOMS * 2), 2);
  const life = new THREE.InstancedBufferAttribute(new Float32Array(ROOMS * 2), 2);
  life.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < ROOMS; i++) {
    place.setXYZ(i, ((i % BAYS) - (BAYS - 1) / 2) * BAY, BASE + (Math.floor(i / BAYS) + 0.5) * STOREY, FACE);
    tile.setXY(i, i % BAYS, Math.floor(i / BAYS));
  }
  const rooms = (made: THREE.BufferGeometry) => {
    const all = new THREE.InstancedBufferGeometry();
    all.instanceCount = ROOMS;
    all.index = made.index;
    for (const [name, attribute] of Object.entries(made.attributes)) all.setAttribute(name, attribute);
    return all.setAttribute('place', place).setAttribute('tile', tile).setAttribute('life', life) as THREE.InstancedBufferGeometry;
  };
  add(rooms(geometry(shapes.outer)), material('outer', { rooms: true, tiles: true }));
  add(rooms(geometry(shapes.inner, (name) => name !== 'screen')), material('inner', { rooms: true, behind: true }));
  const curtains = geometry(shapes.curtains);
  // The two halves meet in the middle: there each strip must know to which side it goes
  const edges = curtains.attributes.position;
  const order = curtains.index!;
  for (let i = 0; i < order.count; i += 3) {
    const corners = [0, 1, 2].map((k) => order.getX(i + k));
    if (corners.some((c) => edges.getX(c) < -0.01)) for (const c of corners) edges.setX(c, Math.min(edges.getX(c), -1e-4));
  }
  add(rooms(curtains), material('inner', { rooms: true, curtain: true, behind: true }));

  // A metal strip closes the joint between the rooms and the end walls
  for (const s of [-1, 1]) {
    const strip = add(
      new THREE.PlaneGeometry(1, ROOF - BASE),
      new THREE.ShaderMaterial({
        uniforms: { light: now.curtain },
        vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 light; ${FILM} void main() { gl_FragColor = vec4(film(vec3(0.055, 0.048, 0.042) * light), 1.0);\n#include <colorspace_fragment>\n}`
      })
    );
    strip.position.set(s * (WIDTH / 2 + 0.5), (ROOF + BASE) / 2, FACE - 0.06);
  }

  // ---- Glass of the lobby and the roof: it mirrors the street and the sky. The rooms do this themselves. ----
  const panes: number[] = [];
  const faces: number[] = [];
  const pane = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, n: [number, number, number]) => {
    for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y0, z0], [x1, y1, z1], [x0, y1, z0]]) panes.push(x, y, z);
    for (let i = 0; i < 6; i++) faces.push(...n);
  };
  for (let i = 0; i < 16; i++) pane(-16.4 + i * 2.05, 0.1, 6.6, -14.35 + i * 2.05, BASE - 0.6, 6.6, [(random() - 0.5) * 0.02, 0, 1]);
  pane(-WIDTH / 2 - 0.8, ROOF + 0.72, 6.7, WIDTH / 2 + 0.8, ROOF + 1.7, 6.7, [0, 0, 1]);
  for (const s of [-1, 1]) pane((s * WIDTH) / 2 + s * 0.8, ROOF + 0.72, -6.3, (s * WIDTH) / 2 + s * 0.8, ROOF + 1.7, 6.7, [s, 0, 0]);
  add(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(panes, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(faces, 3)),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { a: now.mirror.a, b: now.mirror.b, top: tops.mirror, fade: now.fade },
      vertexShader: 'varying vec3 n; varying vec3 v; void main() { n = normal; v = position - cameraPosition; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D a, b; uniform vec2 top; uniform float fade; varying vec3 n; varying vec3 v; ${FILM}
        void main() {
          vec3 d = normalize(v); vec3 m = normalize(n);
          float edge = 0.09 + 0.91 * pow(1.0 - clamp(abs(dot(d, m)), 0.0, 1.0), 5.0);
          vec2 at = around(reflect(d, m));
          vec3 seen = mix(texture2D(a, at).rgb * top.x, texture2D(b, at).rgb * top.y, fade);
          seen = mix(vec3(dot(seen, vec3(0.2126, 0.7152, 0.0722))), seen, 0.55);
          gl_FragColor = vec4(film(seen * edge), edge + 0.05);
          #include <colorspace_fragment>
        }`
    }),
    2
  );
  add(rooms(geometry(shapes.inner, (name) => name === 'screen')), material('inner', { rooms: true, screen: true }), 3);

  // ---- The airport shuttle -------------------------------------------------------------------------
  const [parkX, parkZ] = park;
  const shuttle = new THREE.Group();
  const ground = (width: number, depth: number, x: number, look: string, additive = false) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(x, 0.05, 0),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: { beam: now.beam },
        vertexShader: 'varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float beam; varying vec2 at; void main() { ${look} }`
      })
    );
    mesh.renderOrder = 1;
    shuttle.add(mesh);
  };
  ground(6.4, 3, 0, 'vec2 q = max(abs(at) - vec2(0.62, 0.42), 0.0) / vec2(0.38, 0.58); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.62 * pow(max(1.0 - length(q), 0.0), 1.6));');
  ground(11, 5, -7.6, 'float far = 0.5 - at.x * 0.5; float side = at.y / (0.25 + far * 0.75); gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * beam * 0.1 * smoothstep(1.0, 0.0, abs(side)) * (1.0 - far) * smoothstep(0.0, 0.12, far), 1.0);', true);
  const van = new THREE.Mesh(geometry(shapes.van), material('van'));
  van.position.set(-parkX, 0, -parkZ); // its shape already stands where it parks
  shuttle.add(van);
  shuttle.traverse((part) => (part.frustumCulled = false));
  shuttle.position.set(still ? parkX : 120, 0, parkZ);
  scene.add(shuttle);

  // ---- Trees: pictures that turn towards the camera, with a little wind -------------------------------
  const treeShape = new THREE.PlaneGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
  const treeMaterial = (kind: number, phase: number) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { a: now.trees.a, b: now.trees.b, fade: now.fade, wind: now.wind, kind: { value: kind }, phase: { value: phase } },
      vertexShader: 'varying vec2 at; uniform float wind, phase; void main() { at = uv; vec3 p = position; p.x += sin(wind * 1.1 + phase) * 0.011 * uv.y * uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D a, b; uniform float fade, kind, wind, phase; varying vec2 at;
        void main() {
          vec2 q = at + vec2(sin(at.y * 21.0 + wind * 2.3 + phase), cos(at.x * 17.0 + wind * 1.9 + phase)) * 0.0022 * smoothstep(0.25, 0.6, at.y);
          q = vec2((clamp(q.x, 0.004, 0.996) + kind) / 4.0, q.y);
          vec4 seen = mix(texture2D(a, q), texture2D(b, q), fade);
          if (seen.a < 0.02) discard;
          gl_FragColor = seen;
          #include <colorspace_fragment>
        }`
    });
  const green = trees.map(([kind, x, z, height], i) => {
    const mesh = add(treeShape, treeMaterial(kind, i * 1.7), z > FACE + 2 ? 4 : 1);
    mesh.position.set(x, 0, z);
    mesh.scale.set((height * card[0]) / card[1], height, 1);
    return mesh;
  });

  // ---- State that glides towards its goal ------------------------------------------------------------
  const sleepiness = Array.from({ length: ROOMS }, () => random()); // which rooms go to bed late
  const drawn = Array.from({ length: ROOMS }, () => 0.3 + Math.sqrt(random()) * 0.65); // how far the curtains are open by day
  let wantedSky = sky;
  let chosen = new Set<number>();
  let hovered = -1;
  let progress = 0;
  let wantedProgress = 0;
  let yaw = 0;
  let wantedYaw = 0;
  let intro = still ? 1 : 0;
  let breeze = still ? 0 : 1;
  let calmAt = 0;
  let width = 1;
  let height = 1;

  const placeCamera = () => {
    const portrait = width / height < 0.8;
    const [start, end] = shots(portrait, width > 1300);
    const t = progress * progress * (3 - 2 * progress);
    const between = (a: number, b: number) => a + (b - a) * t;
    const half = Math.tan(THREE.MathUtils.degToRad(start.fov / 2));
    const reach = (shot: Shot) => Math.max(shot.width / (2 * half * (width / height) * shot.w), shot.height / (2 * half * shot.h));
    const ease = 1 - Math.pow(1 - intro, 3);
    const distance = between(reach(start), reach(end)) * (1.12 - 0.12 * ease);
    const turn = between(start.turn, end.turn) + yaw - (1 - ease) * 0.12;
    const lift = between(start.lift, end.lift);
    const look = new THREE.Vector3(...start.look).lerp(new THREE.Vector3(...end.look), t);
    camera.fov = start.fov;
    camera.position.set(look.x + Math.sin(turn) * Math.cos(lift) * distance, look.y + Math.sin(lift) * distance, look.z + Math.cos(turn) * Math.cos(lift) * distance);
    camera.lookAt(look);
    camera.setViewOffset(width, height, (-between(start.x, end.x) * width) / 2, (between(start.y, end.y) * height) / 2, width, height);
    camera.updateMatrixWorld();
    aroundMaterial.uniforms.back.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    for (const tree of green) tree.rotation.y = Math.atan2(camera.position.x - tree.position.x, camera.position.z - tree.position.z);
  };

  // ---- Draw only while something moves -----------------------------------------------------------------
  let frameId = 0;
  let last = 0;
  let visible = true;
  let gone = false;

  const wake = () => {
    calmAt = performance.now() + 9000; // the wind goes down some time after the last movement
    if (!frameId && visible && !gone) {
      last = performance.now();
      frameId = requestAnimationFrame(tick);
    }
  };

  const changeSky = async () => {
    const name = wantedSky;
    try {
      const next = await fetchSky(name);
      if (gone || name !== wantedSky || to.name === name) return;
      if (fade < 1) return; // the running change looks for the next one when it is done
      from = to;
      to = { name, pictures: next };
      fade = 0;
      useSkies();
      wake();
    } catch {
      // No connection: the picture stays as it is
    }
  };

  const tick = (time: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (time - last) / 1000));
    last = time;
    frameId = 0;
    let moving = false;
    const go = (value: number, goal: number, speed: number, near = 0.001) => {
      if (still || Math.abs(value - goal) < near) return goal;
      moving = true;
      return damp(value, goal, speed, dt);
    };

    if (intro < 1) {
      intro = Math.min(1, intro + dt / 3.2);
      moving = true;
    }
    if (fade < 1) {
      fade = still ? 1 : Math.min(1, fade + dt / 1.3);
      moving = true;
      if (fade === 1 && wantedSky !== to.name) changeSky();
    }
    progress = go(progress, wantedProgress, 9);
    yaw = go(yaw, wantedYaw, 7);
    breeze = go(breeze, !still && time < calmAt ? 1 : 0, 0.8, 0.02);
    now.wind.value += dt * breeze;
    if (breeze) moving = true;

    const choosing = Math.min(1, Math.max(0, (wantedProgress - 0.35) / 0.3));
    const hour = HOURS[to.name];
    for (let i = 0; i < ROOMS; i++) {
      const mine = chosen.has(i);
      const pointed = i === hovered;
      // On arrival the lights come on floor by floor
      const arrived = intro * 1.5 > 0.35 + Math.floor(i / BAYS) * 0.16 + sleepiness[i] * 0.3;
      const awake = arrived && sleepiness[i] < hour.awake;
      const lamp = (awake ? 0.55 + sleepiness[(i * 7) % ROOMS] * 0.6 : 0) * (1 - choosing * (chosen.size ? 0.85 : 0.2));
      life.setX(i, go(life.getX(i), pointed ? 1.4 : mine ? Math.max(lamp, 1.7 * choosing) : lamp, 4, 0.006));
      const resting = hour.awake === 0 ? drawn[i] : awake ? drawn[i] * 0.8 : 0.06;
      const open = pointed ? 1 : mine ? resting + (1 - resting) * choosing : resting * (1 - choosing * (chosen.size ? 0.7 : 0));
      life.setY(i, go(life.getY(i), open, 3.2, 0.004));
    }
    life.needsUpdate = true;
    if (shuttle.position.x !== parkX && intro > 0.12) shuttle.position.x = go(shuttle.position.x, parkX, 1.1, 0.03);

    mixLight();
    placeCamera();
    renderer.render(scene, camera);
    // Keep `last` from this frame, so the next step is as long as the time that really passed
    if (moving && visible) frameId = requestAnimationFrame(tick);
  };

  const resize = () => {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    camera.aspect = width / height;
    renderer.setSize(width, height, false);
    camera.updateProjectionMatrix();
    wake();
  };
  const sizeWatcher = new ResizeObserver(resize);
  sizeWatcher.observe(container);
  const viewWatcher = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  viewWatcher.observe(container);

  // ---- Turning the model and picking a window ------------------------------------------------------------
  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const front = new THREE.Plane(new THREE.Vector3(0, 0, 1), -FACE);
  const hit = new THREE.Vector3();
  const roomUnder = (event: PointerEvent) => {
    const area = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - area.left) / area.width) * 2 - 1, 1 - ((event.clientY - area.top) / area.height) * 2);
    ray.setFromCamera(pointer, camera);
    if (!ray.ray.intersectPlane(front, hit)) return -1;
    const spot = Math.floor(hit.x / BAY + BAYS / 2);
    const floor = Math.floor((hit.y - BASE) / STOREY);
    return spot >= 0 && spot < BAYS && floor >= 0 && floor < FLOORS ? floor * BAYS + spot : -1;
  };
  let drag: { x: number; yaw: number; moved: boolean } | null = null;
  const down = (event: PointerEvent) => {
    drag = { x: event.clientX, yaw: wantedYaw, moved: false };
  };
  const move = (event: PointerEvent) => {
    if (drag) {
      const distance = event.clientX - drag.x;
      if (Math.abs(distance) > 6) drag.moved = true;
      if (drag.moved) wantedYaw = THREE.MathUtils.clamp(drag.yaw - (distance / width) * 1.4, -0.3, 0.8);
      wake();
    } else if (event.pointerType === 'mouse' && event.target === canvas) {
      const under = roomUnder(event);
      canvas.style.cursor = under >= 0 ? 'pointer' : 'grab';
      if (under !== hovered) {
        hovered = under;
        wake();
      }
    }
  };
  const up = (event: PointerEvent) => {
    if (drag && !drag.moved && event.type === 'pointerup') {
      const under = roomUnder(event);
      if (under >= 0) onPick({ floor: Math.floor(under / BAYS) + 1, spot: (under % BAYS) + 1 });
    }
    drag = null;
  };
  const leave = () => {
    hovered = -1;
    wake();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointerleave', leave);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);

  useSkies();
  resize();
  requestAnimationFrame(() => !gone && onReady());

  return {
    setSky(name) {
      wantedSky = name;
      if (name !== to.name) changeSky();
    },
    setProgress(value) {
      const next = Math.min(1, Math.max(0, value));
      if (next === wantedProgress) return;
      wantedProgress = next;
      wake();
    },
    setChosen(places) {
      chosen = new Set(places.filter((p) => p.floor >= 1 && p.floor <= FLOORS && p.spot >= 1 && p.spot <= BAYS).map((p) => (p.floor - 1) * BAYS + p.spot - 1));
      wake();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(frameId);
      sizeWatcher.disconnect();
      viewWatcher.disconnect();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose();
      });
      others.forEach((texture) => texture.dispose());
      pictures.forEach((found) => found.then((all) => Object.values(all).forEach((texture) => texture.dispose()), () => {}));
      renderer.dispose();
      canvas.remove();
    }
  };
};
