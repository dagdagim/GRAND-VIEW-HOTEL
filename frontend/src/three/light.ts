import * as THREE from 'three';
import models from './models.json';

/**
 * Shared by the hotel and the rooms. Their light was calculated beforehand in Blender (scripts/3d) and is stored in
 * pictures, so a phone only has to show it. See scripts/3d/pack.mjs for the files.
 */

/** Phones get pictures of half the size */
export const small = () => Math.min(window.innerWidth, window.innerHeight) < 700;

export interface Shape {
  name: string;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  light: Float32Array;
  /** Number of the material of every corner, and the names of the materials */
  material: Uint8Array;
  materials: string[];
  index: Uint32Array;
}

interface Squeezed {
  at: number;
  low: number[];
  step: number[];
}

/** Reads what `steps` in pack.mjs wrote: every number is the step from the one before, in three bytes that lie apart */
const sumSteps = (bytes: Uint8Array, axes: number, use: (index: number, value: number) => void) => {
  const count = bytes.length / 3 / axes;
  for (let axis = 0; axis < axes; axis++) {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const folded = bytes[axis * count + i] | (bytes[(axes + axis) * count + i] << 8) | (bytes[(2 * axes + axis) * count + i] << 16);
      value += (folded >>> 1) ^ -(folded & 1);
      use(i * axes + axis, value);
    }
  }
};

export const loadShapes = async (name: string): Promise<Record<string, Shape>> => {
  const response = await fetch(`/models/${(models.shapes as Record<string, string>)[name]}`);
  if (!response.ok || !response.body) throw new Error(`No shapes for ${name}`);
  const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const length = new DataView(data).getUint32(0, true);
  const { materials, objects } = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
  const start = 4 + Math.ceil(length / 4) * 4;
  const shapes: Record<string, Shape> = {};
  for (const o of objects) {
    const open = ({ at, low, step }: Squeezed) => {
      const axes = low.length;
      const values = new Float32Array(o.corners * axes);
      sumSteps(new Uint8Array(data, start + at, o.corners * axes * 3), axes, (i, value) => (values[i] = low[i % axes] + value * step[i % axes]));
      return values;
    };
    const index = new Uint32Array(o.count);
    sumSteps(new Uint8Array(data, start + o.index, o.count * 3), 1, (i, value) => (index[i] = value));
    shapes[o.name] = {
      name: o.name,
      materials,
      position: open(o.position),
      uv: o.uv ? open(o.uv) : new Float32Array(),
      light: open(o.light),
      normal: o.normal === undefined ? new Float32Array() : Float32Array.from(new Int8Array(data, start + o.normal, o.corners * 3), (v) => v / 127),
      material: new Uint8Array(data, start + o.material, o.corners),
      index
    };
  }
  return shapes;
};

export const loadPicture = async (name: string, { color = true, repeat = false } = {}) => {
  const files = (models.pictures as Record<string, string[]>)[name];
  const image = new Image();
  image.src = `/models/${files[small() ? files.length - 1 : 0]}`;
  await image.decode();
  const texture = new THREE.Texture(image);
  texture.flipY = false; // the files are stored upside down already
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 4;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
};

/** The film curve of the pictures, the same as in scripts/3d/common.py: AgX with more contrast and whiter whites */
export const FILM = /* glsl */ `
const mat3 INTO = mat3(0.856627153, 0.137318973, 0.111898213, 0.095121241, 0.761241991, 0.076799419, 0.048251606, 0.101439036, 0.811302368);
const mat3 BACK = mat3(1.127100582, -0.141329763, -0.141329763, -0.110606643, 1.157823702, -0.110606643, -0.016493939, -0.016493939, 1.251936407);
const mat3 WIDE = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956);
const mat3 NARROW = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
vec3 film(vec3 c) {
  c = max(INTO * (WIDE * c), 1e-10);
  c = clamp((log2(c) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = c * c;
  vec3 x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232;
  c = pow(max(c, 0.0), vec3(1.5));
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(grey + (c - grey) * 1.18, 0.0);
  c = max(NARROW * pow(max(BACK * c, 0.0), vec3(2.2)), 0.0) * 1.4;
  return c / pow(1.0 + c * c * c * c * c, vec3(0.2));
}
vec2 around(vec3 d) { return vec2(0.5 + atan(d.x, -d.z) / 6.2831853, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.1415927); }
`;
