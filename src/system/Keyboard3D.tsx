import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { watchPixelRatio } from '../lib/pixelRatio';
import { LAYOUT_65 } from './Keyboard';

// The home page's keyboard, rendered in three.js: a graphite case with
// softly rounded Cherry-profile caps in the site's two-tone colourway.
// Keys go down and glow pink as they're typed or tapped. One unit (u) is one
// key pitch; the board is 16u by 5u.

type Variant = 'light' | 'dark' | 'signal';

const CAP: Record<Variant, { face: string; ink: string }> = {
  light: { face: '#eeece6', ink: '#1c1c1c' },
  dark: { face: '#3a3a40', ink: '#e2e2e4' },
  signal: { face: '#ff1aa8', ink: '#3b0024' },
};
const SIGNAL = new THREE.Color('#ff359d');
const UNDERGLOW = new THREE.Color('#a24bff');

// Cherry profile: each row has its own height, and its top tilts toward you
// on the upper rows and away on the lower ones. `slope` is rise per unit
// toward the front.
const SCULPT = [
  { h: 0.47, slope: -0.17 },
  { h: 0.41, slope: -0.08 },
  { h: 0.385, slope: 0 },
  { h: 0.4, slope: 0.07 },
  { h: 0.4, slope: 0.07 },
];
const GAP = 0.085; // between neighbouring caps
const PLATE_Y = 0.4; // where the caps sit
const CASE_H = 0.52;
const CASE_MARGIN = 0.5; // case wall around the keys
const BOARD_W = 16;
const BOARD_D = 5;
const PRESS_DEPTH = 0.2; // full travel: 4 mm on a 19 mm pitch
const LEGEND_PX = 220; // texture pixels per unit
const ATLAS_WIDTH = 2048;
const ATLAS_BLEED = 4;

type Ring = [number, number, number][]; // x, y, z

function roundedRect(w: number, d: number, r: number, seg: number, cz = 0): [number, number][] {
  const hw = w / 2;
  const hd = d / 2;
  const corners: [number, number, number][] = [
    [hw - r, hd - r, 0],
    [-(hw - r), hd - r, Math.PI / 2],
    [-(hw - r), -(hd - r), Math.PI],
    [hw - r, -(hd - r), Math.PI * 1.5],
  ];
  const points: [number, number][] = [];
  for (const [x, z, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      points.push([x + Math.cos(a) * r, cz + z + Math.sin(a) * r]);
    }
  }
  return points;
}

/** A keycap `units` wide for `row`: lofted from its footprint up to a dished, tilted top. */
function capGeometry(units: number, row: number) {
  const { h, slope } = SCULPT[row];
  const bw = units - GAP;
  const bd = 1 - GAP;
  const tw = bw - 0.27;
  const td = bd - 0.31;
  const zTop = -0.035; // the top face sits a little toward the back
  // Cylindrical dish, shallower on long keys.
  const dish = 0.034 / Math.sqrt(units);
  const topY = (x: number, z: number) =>
    h + slope * (z - zTop) - dish * (1 - Math.min(1, (x / (tw / 2)) ** 2));

  const seg = 8;
  const rings: Ring[] = [];
  const ring = (w: number, d: number, r: number, cz: number, y: (x: number, z: number) => number) =>
    rings.push(roundedRect(w, d, r, seg, cz).map(([x, z]) => [x, y(x, z), z]));

  // Generous corner radii: soft, pebble-like caps rather than a literal render.
  ring(bw, bd, 0.17, 0, () => 0);
  ring(tw + 0.08, td + 0.08, 0.24, zTop, (x, z) => topY(x, z) - 0.07);
  ring(tw, td, 0.21, zTop, topY);
  for (const s of [0.74, 0.46, 0.2]) ring(tw * s, td * s, 0.21 * s, zTop, topY);

  const positions: number[] = [];
  const uvs: number[] = [];
  const push = (x: number, y: number, z: number) => {
    positions.push(x, y, z);
    // The legend texture covers the top face; the walls take its blank edge.
    const u = THREE.MathUtils.clamp((x + tw / 2) / tw, 0, 1);
    const v = THREE.MathUtils.clamp(1 - (z - zTop + td / 2) / td, 0, 1);
    uvs.push(u, v);
  };
  rings.forEach((r) => r.forEach(([x, y, z]) => push(x, y, z)));
  push(0, topY(0, zTop), zTop);

  const n = rings[0].length;
  const index: number[] = [];
  for (let r = 0; r < rings.length - 1; r++) {
    for (let j = 0; j < n; j++) {
      const a = r * n + j;
      const a1 = r * n + ((j + 1) % n);
      const b = a + n;
      const b1 = a1 + n;
      index.push(a, b, a1, b, b1, a1);
    }
  }
  const last = (rings.length - 1) * n;
  const centre = rings.length * n;
  for (let j = 0; j < n; j++) index.push(last + j, centre, last + ((j + 1) % n));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, tw, td };
}

