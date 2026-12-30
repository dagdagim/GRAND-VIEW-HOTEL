import * as THREE from 'three';
import { blob, box, damp, disposeScene, drawTexture, drawTilet, merge, seeded } from './kit';
import { SKIES, type Sky, type SkyName } from './skies';

/**
 * The hotel as an architect's model: a lobby, four floors of eight rooms and a roof with a pool.
 * Each window is one real room, so the rooms of the chosen type can light up and slide out.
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
const FRONT = 6;
const WIDTH = BAYS * BAY;
const ROOF = BASE + FLOORS * STOREY;

const PLASTER = '#f1efe9';
const WOOD = '#a56f45';
const PINE = '#2a5248';
const LAMP = new THREE.Color('#ffc26e');

/** Where the camera stands, and which part of the screen the hotel has to fit in. */
interface Shot {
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
        { turn: -0.5, lift: 0.12, look: [0, 9.5, 0], width: 35, height: 26, x: 0.05, y: -0.14, w: 1.02, h: 0.42 },
        { turn: -0.3, lift: 0.1, look: [0, 11.6, 0], width: 33, height: 19, x: 0, y: 0.47, w: 0.98, h: 0.42 }
      ]
    : [
        { turn: -0.56, lift: 0.085, look: [0, 9.5, 0], width: 38, height: 24, x: wide ? 0.36 : 0.3, y: -0.2, w: 0.58, h: 0.66 },
        { turn: -0.34, lift: 0.07, look: [0, 11.4, 0], width: 34, height: 21, x: 0.36, y: -0.03, w: 0.6, h: 0.8 }
      ];

