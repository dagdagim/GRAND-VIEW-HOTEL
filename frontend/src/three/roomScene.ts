import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { blob, box, damp, disposeScene, drawTexture, drawTilet, merge, seeded } from './kit';
import { SKIES, type SkyName } from './skies';

/**
 * One room with the front walls taken off, like a doll's house.
 * The floor is drawn to the real size and the beds follow the bed type; where the furniture stands is an example.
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

/** Widths in metres of the beds named in a text such as "Super King Bed + Sofa Bed" */
export const readBeds = (bedType: string) => {
  const text = bedType.toLowerCase();
  const [main, extra = ''] = text.split('+');
  const width = main.includes('emperor') ? 2.15 : main.includes('super king') ? 2 : main.includes('king') ? 1.85 : main.includes('queen') ? 1.6 : main.includes('double') ? 1.45 : 1;
  const count = Number(main.match(/\d/)?.[0]) || (main.includes('twin') ? 2 : 1);
  return { beds: Array<number>(Math.min(3, count)).fill(width), sofaBed: extra.includes('sofa'), guestRoom: /guest|second|bedroom/.test(extra) };
};

export const createRoomScene = (container: HTMLElement, room: RoomFacts, options: { sky: SkyName; still: boolean; onReady(): void }): RoomScene => {
  const { still, onReady } = options;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab;outline-offset:-3px';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `3D drawing of the room, ${room.sizeSquareMeters} square metres, ${room.bedType}. Use the left and right arrow keys to turn it.`);
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 200);
  const random = seeded(7);

  const W = Math.sqrt(room.sizeSquareMeters * 1.28);
  const D = room.sizeSquareMeters / W;
  const left = -W / 2;
  const right = W / 2;
  const back = -D / 2;
  const front = D / 2;

  // ---- Materials -------------------------------------------------------------
  const matte = (color: string, more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...more });
  const plaster = matte('#f3f1ec');
  const cut = matte('#24423a'); // the cut edge of the walls
  const wood = matte('#a87248', { roughness: 0.65 });
  const darkWood = matte('#6e4730', { roughness: 0.6 });
  const linen = matte('#fbfaf7');
  const pine = matte('#2f5a4f');
  const leaf = matte('#5f8a69', { flatShading: true });
  const clay = matte('#2b2523', { roughness: 0.5 });
  const brass = matte('#c79a4b', { roughness: 0.35, metalness: 0.3 });
  const stone = matte('#dfe3e1', { roughness: 0.4 });
  const shade = new THREE.MeshStandardMaterial({ color: '#ffe3b5', emissive: '#ffc26e', emissiveIntensity: 0.5, side: THREE.DoubleSide });

  const boards = drawTexture(512, 512, (g) => {
    for (let row = 0; row < 8; row++)
      for (let i = -1; i < 3; i++) {
        const tone = 150 + random() * 26;
        g.fillStyle = `rgb(${tone + 42},${tone + 4},${tone - 42})`;
        g.fillRect(i * 230 + (row % 2) * 115, row * 64, 228, 62);
      }
  });
  boards.wrapS = boards.wrapT = THREE.RepeatWrapping;
  boards.repeat.set(W / 2.6, D / 1.4);
  const floorMaterial = matte('#ffffff', { map: boards, roughness: 0.6 });
  const weave = (repeats: number, base: string, colors: string[]) =>
    matte('#ffffff', {
      map: drawTexture(1024, 256, (g) => {
        g.fillStyle = base;
        g.fillRect(0, 0, 1024, 256);
        drawTilet(g, 1024, 256, colors, repeats);
      })
    });
  const runner = weave(9, '#f4f1ea', ['#8f2f38', '#e8b454', '#24423a']);
  const rugMaterial = matte('#ffffff', {
    map: drawTexture(512, 360, (g) => {
      g.fillStyle = '#e4ded1';
      g.fillRect(0, 0, 512, 360);
      for (const y of [0, 300]) {
        g.save();
        g.translate(0, y);
        g.fillStyle = '#2f5a4f';
        g.fillRect(0, 0, 512, 60);
        drawTilet(g, 512, 60, ['#e8b454', '#2f5a4f', '#f4f1ea'], 10);
        g.restore();
      }
    })
  });

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], shadows = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = shadows;
    scene.add(mesh);
    return mesh;
  };
  const soft = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.08) =>
    new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);

  // ---- Shell: floor, back wall, window wall ------------------------------------
  add(box(W + 0.4, 0.3, D + 0.4, 0, -0.16, 0), cut);
  add(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), floorMaterial);
  add(box(W + 0.2, HEIGHT, 0.2, -0.1, HEIGHT / 2, back - 0.1), plaster);
  add(box(W + 0.42, 0.06, 0.24, -0.1, HEIGHT + 0.03, back - 0.1), cut);

  // Window wall on the left, with the view
  const windowFrom = back + D * 0.34;
  const windowTo = front - 0.45;
  const windowLength = windowTo - windowFrom;
  add(
    merge([
      box(0.2, HEIGHT, windowFrom - back, left - 0.1, HEIGHT / 2, (back + windowFrom) / 2),
      box(0.2, HEIGHT, front - windowTo, left - 0.1, HEIGHT / 2, (front + windowTo) / 2),
      box(0.2, 0.3, windowLength, left - 0.1, HEIGHT - 0.15, (windowFrom + windowTo) / 2),
      box(0.2, 0.12, windowLength, left - 0.1, 0.06, (windowFrom + windowTo) / 2)
    ]),
    plaster
  );
  add(box(0.24, 0.06, D + 0.1, left - 0.1, HEIGHT + 0.03, 0.05), cut);
  const bars: THREE.BufferGeometry[] = [];
  const panes = Math.max(2, Math.round(windowLength / 1.3));
  for (let i = 0; i <= panes; i++) bars.push(box(0.07, HEIGHT - 0.4, 0.05, left - 0.1, HEIGHT / 2 - 0.08, windowFrom + (windowLength * i) / panes));
  add(merge(bars), clay);
  const viewMaterial = new THREE.MeshBasicMaterial();
  const view = add(new THREE.PlaneGeometry(windowLength, HEIGHT - 0.4).rotateY(Math.PI / 2).translate(left - 0.17, HEIGHT / 2 - 0.08, (windowFrom + windowTo) / 2), viewMaterial, false);
  view.renderOrder = -1;
  // Curtains
  const curtains: THREE.BufferGeometry[] = [];
  for (const [start, direction] of [[windowFrom - 0.12, 1], [windowTo + 0.12, -1]])
    for (let i = 0; i < 5; i++) curtains.push(new THREE.CylinderGeometry(0.075, 0.085, HEIGHT - 0.25, 8).translate(left + 0.12, HEIGHT / 2 - 0.04, start + direction * i * 0.12));
  add(merge(curtains), matte('#d9d2c2'));

  // ---- Lamps -------------------------------------------------------------------
  const bulbs: THREE.PointLight[] = [];
  const lamp = (x: number, y: number, z: number, tall: boolean) => {
    if (tall) add(merge([new THREE.CylinderGeometry(0.018, 0.018, 1.5, 8).translate(x, 0.75, z), new THREE.CylinderGeometry(0.15, 0.16, 0.03, 20).translate(x, 0.015, z)]), brass);
    else add(new THREE.CylinderGeometry(0.03, 0.07, 0.22, 12).translate(x, y + 0.11, z), brass);
    const top = tall ? 1.6 : y + 0.32;
    add(new THREE.CylinderGeometry(tall ? 0.15 : 0.1, tall ? 0.22 : 0.15, tall ? 0.28 : 0.2, 24, 1, true).translate(x, top, z), shade, false);
    if (bulbs.length < 5) {
      const bulb = new THREE.PointLight('#ffb765', 1, 5.5, 1.8);
      bulb.position.set(x, top + 0.05, z + 0.12);
      bulbs.push(bulb);
      scene.add(bulb);
    }
  };

  // ---- Beds ----------------------------------------------------------------------
  const { beds, sofaBed, guestRoom } = readBeds(room.bedType);
  const big = room.sizeSquareMeters >= 60;
  const bathWidth = Math.min(2.6, W * 0.33);
  const sleepWidth = guestRoom ? W * 0.44 : W - bathWidth;

  const makeBed = (width: number, x: number) => {
    const length = 2.05;
    const z = back + 0.12 + length / 2;
    add(soft(width + 0.08, 0.26, length + 0.04, x, 0.2, z, 0.04), darkWood);
    add(soft(width, 0.26, length, x, 0.45, z, 0.1), linen);
    add(soft(width + 0.1, 0.14, length * 0.66, x, 0.57, z + length * 0.17, 0.07), linen);
    // The bed runner hangs over both sides
    add(box(width + 0.13, 0.02, 0.52, x, 0.652, z + length * 0.27), [pine, pine, runner, pine, pine, pine]);
    add(merge([box(0.02, 0.24, 0.52, x - width / 2 - 0.066, 0.54, z + length * 0.27), box(0.02, 0.24, 0.52, x + width / 2 + 0.066, 0.54, z + length * 0.27)]), pine);
    const pillows = width > 1.3 ? [-width / 4, width / 4] : [0];
    for (const p of pillows) {
      const pillow = add(soft(Math.min(0.72, width * 0.7), 0.16, 0.42, 0, 0, 0, 0.08), linen);
      pillow.position.set(x + p, 0.7, back + 0.42);
      pillow.rotation.x = 0.5;
      const cushion = add(soft(0.42, 0.13, 0.3, 0, 0, 0, 0.06), pine);
      cushion.position.set(x + p, 0.74, back + 0.66);
      cushion.rotation.x = 0.75;
    }
  };
  const headboard = (x: number, width: number) => {
    const slats: THREE.BufferGeometry[] = [box(width, 0.05, 0.1, x, 1.33, back + 0.05)];
    for (let i = 0; i * 0.12 < width; i++) slats.push(box(0.085, 1.3, 0.06, x - width / 2 + 0.06 + i * 0.12, 0.66, back + 0.03));
    add(merge(slats), wood);
  };
  const nightstand = (x: number, light = true) => {
    add(soft(0.44, 0.42, 0.4, x, 0.3, back + 0.28, 0.03), wood);
    if (light) lamp(x, 0.51, back + 0.26, false);
  };

  const gap = 0.62;
  const bedsWidth = beds.reduce((sum, width) => sum + width, 0) + gap * (beds.length - 1);
  const middle = left + Math.max(sleepWidth / 2, bedsWidth / 2 + 0.6);
  headboard(middle, Math.min(bedsWidth + 1.25, sleepWidth - 0.1));
  let edge = middle - bedsWidth / 2;
  beds.forEach((width, i) => {
    makeBed(width, edge + width / 2);
    if (i < beds.length - 1) nightstand(edge + width + gap / 2);
    edge += width + gap;
  });
  if (beds.length === 1) nightstand(middle - bedsWidth / 2 - 0.32);
  nightstand(middle + bedsWidth / 2 + 0.32, beds.length === 1 || sleepWidth > 4);

  // ---- Bathroom in the back corner -------------------------------------------------
  const bathDepth = Math.min(2.9, D * 0.5);
  const bathLeft = right - bathWidth;
  const low = 1.15;
  add(new THREE.PlaneGeometry(bathWidth, bathDepth).rotateX(-Math.PI / 2).translate(right - bathWidth / 2, 0.012, back + bathDepth / 2), stone);
  add(merge([box(0.1, low, bathDepth, bathLeft, low / 2, back + bathDepth / 2), box(bathWidth - 0.85, low, 0.1, right - (bathWidth - 0.85) / 2, low / 2, back + bathDepth)]), plaster);
  add(merge([box(0.12, 0.05, bathDepth + 0.1, bathLeft, low + 0.02, back + bathDepth / 2), box(bathWidth - 0.85, 0.05, 0.12, right - (bathWidth - 0.85) / 2, low + 0.02, back + bathDepth)]), cut);
  add(soft(Math.min(1.7, bathWidth - 0.3), 0.55, 0.78, right - Math.min(1.7, bathWidth - 0.3) / 2 - 0.12, 0.3, back + 0.5, 0.2), linen);
  add(soft(Math.min(1.45, bathWidth - 0.55), 0.04, 0.54, right - Math.min(1.7, bathWidth - 0.3) / 2 - 0.12, 0.565, back + 0.5, 0.02), matte('#8fc7cd', { roughness: 0.2 }), false);
  add(soft(0.5, 0.75, 0.9, right - 0.3, 0.38, back + bathDepth - 0.65, 0.03), wood);
  add(new THREE.CylinderGeometry(0.2, 0.15, 0.12, 24).translate(right - 0.3, 0.82, back + bathDepth - 0.65), linen);

  // ---- Coffee: a jebena and cups on a tray -------------------------------------------
  const coffee = (x: number, y: number, z: number) => {
    add(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 28).translate(x, y + 0.01, z), wood);
    const outline = [[0, 0], [0.05, 0], [0.085, 0.045], [0.08, 0.085], [0.035, 0.13], [0.022, 0.19], [0.03, 0.215], [0, 0.22]].map(([r, h]) => new THREE.Vector2(r, h));
    add(
      merge([
        new THREE.LatheGeometry(outline, 22).translate(x, y + 0.02, z - 0.05),
        new THREE.TorusGeometry(0.05, 0.009, 8, 18, Math.PI * 1.2).rotateZ(-Math.PI / 2 - 0.3).translate(x + 0.05, y + 0.14, z - 0.05),
        new THREE.CylinderGeometry(0.008, 0.016, 0.1, 8).rotateZ(0.8).translate(x - 0.09, y + 0.12, z - 0.05)
      ]),
      clay
    );
    add(merge([[-0.1, 0.07], [0, 0.11], [0.1, 0.07]].map(([dx, dz]) => new THREE.CylinderGeometry(0.03, 0.02, 0.04, 14).translate(x + dx, y + 0.04, z + dz))), linen);
  };

  const armchair = (x: number, z: number, turn: number, material: THREE.Material = pine) => {
    const group = new THREE.Group();
    const cushion = new THREE.Mesh(merge([soft(0.72, 0.2, 0.7, 0, 0.36, 0.02, 0.07), soft(0.74, 0.62, 0.16, 0, 0.62, -0.32, 0.07), soft(0.13, 0.34, 0.68, -0.37, 0.46, 0, 0.06), soft(0.13, 0.34, 0.68, 0.37, 0.46, 0, 0.06)]), material);
    const legs = new THREE.Mesh(merge([-0.3, 0.3].flatMap((lx) => [-0.26, 0.26].map((lz) => new THREE.CylinderGeometry(0.02, 0.014, 0.28, 8).translate(lx, 0.14, lz)))), darkWood);
    cushion.castShadow = cushion.receiveShadow = legs.castShadow = true;
    group.add(cushion, legs);
    group.position.set(x, 0, z);
    group.rotation.y = turn;
    scene.add(group);
  };
  const roundTable = (x: number, z: number, radius = 0.32, height = 0.48) =>
    add(merge([new THREE.CylinderGeometry(radius, radius, 0.035, 36).translate(x, height, z), new THREE.CylinderGeometry(0.03, 0.03, height, 10).translate(x, height / 2, z), new THREE.CylinderGeometry(radius * 0.55, radius * 0.6, 0.02, 28).translate(x, 0.01, z)]), wood);
  const plantPot = (x: number, z: number, size = 1) => {
    add(new THREE.CylinderGeometry(0.17 * size, 0.13 * size, 0.32 * size, 20).translate(x, 0.16 * size, z), linen);
    const leaves = [0, 1, 2, 3, 4].map((i) => blob(0.17 * size, x + Math.sin(i * 1.4) * 0.13 * size, (0.52 + (i % 3) * 0.2) * size, z + Math.cos(i * 1.4) * 0.13 * size, 1.4, random));
    add(merge(leaves), leaf);
  };

  // ---- Sitting area by the window -------------------------------------------------------
  const bedEnd = back + 2.3;
  const loungeZ = (bedEnd + front) / 2 + 0.1;
  if (big || sofaBed || room.sizeSquareMeters >= 46) {
    const sofaWidth = Math.min(big ? 2.4 : 1.8, W * 0.36);
    const x = left + 0.75 + sofaWidth / 2;
    const rugDepth = Math.min(2.3, front - bedEnd - 0.4);
    add(box(sofaWidth + 0.7, 0.015, rugDepth, x, 0.012, loungeZ), [linen, linen, rugMaterial, linen, linen, linen]);
    const sofaZ = Math.min(front - 0.55, loungeZ + rugDepth / 2 - 0.2);
    add(merge([soft(sofaWidth, 0.24, 0.8, x, 0.32, sofaZ, 0.08), soft(sofaWidth, 0.42, 0.18, x, 0.52, sofaZ + 0.36, 0.08), soft(0.16, 0.4, 0.8, x - sofaWidth / 2, 0.42, sofaZ, 0.07), soft(0.16, 0.4, 0.8, x + sofaWidth / 2, 0.42, sofaZ, 0.07)]), pine);
    const tableZ = sofaZ - 0.85;
    roundTable(x, tableZ, 0.4, 0.38);
    coffee(x, 0.4, tableZ);
    if (front - bedEnd > 2.1) armchair(x + sofaWidth / 2 + 0.55, tableZ - 0.1, -Math.PI / 2, matte('#c8b89b'));
    lamp(left + 0.45, 0, sofaZ, true);
  } else if (room.sizeSquareMeters >= 30) {
    const x = left + 0.85;
    armchair(x, front - 0.62, 2.3);
    roundTable(x + 0.75, front - 0.85);
    coffee(x + 0.75, 0.5, front - 0.85);
    lamp(left + 0.4, 0, bedEnd + 0.25, true);
  } else {
    roundTable(left + 0.6, front - 0.6);
    coffee(left + 0.6, 0.5, front - 0.6);
  }

  // The largest suites have a second, wider lounge in the middle
  if (room.sizeSquareMeters >= 100) {
    const x = W * 0.02;
    const z = front - 2.1;
    add(box(3.9, 0.015, 3, x, 0.012, z), [linen, linen, rugMaterial, linen, linen, linen]);
    for (const side of [-1, 1])
      add(merge([soft(2.5, 0.24, 0.82, x, 0.32, z + side * 1.15, 0.08), soft(2.5, 0.42, 0.18, x, 0.52, z + side * 1.52, 0.08), soft(0.16, 0.4, 0.82, x - 1.25, 0.42, z + side * 1.15, 0.07), soft(0.16, 0.4, 0.82, x + 1.25, 0.42, z + side * 1.15, 0.07)]), side > 0 ? pine : matte('#c8b89b'));
    add(merge([soft(1.3, 0.05, 0.6, x, 0.38, z, 0.02), box(0.06, 0.36, 0.45, x - 0.5, 0.18, z), box(0.06, 0.36, 0.45, x + 0.5, 0.18, z)]), wood);
    coffee(x - 0.3, 0.41, z);
    lamp(x + 1.75, 0, z - 1.2, true);
  }

  // ---- Desk or dining table on the right --------------------------------------------------
  const deskZ = Math.max(back + bathDepth + 0.75, front - 1.3);
  if (big) {
    const x = right - 1.55;
    const z = (back + bathDepth + front) / 2 + 0.1;
    add(merge([soft(1.9, 0.05, 0.95, x, 0.74, z, 0.02), box(0.08, 0.72, 0.6, x - 0.7, 0.36, z), box(0.08, 0.72, 0.6, x + 0.7, 0.36, z)]), wood);
    for (const dx of [-0.48, 0.48]) for (const side of [-1, 1]) armchair(x + dx, z + side * 0.72, side > 0 ? Math.PI : 0, matte('#c8b89b'));
    add(new THREE.SphereGeometry(0.16, 20, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(x, 0.93, z), clay);
    // A lamp over the table
    add(new THREE.CylinderGeometry(0.008, 0.008, 1.1, 6).translate(x, 2.45, z), brass, false);
    add(new THREE.CylinderGeometry(0.1, 0.3, 0.2, 28, 1, true).translate(x, 1.85, z), shade, false);
    const bulb = new THREE.PointLight('#ffb765', 1, 6, 1.6);
    bulb.position.set(x, 1.75, z);
    bulbs.push(bulb);
    scene.add(bulb);
  } else {
    const x = right - 0.36;
    add(merge([soft(0.6, 0.045, 1.3, x, 0.74, deskZ, 0.02), box(0.5, 0.72, 0.04, x, 0.36, deskZ - 0.6), box(0.5, 0.72, 0.04, x, 0.36, deskZ + 0.6)]), wood);
    armchair(x - 0.72, deskZ, Math.PI / 2, matte('#c8b89b'));
    lamp(x + 0.1, 0.76, deskZ - 0.45, false);
  }
  plantPot(left + 0.35, back + 0.4 + 2.05, 1.05);
  if (big) plantPot(right - 0.45, front - 0.45, 1.2);

  // Second bedroom of the largest suites, behind its own low wall
  if (guestRoom) {
    const x = left + sleepWidth + 0.15;
    const space = bathLeft - x;
    if (space > 2.1) {
      add(box(0.1, low, 2.7, x, low / 2, back + 1.35), plaster);
      add(box(0.12, 0.05, 2.8, x, low + 0.02, back + 1.38), cut);
      const width = Math.min(1.6, space - 0.8);
      headboard(x + space / 2, width + 0.6);
      makeBed(width, x + space / 2);
    }
  }

  // ---- Light ---------------------------------------------------------------------------------
  const sun = new THREE.DirectionalLight('#ffffff', 2);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  const reach = Math.max(W, D) * 0.85;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 60 });
  sun.shadow.normalBias = 0.03;
  const ambient = new THREE.HemisphereLight('#ffffff', '#ffffff', 1);
  scene.add(sun, ambient);

  const applySky = (name: SkyName) => {
    const sky = SKIES[name];
    const dark = name === 'night' || name === 'evening';
    scene.background = new THREE.Color(name === 'night' ? '#1a2540' : name === 'evening' ? '#3a3f5e' : '#dfe8e6');
    sun.color.set(sky.sun);
    sun.intensity = dark ? sky.sunPower * 0.55 : sky.sunPower;
    sun.position.set(-9, name === 'midday' ? 15 : 10, 9);
    ambient.color.set(sky.ambientSky);
    ambient.groundColor.set(dark ? '#6b5a55' : '#cfc4b4');
    ambient.intensity = dark ? 1.05 : 1.5;
    bulbs.forEach((bulb) => (bulb.intensity = dark ? 3.2 : 0.35));
    shade.emissiveIntensity = dark ? 1 : 0.25;
    viewMaterial.map?.dispose();
    viewMaterial.map = drawTexture(512, 256, (g) => {
      const air = g.createLinearGradient(0, 0, 0, 190);
      air.addColorStop(0, sky.top);
      air.addColorStop(1, sky.horizon);
      g.fillStyle = air;
      g.fillRect(0, 0, 512, 256);
      const ridges: [number, number, string, number][] = [[128, 26, '#7f978f', 1.1], [152, 20, '#5d7c6a', 2.3], [178, 12, '#456450', 4]];
      ridges.forEach(([y, size, color, offset]) => {
        g.fillStyle = dark ? new THREE.Color(color).multiplyScalar(name === 'night' ? 0.12 : 0.32).getStyle() : color;
        g.beginPath();
        g.moveTo(0, 256);
        for (let x = 0; x <= 512; x += 8) g.lineTo(x, y - size * Math.sin(x * 0.011 + offset) - size * 0.5 * Math.sin(x * 0.029 + offset * 2));
        g.lineTo(512, 256);
        g.fill();
      });
      const place = seeded(5);
      for (let i = 0; i < 40; i++) {
        const w = 12 + place() * 20;
        const h = 14 + place() * 34;
        const x = place() * 512;
        g.fillStyle = dark ? '#262b3d' : ['#e6ded1', '#d8c5b4', '#cdd3d0'][i % 3];
        g.fillRect(x, 236 - h, w, h + 20);
        if (dark) {
          g.fillStyle = '#ffca86';
          for (let k = 0; k < 5; k++) g.fillRect(x + place() * (w - 3), 238 - h + place() * h, 2, 2);
        }
      }
    });
    viewMaterial.needsUpdate = true;
  };

  // ---- Camera: turns between the two open sides -------------------------------------------------
  let angle = still ? 0.62 : 1.15;
  let wantedAngle = 0.62;
  let width = 1;
  let height = 1;
  let frameId = 0;
  let last = 0;
  let gone = false;
  const placeCamera = () => {
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const across = (W + D) * 0.78 + 0.6;
    const distance = Math.max(across / (2 * half * (width / height)), ((W + D) * 0.4 + HEIGHT * 1.05) / (2 * half)) * 1.09;
    const lift = 0.62;
    camera.position.set(Math.sin(angle) * Math.cos(lift) * distance, Math.sin(lift) * distance + 0.7, Math.cos(angle) * Math.cos(lift) * distance);
    camera.lookAt(0, 0.7, 0);
  };
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frameId = 0;
    const settled = still || Math.abs(angle - wantedAngle) < 0.001;
    angle = settled ? wantedAngle : damp(angle, wantedAngle, drag ? 12 : 3.2, dt);
    placeCamera();
    renderer.render(scene, camera);
    if (!settled) frameId = requestAnimationFrame(tick);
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
  const watcher = new ResizeObserver(() => {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    wake();
  });
  watcher.observe(container);

  let drag: { x: number; from: number } | null = null;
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

  applySky(options.sky);
  requestAnimationFrame(() => !gone && onReady());

  return {
    setSky(name) {
      applySky(name);
      wake();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(frameId);
      watcher.disconnect();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      disposeScene(scene);
      renderer.dispose();
      canvas.remove();
    }
  };
};