type KeyPlacement = {
  spec: { id: string; legend: string; shift?: string; align?: 'corner' | 'center'; variant?: Variant; units?: number };
  variant: Variant;
  units: number;
  row: number;
  x: number;
  z: number;
  keyIndex: number;
  geometry: THREE.BufferGeometry;
  tw: number;
  td: number;
  cellX: number;
  cellY: number;
  cellW: number;
  cellH: number;
};

/** Packs every cap's legend onto one canvas texture atlas with a face-color bleed margin. */
function buildLegendAtlas(placements: KeyPlacement[], anisotropy: number) {
  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;
  for (const item of placements) {
    const cellW = Math.round(item.tw * LEGEND_PX);
    const cellH = Math.round(item.td * LEGEND_PX);
    const slotW = cellW + ATLAS_BLEED * 2;
    const slotH = cellH + ATLAS_BLEED * 2;
    if (cursorX + slotW > ATLAS_WIDTH) {
      cursorX = 0;
      cursorY += rowHeight;
      rowHeight = 0;
    }
    item.cellX = cursorX + ATLAS_BLEED;
    item.cellY = cursorY + ATLAS_BLEED;
    item.cellW = cellW;
    item.cellH = cellH;
    cursorX += slotW;
    if (slotH > rowHeight) rowHeight = slotH;
  }

  const atlasHeight = Math.max(64, Math.ceil((cursorY + rowHeight) / 64) * 64);
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = atlasHeight;
  const ctx = canvas.getContext('2d')!;
  const pad = 0.12 * LEGEND_PX;
  const font = (weight: number, size: number) =>
    `${weight} ${Math.round(size * LEGEND_PX)}px Inter, "Helvetica Neue", Arial, sans-serif`;

  for (const item of placements) {
    const { face, ink } = CAP[item.variant];
    const { cellX, cellY, cellW, cellH, spec } = item;
    ctx.fillStyle = face;
    ctx.fillRect(cellX - ATLAS_BLEED, cellY - ATLAS_BLEED, cellW + ATLAS_BLEED * 2, cellH + ATLAS_BLEED * 2);
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    if (spec.shift) {
      ctx.font = font(600, 0.2);
      ctx.fillText(spec.shift, cellX + pad, cellY + pad);
      ctx.fillText(spec.legend, cellX + pad, cellY + pad + 0.21 * LEGEND_PX);
    } else if (spec.align === 'center') {
      ctx.font = font(600, 0.3);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.legend, cellX + cellW / 2, cellY + cellH / 2);
    } else if (spec.legend.length > 1) {
      ctx.font = font(600, 0.16);
      ctx.fillText(spec.legend, cellX + pad, cellY + pad, cellW - 2 * pad);
    } else if (spec.legend) {
      ctx.font = font(700, 0.34);
      ctx.fillText(spec.legend, cellX + pad, cellY + pad);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return { texture, atlasWidth: ATLAS_WIDTH, atlasHeight };
}

/** Merges a batch of keycaps into one BufferGeometry with atlas UVs and per-vertex key index. */
function mergeKeyBatch(items: KeyPlacement[], atlasWidth: number, atlasHeight: number) {
  let vertexTotal = 0;
  let indexTotal = 0;
  for (const item of items) {
    vertexTotal += item.geometry.getAttribute('position').count;
    indexTotal += item.geometry.getIndex()!.count;
  }

  const positions = new Float32Array(vertexTotal * 3);
  const normals = new Float32Array(vertexTotal * 3);
  const uvs = new Float32Array(vertexTotal * 2);
  const keyIndices = new Float32Array(vertexTotal);
  const indices = new Uint32Array(indexTotal);

  let vCursor = 0;
  let iCursor = 0;
  for (const item of items) {
    const pos = item.geometry.getAttribute('position');
    const norm = item.geometry.getAttribute('normal');
    const uv = item.geometry.getAttribute('uv');
    const idx = item.geometry.getIndex()!;
    const u0 = item.cellX / atlasWidth;
    const uSpan = item.cellW / atlasWidth;
    const v0 = 1 - (item.cellY + item.cellH) / atlasHeight;
    const vSpan = item.cellH / atlasHeight;

    for (let i = 0; i < pos.count; i++) {
      const v3 = (vCursor + i) * 3;
      const v2 = (vCursor + i) * 2;
      positions[v3] = pos.getX(i) + item.x;
      positions[v3 + 1] = pos.getY(i) + PLATE_Y;
      positions[v3 + 2] = pos.getZ(i) + item.z;
      normals[v3] = norm.getX(i);
      normals[v3 + 1] = norm.getY(i);
      normals[v3 + 2] = norm.getZ(i);
      uvs[v2] = u0 + uv.getX(i) * uSpan;
      uvs[v2 + 1] = v0 + uv.getY(i) * vSpan;
      keyIndices[vCursor + i] = item.keyIndex;
    }
    for (let i = 0; i < idx.count; i++) {
      indices[iCursor + i] = idx.getX(i) + vCursor;
    }
    vCursor += pos.count;
    iCursor += idx.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('aKeyIndex', new THREE.BufferAttribute(keyIndices, 1));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

function createKeyBatchMaterial(
  atlas: THREE.CanvasTexture,
  roughness: number,
  keyState: THREE.Vector2[],
  keyCount: number,
) {
  const material = new THREE.MeshStandardMaterial({
    map: atlas,
    roughness,
    metalness: 0,
    emissive: SIGNAL,
    emissiveIntensity: 1,
  });
  material.customProgramCacheKey = () => `keycap-batch-${keyCount}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uKeyState = { value: keyState };
    shader.vertexShader =
      `attribute float aKeyIndex;\nuniform vec2 uKeyState[${keyCount}];\nvarying float vKeyGlow;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 keyState = uKeyState[int(aKeyIndex + 0.5)];
        transformed.y -= keyState.x * ${PRESS_DEPTH.toFixed(4)};
        vKeyGlow = keyState.y;`,
      );
    shader.fragmentShader =
      `varying float vKeyGlow;\n` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance = emissive * (vKeyGlow * 0.85);`,
      );
  };
  return material;
}

function roundedShape(w: number, d: number, r: number, path: THREE.Path = new THREE.Shape()) {
  const x = -w / 2;
  const y = -d / 2;
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + d - r);
  path.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  path.lineTo(x + r, y + d);
  path.quadraticCurveTo(x, y + d, x, y + d - r);
  path.lineTo(x, y + r);
  path.quadraticCurveTo(x, y, x + r, y);
  return path;
}