export const createHotelScene = (container: HTMLElement, { sky, still, onReady, onPick }: Options): HotelScene => {
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.75 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 1, 1400);
  const random = seeded(32);

  // ---- Light and sky -------------------------------------------------------
  const fog = new THREE.Fog('#ffffff', 90, 760);
  scene.fog = fog;
  const sun = new THREE.DirectionalLight('#ffffff', 1);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 40, bottom: -30, near: 1, far: 220 });
  sun.shadow.normalBias = 0.12;
  sun.shadow.radius = 3;
  const ambient = new THREE.HemisphereLight('#ffffff', '#ffffff', 1);
  scene.add(sun, sun.target, ambient);

  const skyUniforms = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1200, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 horizon; varying float h; void main(){ gl_FragColor = vec4(mix(horizon, top, smoothstep(-0.02, 0.27, h)), 1.); \n#include <colorspace_fragment>\n }'
    })
  );
  scene.add(dome);

  const starPoints = new Float32Array(260 * 3);
  for (let i = 0; i < 260; i++) {
    const angle = Math.PI + (random() - 0.5) * 2.6;
    const height = 0.1 + random() * 0.5;
    starPoints.set([Math.sin(angle) * 1100, height * 1100, Math.cos(angle) * 1100], i * 3);
  }
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starPoints, 3)),
    new THREE.PointsMaterial({ color: '#ffffff', size: small ? 2.4 : 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false })
  );
  scene.add(stars);

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, shadows = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = shadows;
    scene.add(mesh);
    return mesh;
  };
  const matte = (color: string, options: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...options });

  // ---- Entoto hills --------------------------------------------------------
  const hills: [number, number, number, string][] = [
    [-300, 26, 3, '#48694f'],
    [-430, 50, 11, '#50705a'],
    [-600, 82, 29, '#5c7a68']
  ];
  for (const [z, height, offset, color] of hills) {
    const geometry = new THREE.PlaneGeometry(1500, 260, 150, 18).rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) * 0.01 + offset;
      const depth = position.getZ(i) / 130; // -1 at the back, 1 at the foot
      const ridge = 0.62 + 0.24 * Math.sin(x * 1.1) + 0.16 * Math.sin(x * 2.7 + 1) + 0.07 * Math.sin(x * 6.1);
      const folds = 0.1 * Math.sin(x * 11 + depth * 3) + 0.06 * Math.sin(x * 23 - depth * 5);
      const slope = Math.cos(Math.min(1, Math.abs(depth)) * (Math.PI / 2));
      position.setY(i, height * slope * (ridge + folds * (1 - slope * 0.5)) - 3);
    }
    geometry.computeVertexNormals();
    const mesh = add(geometry, matte(color, { flatShading: true }), false);
    mesh.position.z = z;
  }

  // ---- Ground, road, city --------------------------------------------------
  add(new THREE.CircleGeometry(900, 48).rotateX(-Math.PI / 2), matte('#b9bfae')).position.y = -0.05;
  add(box(76, 0.24, 25, 0, 0, 12), matte('#dcd9d0'));
  add(box(620, 0.1, 9, 0, 0.02, 31), matte('#70757a'));
  const dashes: THREE.BufferGeometry[] = [];
  for (let x = -200; x < 200; x += 7) dashes.push(box(3, 0.04, 0.22, x, 0.09, 31));
  add(merge(dashes), matte('#e8e6de'), false);

  const cityWindows = drawTexture(128, 128, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 128, 128);
    for (let y = 1; y < 10; y++)
      for (let x = 0; x < 8; x++)
        if (random() > 0.5) {
          g.fillStyle = random() > 0.3 ? '#ffca86' : '#cfe0ff';
          g.fillRect(x * 16 + 5, y * 12 + 3, 6, 5);
        }
  });
  const cityShape = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  // Roofs use the dark corner of the window picture, so they never glow
  const cityUv = cityShape.attributes.uv;
  for (let i = 8; i < 16; i++) cityUv.setXY(i, 0.005, 0.995);
  const cityMaterial = matte('#ffffff', { emissive: '#ffffff', emissiveMap: cityWindows, emissiveIntensity: 0 });
  const blocks: [number, number, number, number, number][] = [];
  for (let row = 0; row < 11; row++)
    for (let column = -13; column <= 13; column++) {
      const x = column * 19 + (random() - 0.5) * 9;
      const z = -36 - row * 19 + (random() - 0.5) * 8;
      if (random() < 0.14) continue;
      const tower = row > 5 && random() > 0.86;
      blocks.push([x, z, 7 + random() * 8, 7 + random() * 7, tower ? 17 + random() * 20 : 3.5 + random() * 8]);
    }
  // Neighbours along the road
  for (const side of [-1, 1])
    for (let i = 0; i < 7; i++) blocks.push([side * (52 + i * 17), -4 - random() * 10, 9 + random() * 5, 9 + random() * 5, 5 + random() * 8]);
  const city = new THREE.InstancedMesh(cityShape, cityMaterial, blocks.length);
  const cityColors = ['#e9e4da', '#d9d6cf', '#e2cfbd', '#cbd2cf', '#d8c3b0', '#efece6'];
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  blocks.forEach(([x, z, w, d, h], i) => {
    city.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, 0, z));
    city.setColorAt(i, color.set(cityColors[Math.floor(random() * cityColors.length)]));
  });
  city.castShadow = city.receiveShadow = true;
  city.frustumCulled = false;
  scene.add(city);

  // ---- Trees: eucalyptus from the hills, jacaranda along the road ------------
  const plant = (shape: THREE.BufferGeometry, tints: string[], places: [number, number, number][]) => {
    const mesh = new THREE.InstancedMesh(shape, matte('#ffffff', { vertexColors: true, flatShading: true }), places.length);
    const turn = new THREE.Quaternion();
    places.forEach(([x, z, size], i) => {
      turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), random() * 6);
      mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, 0, z), turn, new THREE.Vector3(size, size * (0.9 + random() * 0.25), size)));
      mesh.setColorAt(i, color.set(tints[i % tints.length]));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  const tint = (geometry: THREE.BufferGeometry, hex: string) => {
    const { r, g, b } = new THREE.Color(hex);
    const count = geometry.attributes.position.count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).map((_, i) => [r, g, b][i % 3]), 3));
    return geometry;
  };
  const eucalyptus = merge([
    tint(new THREE.CylinderGeometry(0.12, 0.22, 7, 6).translate(0, 3.5, 0), '#d8cdbb'),
    tint(blob(1.25, 0.1, 6.2, 0, 1.7, random), '#7c9a86'),
    tint(blob(1.05, -0.5, 8.4, 0.2, 1.5, random), '#86a48f'),
    tint(blob(0.8, 0.4, 10, -0.1, 1.4, random), '#8fac96')
  ]);
  const jacaranda = merge([
    tint(new THREE.CylinderGeometry(0.16, 0.26, 2.8, 6).translate(0, 1.4, 0), '#7b6656'),
    tint(blob(1.6, 0, 3.9, 0, 0.8, random), '#8d79bd'),
    tint(blob(1.2, 1.3, 3.5, 0.3, 0.8, random), '#9a87c8'),
    tint(blob(1.2, -1.2, 3.6, -0.3, 0.8, random), '#8472b4'),
    tint(blob(1, 0.2, 4.8, 0.2, 0.8, random), '#a594cf')
  ]);
  const tall: [number, number, number][] = [[-22, -1, 1.15], [-25, 4, 0.95], [-28.5, -3, 1.3], [21.5, 1, 1.05], [25, -3, 1.3], [29, 4, 0.95], [33, -2, 1.2], [-34, 3, 1.05]];
  for (let i = 0; i < 70; i++) tall.push([(random() - 0.5) * 420, -40 - random() * 190, 0.9 + random() * 0.9]);
  plant(eucalyptus, ['#ffffff', '#e6f0e4', '#d9e8d8'], tall);
  const street: [number, number, number][] = [];
  for (let x = -90; x <= 90; x += 9.5) if (Math.abs(x) > 8) street.push([x + random() * 2, 24.5 + random(), 0.8 + random() * 0.3]);
  for (let x = -96; x <= 96; x += 15) street.push([x + random() * 4, 39 + random() * 2, 0.85 + random() * 0.3]);
  plant(jacaranda, ['#ffffff', '#f3ecff', '#e9e2fb'], street);

  // ---- The hotel -----------------------------------------------------------
  const plaster = matte(PLASTER);
  const wood = matte(WOOD, { roughness: 0.75 });
  const pine = matte(PINE, { roughness: 0.7 });
  add(
    merge([
      box(WIDTH + 0.8, FLOORS * STOREY + 0.5, 11.2, 0, BASE + (FLOORS * STOREY) / 2, -1.6), // body
      box(WIDTH + 7, 0.6, 17.4, 0, BASE - 0.3, 0.7), // lobby roof
      box(WIDTH + 4, BASE - 0.6, 0.6, 0, (BASE - 0.6) / 2, -7),
      box(0.7, BASE - 0.6, 14, -(WIDTH / 2 + 2), (BASE - 0.6) / 2, 0),
      box(0.7, BASE - 0.6, 14, WIDTH / 2 + 2, (BASE - 0.6) / 2, 0),
      box(WIDTH + 2, 0.4, 14.2, 0, ROOF + 0.45, -0.1), // roof slab
      box(0.7, FLOORS * STOREY + 1.6, 14.2, -(WIDTH / 2 + 0.7), BASE + (FLOORS * STOREY) / 2 + 0.3, -0.1),
      box(0.7, FLOORS * STOREY + 1.6, 14.2, WIDTH / 2 + 0.7, BASE + (FLOORS * STOREY) / 2 + 0.3, -0.1),
      box(6.5, 3, 5, 8.6, ROOF + 2.1, -3.4) // roof bar
    ]),
    plaster
  );
  // Lobby columns, canopy over the door, wooden fins on the end walls and the pergola
  const columns: THREE.BufferGeometry[] = [];
  for (let i = 0; i <= 8; i++) columns.push(box(0.45, BASE - 0.6, 0.45, -WIDTH / 2 + i * BAY, (BASE - 0.6) / 2, 8.4));
  add(merge(columns), plaster);
  const timber: THREE.BufferGeometry[] = [box(12, 0.35, 8.4, 0, 3.9, 12.4), box(0.3, 3.8, 0.3, -5.4, 1.9, 16.2), box(0.3, 3.8, 0.3, 5.4, 1.9, 16.2)];
  for (const side of [-1, 1]) for (let i = 0; i < 9; i++) timber.push(box(0.3, FLOORS * STOREY - 0.6, 0.14, side * (WIDTH / 2 + 1.15), BASE + (FLOORS * STOREY) / 2, -4 + i * 0.95));
  for (let i = 0; i < 13; i++) timber.push(box(0.16, 0.24, 5.6, 4.4 + i * 0.75, ROOF + 3.5, 2.1));
  timber.push(box(9.6, 0.2, 0.2, 8.9, ROOF + 3.3, 4.6), box(0.2, 2.8, 0.2, 4.4, ROOF + 1.9, 4.6), box(0.2, 2.8, 0.2, 13.4, ROOF + 1.9, 4.6));
  add(merge(timber), wood);

  // Pool on the roof, with loungers
  const water = new THREE.MeshStandardMaterial({ color: '#3fa9b5', roughness: 0.18, emissive: '#2fb4c4', emissiveIntensity: 0.12 });
  add(box(13, 0.5, 5.4, -6.4, ROOF + 0.72, 3.4), water, false);
  const loungers: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) loungers.push(box(0.8, 0.3, 1.9, -11.4 + i * 2, ROOF + 0.85, -1.4), box(0.8, 0.7, 0.2, -11.4 + i * 2, ROOF + 1.1, -2.3));
  add(merge(loungers), pine);
  const barGlow = new THREE.MeshBasicMaterial({ color: '#000000' });
  const bar = add(new THREE.PlaneGeometry(5.6, 1.9).translate(8.6, ROOF + 1.9, -0.88), barGlow, false);
  bar.renderOrder = 1;

  // Lobby glass, lit from inside
  const lobbyPicture = drawTexture(1024, 128, (g) => {
    const light = g.createLinearGradient(0, 0, 0, 128);
    light.addColorStop(0, '#fff');
    light.addColorStop(1, '#b8875a');
    g.fillStyle = light;
    g.fillRect(0, 0, 1024, 128);
    g.fillStyle = 'rgba(70,40,24,.55)';
    for (let i = 0; i < 46; i++) g.fillRect(random() * 1024, 70 + random() * 34, 10 + random() * 26, 60);
    g.fillStyle = 'rgba(255,246,220,.9)';
    for (let i = 0; i < 24; i++) g.fillRect(20 + i * 43, 18 + (i % 3) * 6, 8, 8);
    g.fillStyle = 'rgba(40,40,40,.8)';
    for (let i = 0; i <= 32; i++) g.fillRect(i * 32 - 1, 0, 2, 128);
  });
  const lobbyMaterial = new THREE.MeshBasicMaterial({ map: lobbyPicture });
  add(new THREE.PlaneGeometry(WIDTH + 3.4, BASE - 0.6).translate(0, (BASE - 0.6) / 2, 6.6), lobbyMaterial, false);

  // The name over the door
  const signMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  signMaterial.map = drawTexture(1024, 128, (g) => {
    g.font = '92px Marcellus, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '14px';
    g.fillText('GRAND VIEW', 512, 68);
  });
  add(new THREE.PlaneGeometry(14.5, 1.81).translate(0, 5, 16.5), signMaterial, false);

  // ---- 32 rooms: each is a box that can slide out like a drawer --------------
  const depth = 3.8;
  const frame = merge([
    box(BAY, STOREY, depth - 1.5, 0, 0, -(1.5 + (depth - 1.5) / 2)),
    box(BAY, 0.22, 1.6, 0, STOREY / 2 - 0.11, -0.72),
    box(BAY, 0.22, 1.6, 0, -STOREY / 2 + 0.11, -0.72),
    box(0.15, STOREY, 1.6, -BAY / 2 + 0.075, 0, -0.72),
    box(0.15, STOREY, 1.6, BAY / 2 - 0.075, 0, -0.72)
  ]);
  const frames = new THREE.InstancedMesh(frame, plaster, ROOMS);

  const screenPicture = drawTexture(512, 128, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 512, 12);
    g.fillRect(0, 116, 512, 12);
    drawTilet(g, 512, 128, ['#fff', '#000', '#fff'], 7);
  });
  const screens = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(BAY - 0.3, 0.95).translate(0, -STOREY / 2 + 0.7, 0.02),
    matte(PINE, { alphaMap: screenPicture, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6 }),
    ROOMS
  );

  const windowShape = new THREE.PlaneGeometry(BAY - 0.3, STOREY - 0.44).translate(0, 0, -1.48);
  const glassPicture = drawTexture(128, 128, (g) => {
    const reflection = g.createLinearGradient(0, 0, 50, 128);
    reflection.addColorStop(0, '#ffffff');
    reflection.addColorStop(0.5, '#9fa8ad');
    reflection.addColorStop(1, '#6d767b');
    g.fillStyle = reflection;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(255,255,255,.4)';
    g.fillRect(0, 0, 22, 128);
    g.fillRect(108, 0, 20, 128);
    g.fillStyle = '#2c3330';
    g.fillRect(62, 0, 4, 128);
  });
  const glassMaterial = new THREE.MeshBasicMaterial({ map: glassPicture });
  const glass = new THREE.InstancedMesh(windowShape, glassMaterial, ROOMS);

  const lampPicture = drawTexture(128, 128, (g) => {
    const wall = g.createRadialGradient(84, 58, 4, 84, 62, 92);
    wall.addColorStop(0, '#fff6df');
    wall.addColorStop(0.4, '#d8a566');
    wall.addColorStop(1, '#6d3f22');
    g.fillStyle = wall;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(60,30,18,.55)'; // headboard and bed
    g.fillRect(28, 78, 62, 50);
    g.fillStyle = 'rgba(255,240,215,.5)';
    g.fillRect(28, 92, 62, 14);
    for (const [from, to] of [[0, 24], [106, 128]]) // curtains
      for (let x = from; x < to; x += 4) {
        g.fillStyle = x % 8 ? '#e9c18c' : '#c99860';
        g.fillRect(x, 0, 4, 128);
      }
    g.fillStyle = '#1a100a';
    g.fillRect(62, 0, 4, 128);
  });
  const lamps = new THREE.InstancedMesh(
    windowShape.clone().translate(0, 0, 0.03),
    new THREE.MeshBasicMaterial({ map: lampPicture, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
    ROOMS
  );
  for (const mesh of [frames, screens]) mesh.castShadow = mesh.receiveShadow = true;
  for (const mesh of [frames, screens, glass, lamps]) {
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  // Which rooms go to bed late
  const sleepiness = Array.from({ length: ROOMS }, () => random());
  const lit = new Float32Array(ROOMS);
  const out = new Float32Array(ROOMS);
  let chosen = new Set<number>();
  let hovered = -1;

  // ---- The airport shuttle ---------------------------------------------------
  const shuttle = new THREE.Group();
  const shuttleGlass = new THREE.MeshStandardMaterial({ color: '#23302e', roughness: 0.3 });
  const van = new THREE.Mesh(merge([box(5.4, 1.5, 2.1, 0, 1.25, 0), box(4.4, 0.8, 2, -0.3, 2.3, 0)]), matte('#ffffff'));
  const vanWindows = new THREE.Mesh(box(4.1, 0.6, 2.06, -0.3, 2.28, 0), shuttleGlass);
  const wheel = () => new THREE.CylinderGeometry(0.45, 0.45, 2.16, 12).rotateX(Math.PI / 2);
  const wheels = new THREE.Mesh(merge([wheel().translate(1.7, 0.45, 0), wheel().translate(-1.7, 0.45, 0)]), shuttleGlass);
  const headlights = new THREE.Mesh(merge([box(0.1, 0.26, 0.4, 2.72, 1.05, 0.7), box(0.1, 0.26, 0.4, 2.72, 1.05, -0.7)]), new THREE.MeshBasicMaterial({ color: '#fff3d0' }));
  van.castShadow = vanWindows.castShadow = true;
  shuttle.add(van, vanWindows, wheels, headlights);
  shuttle.position.set(still ? 11 : -95, 0.1, 29);
  scene.add(shuttle);

  // ---- State that glides towards its goal ------------------------------------
  const mix = { ...readSky(SKIES[sky]) };
  let goal = readSky(SKIES[sky]);
  let progress = 0;
  let wantedProgress = 0;
  let yaw = 0;
  let wantedYaw = 0;
  let intro = still ? 1 : 0;
  let width = 1;
  let height = 1;

  function readSky(s: Sky) {
    const at = new THREE.Vector3(...s.sunFrom).normalize().multiplyScalar(110);
    return {
      top: new THREE.Color(s.top), horizon: new THREE.Color(s.horizon), sun: new THREE.Color(s.sun), ambientSky: new THREE.Color(s.ambientSky),
      ambientGround: new THREE.Color(s.ambientGround), glass: new THREE.Color(s.glass), at,
      sunPower: s.sunPower, ambientPower: s.ambientPower, lamps: s.lamps, awake: s.awake, stars: s.stars
    };
  }

  const applySky = () => {
    skyUniforms.top.value.copy(mix.top);
    skyUniforms.horizon.value.copy(mix.horizon);
    fog.color.copy(mix.horizon);
    sun.color.copy(mix.sun);
    sun.intensity = mix.sunPower;
    sun.position.copy(mix.at);
    ambient.color.copy(mix.ambientSky);
    ambient.groundColor.copy(mix.ambientGround);
    ambient.intensity = mix.ambientPower;
    glassMaterial.color.copy(mix.glass).multiplyScalar(1.25);
    lobbyMaterial.color.copy(LAMP).multiplyScalar(0.35 + mix.lamps * 0.65);
    barGlow.color.copy(LAMP).multiplyScalar(0.3 + mix.lamps * 0.7);
    water.emissiveIntensity = 0.12 + mix.lamps * 0.5 * mix.stars + mix.lamps * 0.15;
    cityMaterial.emissiveIntensity = Math.max(0, mix.lamps - 0.5) * (0.5 + mix.stars * 1.1);
    stars.material.opacity = mix.stars * 0.8;
    signMaterial.color.set('#ffffff').lerp(LAMP, mix.lamps * 0.35);
  };

  const placeRooms = () => {
    for (let i = 0; i < ROOMS; i++) {
      const x = ((i % BAYS) - (BAYS - 1) / 2) * BAY;
      const y = BASE + (Math.floor(i / BAYS) + 0.5) * STOREY;
      matrix.makeTranslation(x, y, FRONT + 0.55 + out[i]);
      for (const mesh of [frames, screens, glass, lamps]) mesh.setMatrixAt(i, matrix);
      lamps.setColorAt(i, color.copy(LAMP).multiplyScalar(lit[i]));
    }
    for (const mesh of [frames, screens, glass, lamps]) mesh.instanceMatrix.needsUpdate = true;
    lamps.instanceColor!.needsUpdate = true;
    glass.boundingSphere = null;
  };

  const placeCamera = () => {
    const portrait = width / height < 0.8;
    const [from, to] = shots(portrait, width > 1300);
    const t = progress * progress * (3 - 2 * progress);
    const between = (a: number, b: number) => a + (b - a) * t;
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const reach = (shot: Shot) => Math.max(shot.width / (2 * half * (width / height) * shot.w), shot.height / (2 * half * shot.h));
    const ease = 1 - Math.pow(1 - intro, 3);
    const distance = between(reach(from), reach(to)) * (1.14 - 0.14 * ease);
    const turn = between(from.turn, to.turn) + yaw - (1 - ease) * 0.14;
    const lift = between(from.lift, to.lift);
    const look = new THREE.Vector3(...from.look).lerp(new THREE.Vector3(...to.look), t);
    camera.position.set(
      look.x + Math.sin(turn) * Math.cos(lift) * distance,
      look.y + Math.sin(lift) * distance,
      look.z + Math.cos(turn) * Math.cos(lift) * distance
    );
    camera.lookAt(look);
    camera.setViewOffset(width, height, (-between(from.x, to.x) * width) / 2, (between(from.y, to.y) * height) / 2, width, height);
    // The hotel itself stays clear; only the city and the hills fade
    fog.near = distance + 30;
    fog.far = distance + 700;
  };

  // ---- Draw only while something moves ---------------------------------------
  let frameId = 0;
  let last = 0;
  let visible = true;
  let gone = false;

  const wake = () => {
    if (!frameId && visible && !gone) {
      last = performance.now();
      frameId = requestAnimationFrame(tick);
    }
  };

  const tick = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    frameId = 0;
    let moving = false;
    const go = (from: number, to: number, speed: number, near = 0.001) => {
      if (still || Math.abs(from - to) < near) return to;
      moving = true;
      return damp(from, to, speed, dt);
    };

    if (intro < 1) {
      intro = Math.min(1, intro + dt / 3.2);
      moving = true;
    }
    let shadows = moving;
    progress = go(progress, wantedProgress, 9);
    yaw = go(yaw, wantedYaw, 7);
    for (const key of ['top', 'horizon', 'sun', 'ambientSky', 'ambientGround', 'glass'] as const)
      for (const c of ['r', 'g', 'b'] as const) mix[key][c] = go(mix[key][c], goal[key][c], 3.2, 0.002);
    for (const key of ['sunPower', 'ambientPower', 'lamps', 'awake', 'stars'] as const) mix[key] = go(mix[key], goal[key], 3.2, 0.004);
    if (mix.at.distanceTo(goal.at) > 0.05) {
      if (still) mix.at.copy(goal.at);
      else {
        mix.at.lerp(goal.at, 1 - Math.exp(-3.2 * dt));
        moving = true;
      }
      shadows = true;
    }

    const choosing = Math.min(1, Math.max(0, (wantedProgress - 0.35) / 0.3));
    for (let i = 0; i < ROOMS; i++) {
      const mine = chosen.has(i);
      const slide = mine ? 1.7 * choosing : i === hovered ? 0.35 : 0;
      const before = out[i];
      out[i] = go(before, slide, 6, 0.004);
      if (out[i] !== before) shadows = true;
      // On arrival the lights come on floor by floor
      const arrived = intro * 1.5 > 0.35 + Math.floor(i / BAYS) * 0.16 + sleepiness[i] * 0.3;
      const awake = arrived && sleepiness[i] < goal.awake ? 0.62 + sleepiness[(i * 7) % ROOMS] * 0.35 : 0;
      const light = awake * goal.lamps * (1 - choosing * (chosen.size ? 0.86 : 0.2));
      lit[i] = go(lit[i], mine ? Math.max(light, 1.08 * choosing) : light, 5, 0.006);
    }
    const parkedAt = 11;
    if (shuttle.position.x !== parkedAt) {
      shuttle.position.x = go(shuttle.position.x, parkedAt, 1.25, 0.03);
      shadows = true;
    }

    applySky();
    placeRooms();
    placeCamera();
    if (shadows || !moving) renderer.shadowMap.needsUpdate = true;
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

  // ---- Turning the model and picking a window ----------------------------------
  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const roomUnder = (event: PointerEvent) => {
    const area = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - area.left) / area.width) * 2 - 1, 1 - ((event.clientY - area.top) / area.height) * 2);
    ray.setFromCamera(pointer, camera);
    return ray.intersectObjects([glass, frames, screens])[0]?.instanceId ?? -1;
  };
  let drag: { x: number; yaw: number; moved: boolean } | null = null;
  const down = (event: PointerEvent) => {
    drag = { x: event.clientX, yaw: wantedYaw, moved: false };
  };
  const move = (event: PointerEvent) => {
    if (drag) {
      const distance = event.clientX - drag.x;
      if (Math.abs(distance) > 6) drag.moved = true;
      if (drag.moved) wantedYaw = THREE.MathUtils.clamp(drag.yaw - (distance / width) * 2, -0.55, 1.35);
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

  applySky();
  placeRooms();
  resize();
  requestAnimationFrame(() => !gone && onReady());

  return {
    setSky(name) {
      goal = readSky(SKIES[name]);
      wake();
    },
    setProgress(value) {
      wantedProgress = Math.min(1, Math.max(0, value));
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
      disposeScene(scene);
      renderer.dispose();
      canvas.remove();
    }
  };
};