type KeyMesh = {
  id: string;
  mesh?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  depth: number;
  glow: number;
};

type Disposable = { dispose: () => void };

function buildScene(renderer: THREE.WebGLRenderer, disposables: Disposable[]) {
  const own = <T extends Disposable>(thing: T) => (disposables.push(thing), thing);
  const scene = new THREE.Scene();
  const pmrem = own(new THREE.PMREMGenerator(renderer));
  const room = new RoomEnvironment();
  try {
    scene.environment = own(pmrem.fromScene(room, 0.04)).texture;
  } finally {
    room.dispose();
  }
  scene.environmentIntensity = 0.32;

  const board = new THREE.Group();
  scene.add(board);

  // Case: a bevelled graphite frame around the plate.
  const outerW = BOARD_W + CASE_MARGIN * 2;
  const outerD = BOARD_D + CASE_MARGIN * 2;
  const frame = roundedShape(outerW, outerD, 0.8) as THREE.Shape;
  frame.holes.push(roundedShape(BOARD_W + 0.2, BOARD_D + 0.2, 0.35, new THREE.Path()));
  const caseGeometry = own(
    new THREE.ExtrudeGeometry(frame, { depth: CASE_H, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 5, curveSegments: 12 }),
  );
  caseGeometry.rotateX(-Math.PI / 2);
  const caseMaterial = own(
    new THREE.MeshPhysicalMaterial({ color: '#232327', metalness: 0.72, roughness: 0.34, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
  );
  const caseMesh = new THREE.Mesh(caseGeometry, caseMaterial);
  caseMesh.castShadow = true;
  caseMesh.receiveShadow = true;
  board.add(caseMesh);

  const plate = new THREE.Mesh(
    own(new THREE.BoxGeometry(BOARD_W + 0.3, PLATE_Y, BOARD_D + 0.3)),
    own(new THREE.MeshStandardMaterial({ color: '#0d0d10', metalness: 0.4, roughness: 0.7 })),
  );
  plate.position.y = PLATE_Y / 2;
  plate.receiveShadow = true;
  board.add(plate);

  // A status LED on the top-right of the case, lit while someone types.
  const ledMaterial = own(new THREE.MeshStandardMaterial({ color: '#1a1a1d', emissive: SIGNAL, emissiveIntensity: 0, roughness: 0.3 }));
  const led = new THREE.Mesh(own(new THREE.SphereGeometry(0.065, 16, 12)), ledMaterial);
  led.position.set(outerW / 2 - 0.42, CASE_H + 0.05, -outerD / 2 + 0.25);
  board.add(led);

  // Caps: merged into two draw calls (standard & signal roughness) sharing one legend atlas.
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const geometries = new Map<string, ReturnType<typeof capGeometry>>();
  const placements: KeyPlacement[] = [];
  const keys: KeyMesh[] = [];
  LAYOUT_65.forEach((row, r) => {
    let x = -BOARD_W / 2;
    row.forEach((spec) => {
      const units = spec.units ?? 1;
      const cacheKey = `${units}|${r}`;
      if (!geometries.has(cacheKey)) {
        geometries.set(cacheKey, capGeometry(units, r));
      }
      const { geometry, tw, td } = geometries.get(cacheKey)!;
      const variant: Variant = spec.variant ?? 'light';
      placements.push({
        spec,
        variant,
        units,
        row: r,
        x: x + units / 2,
        z: r - (BOARD_D - 1) / 2,
        keyIndex: keys.length,
        geometry,
        tw,
        td,
        cellX: 0,
        cellY: 0,
        cellW: 0,
        cellH: 0,
      });
      keys.push({ id: spec.id, depth: 0, glow: 0 });
      x += units;
    });
  });

  const { texture: atlas, atlasWidth, atlasHeight } = buildLegendAtlas(placements, anisotropy);
  own(atlas);
  const keyState = Array.from({ length: keys.length }, () => new THREE.Vector2(0, 0));
  const pickMeshes: THREE.Mesh[] = [];

  for (const [items, roughness] of [
    [placements.filter((p) => p.variant !== 'signal'), 0.58],
    [placements.filter((p) => p.variant === 'signal'), 0.48],
  ] as const) {
    if (!items.length) continue;
    const geometry = own(mergeKeyBatch(items, atlasWidth, atlasHeight));
    const material = own(createKeyBatchMaterial(atlas, roughness, keyState, keys.length));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    board.add(mesh);
    pickMeshes.push(mesh);
  }
  for (const cached of geometries.values()) cached.geometry.dispose();

  // Soft key light from the upper left, cool fill and violet underglow.
  const key = own(new THREE.DirectionalLight('#ffffff', 1.6));
  key.position.set(-6, 13, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -11;
  key.shadow.camera.right = 11;
  key.shadow.camera.top = 7;
  key.shadow.camera.bottom = -7;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 4;
  // Mount the key light on the board so idle floating reuses the baked shadow map.
  board.add(key, key.target);
  const fill = own(new THREE.DirectionalLight('#c9d4ff', 0.35));
  fill.position.set(8, 5, 6);
  scene.add(fill);
  const under = own(new THREE.PointLight(UNDERGLOW, 18, 22, 1.6));
  under.position.set(0, -2.2, 4.2);
  scene.add(under);

  return { scene, board, keys, pickMeshes, keyState, ledMaterial, under };
}

const RELEASES = ['pointerup', 'pointercancel', 'pointerleave'] as const;
const FOV = 26;
const ELEVATION = THREE.MathUtils.degToRad(58);
const BASE_YAW = THREE.MathUtils.degToRad(-2);

/**
 * Renders the board into a canvas sized by its container. Keys whose ids are
 * in `lit` go down and glow; `live` lights the status LED. If WebGL isn't
 * available it calls `onUnavailable` so the caller can show the CSS board.
 */
export default function Keyboard3D({
  lit,
  live,
  onKey,
  onUnavailable,
  className = '',
}: {
  lit: Set<string>;
  live: boolean;
  onKey?: (id: string) => void;
  onUnavailable?: () => void;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const state = useRef({ lit, live, onKey, onUnavailable });
  state.current = { lit, live, onKey, onUnavailable };

  const redraw = useRef<() => void>();
  useEffect(() => { redraw.current?.(); }, [lit, live]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    const disposables: Disposable[] = [];
    const cleanup = () => {
      redraw.current = undefined;
      listeners.abort();
      for (const resource of disposables.reverse()) resource.dispose();
      disposables.length = 0;
    };

    const start = async () => {
      // Legends are drawn into textures, so the font has to be ready first.
      await Promise.all([document.fonts.load('600 40px Inter'), document.fonts.load('700 40px Inter')]).catch(() => {});
      if (signal.aborted) return;

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' });
      if (!context) return state.current.onUnavailable?.();
      disposables.push({
        dispose() {
          if (!context.isContextLost()) context.getExtension('WEBGL_lose_context')?.loseContext();
          canvas.remove();
        },
      });
      const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true });
      disposables.push(renderer);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NeutralToneMapping;
      renderer.toneMappingExposure = 0.95;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      canvas.style.touchAction = 'pan-y pinch-zoom';
      canvas.style.display = 'block';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.setAttribute('aria-hidden', 'true');
      host.appendChild(canvas);

      const built = buildScene(renderer, disposables);
      const { scene, board, keys, ledMaterial, under, keyState } = built;
      const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
      const target = new THREE.Vector3(0, 0.3, 0.35);

      let lastW = 0;
      let lastH = 0;
      const fit = () => {
        const width = host.clientWidth;
        const height = host.clientHeight;
        if (!width || !height || (width === lastW && height === lastH)) return false;
        lastW = width;
        lastH = height;
        renderer.setSize(width, height, false);
        const aspect = width / height;
        camera.aspect = aspect;
        const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
        // Far enough back that the case fits the width with a margin, and its depth the height.
        const byWidth = ((BOARD_W + CASE_MARGIN * 2) * 0.565) / (tan * aspect);
        const byHeight = 3.1 / tan;
        const distance = Math.max(byWidth, byHeight);
        camera.position.set(0, Math.sin(ELEVATION) * distance, Math.cos(ELEVATION) * distance).add(target);
        camera.lookAt(target);
        camera.updateProjectionMatrix();
        return true;
      };
      fit();
      const resize = new ResizeObserver(() => {
        if (fit()) run();
      });
      signal.addEventListener('abort', () => resize.disconnect());
      resize.observe(host);

      const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
      const finePointer = window.matchMedia('(pointer: fine)').matches;

      // Pointer: the board leans toward it, the key under it is highlighted, and a click types it.
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2(2, 2);
      const hits: THREE.Intersection[] = [];
      const lean = { x: 0, y: 0, tx: 0, ty: 0 };
      let hovered: KeyMesh | null = null;
      let pendingHover: { x: number; y: number } | null = null;
      const pickMeshes: THREE.Object3D[] = built.pickMeshes ?? keys.flatMap((k) => (k.mesh ? [k.mesh] : []));
      const keyByMesh = new Map<THREE.Object3D, KeyMesh>(keys.flatMap((k) => (k.mesh ? [[k.mesh, k] as const] : [])));
      const pick = (clientX: number, clientY: number) => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(pointer, camera);
        hits.length = 0;
        const list = raycaster.intersectObjects(pickMeshes, false, hits) ?? hits;
        const hit = list[0];
        if (!hit) return null;
        if (hit.face && hit.object instanceof THREE.Mesh) {
          const indexAttr = hit.object.geometry.getAttribute('aKeyIndex');
          if (indexAttr) return keys[Math.round(indexAttr.getX(hit.face.a))] ?? null;
        }
        return keyByMesh.get(hit.object) ?? null;
      };
      const onMove = (event: PointerEvent) => {
        if (!state.current.onKey) {
          pendingHover = null;
          hovered = null;
          canvas.style.cursor = '';
          return;
        }
        pendingHover = { x: event.clientX, y: event.clientY };
        run();
      };
      const onLeave = () => {
        pendingHover = null;
        hovered = null;
        canvas.style.cursor = '';
        run();
      };
      // The key stays down until it's let go. A mouse types on the way down. A touch types on
      // release, because a browser scroll cancels the touch instead of releasing it.
      let held: { pointerId: number; key: string; x: number; y: number } | undefined;
      const release = (event: PointerEvent) => {
        if (!held || held.pointerId !== event.pointerId) return;
        if (event.pointerType === 'touch' && event.type === 'pointerup' && !event.defaultPrevented && Math.hypot(event.clientX - held.x, event.clientY - held.y) < 12) {
          state.current.onKey?.(held.key);
        }
        held = undefined;
        run();
      };
      const onDown = (event: PointerEvent) => {
        if (!state.current.onKey || event.defaultPrevented || event.isPrimary === false || event.button !== 0) return;
        // On macOS, Control-click opens the context menu even with the primary button.
        if (event.ctrlKey && event.pointerType === 'mouse' && navigator.platform.startsWith('Mac')) return;
        const hit = pick(event.clientX, event.clientY);
        if (hit) {
          event.preventDefault();
          held = { pointerId: event.pointerId, key: hit.id, x: event.clientX, y: event.clientY };
          run();
          if (event.pointerType !== 'touch') state.current.onKey(hit.id);
        }
      };
      // Only draw while the board is on screen and the tab is visible.
      let raf = 0;
      let last = performance.now();
      let inView = false;
      let contextLost = false;
      const onWindowMove = (event: PointerEvent) => {
        if (!inView || document.hidden || motion.matches || window.innerWidth <= 0 || window.innerHeight <= 0) return;
        lean.tx = (event.clientX / window.innerWidth - 0.5) * 2;
        lean.ty = (event.clientY / window.innerHeight - 0.5) * 2;
      };
      const clearPress = () => {
        held = undefined;
        onLeave();
      };
      window.addEventListener('blur', clearPress, { signal });
      canvas.addEventListener('pointermove', onMove, { signal });
      canvas.addEventListener('pointerleave', onLeave, { signal });
      canvas.addEventListener('pointerdown', onDown, { signal });
      for (const type of RELEASES) canvas.addEventListener(type, release, { signal });
      if (finePointer) window.addEventListener('pointermove', onWindowMove, { signal });

      const tick = (now: number) => {
        raf = 0;
        if (contextLost || !inView || document.hidden) return;
        const reduceMotion = motion.matches;
        if (!reduceMotion) raf = requestAnimationFrame(tick);
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        const ease = (rate: number) => (reduceMotion ? 1 : 1 - Math.exp(-dt * rate));
        const easeLean = ease(3);
        const easeDepthDown = ease(60);
        const easeDepthUp = ease(26);
        const easeGlowDown = ease(40);
        const easeGlowUp = ease(8);
        const { lit: litKeys, live: isLive } = state.current;

        if (pendingHover) {
          const { x, y } = pendingHover;
          pendingHover = null;
          hovered = state.current.onKey ? pick(x, y) : null;
          canvas.style.cursor = hovered ? 'pointer' : '';
        }

        if (reduceMotion) lean.tx = lean.ty = 0;
        lean.x += (lean.tx - lean.x) * easeLean;
        lean.y += (lean.ty - lean.y) * easeLean;
        board.rotation.y = BASE_YAW + lean.x * 0.07;
        board.rotation.x = lean.y * 0.035;
        board.position.y = reduceMotion ? 0 : Math.sin((now / 1000) * ((Math.PI * 2) / 6)) * 0.14;

        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          const down = litKeys.has(k.id) || held?.key === k.id;
          k.depth += ((down ? 1 : 0) - k.depth) * (down ? easeDepthDown : easeDepthUp);
          k.glow += ((down ? 1 : k === hovered ? 0.38 : 0) - k.glow) * (down ? easeGlowDown : easeGlowUp);
          if (keyState) {
            keyState[i].set(k.depth, k.glow);
          } else if (k.mesh) {
            k.mesh.position.y = PLATE_Y - k.depth * PRESS_DEPTH;
            k.mesh.material.emissiveIntensity = k.glow * 0.85;
          }
        }

        const liveness = isLive ? 1 : 0;
        under.intensity += (16 + liveness * 14 - under.intensity) * ease(4);
        ledMaterial.emissiveIntensity += (liveness * 2.5 - ledMaterial.emissiveIntensity) * ease(10);

        renderer.render(scene, camera);
      };
      const run = () => {
        if (raf || signal.aborted || !inView || contextLost || document.hidden) return;
        last = performance.now();
        raf = requestAnimationFrame(tick);
      };
      const stop = () => {
        cancelAnimationFrame(raf);
        raf = 0;
      };
      const syncLoop = () => {
        if (inView && !document.hidden && !contextLost) {
          run();
        } else {
          stop();
        }
      };
      const onContextLost = (event: Event) => {
        event.preventDefault();
        contextLost = true;
        stop();
        state.current.onUnavailable?.();
      };
      redraw.current = run;
      const unwatch = watchPixelRatio((ratio) => {
        renderer.setPixelRatio(ratio);
        run();
      });
      signal.addEventListener('abort', unwatch);
      motion.addEventListener('change', run, { signal });
      canvas.addEventListener('webglcontextlost', onContextLost, { signal });
      document.addEventListener('visibilitychange', syncLoop, { signal });
      const visibility = new IntersectionObserver((entries) => {
        inView = entries[entries.length - 1].isIntersecting;
        syncLoop();
      });
      signal.addEventListener('abort', () => {
        stop();
        visibility.disconnect();
      });
      visibility.observe(host);
    };

    void start().catch(() => {
      cleanup();
      state.current.onUnavailable?.();
    });
    return cleanup;
  }, []);

  return <div ref={hostRef} className={className} />;
}
