/**
 * 3D previews of the Cosmetics for the menu: each one modelled as it shows in
 * the Booth or the Venue (a glowing trim on the table's edge, striped tape,
 * a pair of headphones, a tinted mirror ball, a burst of confetti) and drawn
 * once, from a three-quarter view, into a small image.
 *
 * One off-screen renderer draws them all and is then thrown away, so the menu
 * never holds a WebGL context per Cosmetic (browsers allow only a handful).
 * Without WebGL there are no previews, and the menu keeps its flat swatches.
 */
import type { CosmeticLook } from '@dj-experience/game';
import {
  AmbientLight,
  BoxGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
} from 'three';

/** The preview images' size, in CSS pixels; they're drawn at twice that for sharp screens. */
export const PREVIEW_SIZE = { width: 112, height: 84 } as const;

const TABLE = '#1b1c22';

/** A slab of the Booth's table, for the trims and tapes to sit on. */
function table(group: Group): void {
  const top = new Mesh(new BoxGeometry(1.6, 0.08, 0.7), new MeshStandardMaterial({ color: TABLE, roughness: 0.7 }));
  top.position.set(0, -0.04, -0.3);
  const front = new Mesh(new BoxGeometry(1.6, 0.5, 0.06), new MeshStandardMaterial({ color: '#14151a', roughness: 0.8 }));
  front.position.set(0, -0.29, 0.03);
  group.add(top, front);
}

/** Builds the model of a Cosmetic's look, centred on the origin, about a metre across. */
export function previewModel(look: CosmeticLook): Group {
  const group = new Group();
  switch (look.kind) {
    case 'boothTrim': {
      table(group);
      const strip = new Mesh(new BoxGeometry(1.6, 0.035, 0.02), new MeshBasicMaterial({ color: look.colour, toneMapped: false }));
      strip.position.set(0, -0.1, 0.07);
      const glow = new Mesh(new PlaneGeometry(1.7, 0.22), new MeshBasicMaterial({ color: look.colour, transparent: true, opacity: 0.28, depthWrite: false }));
      glow.position.set(0, -0.1, 0.075);
      group.add(strip, glow);
      break;
    }
    case 'boothTape': {
      table(group);
      const stripes = 14;
      for (let index = 0; index < stripes; index += 1) {
        const stripe = new Mesh(new BoxGeometry(1.6 / stripes, 0.12, 0.012), new MeshStandardMaterial({ color: look.colours[index % 2]!, roughness: 0.5 }));
        stripe.position.set(-0.8 + (index + 0.5) * (1.6 / stripes), -0.12, 0.066);
        group.add(stripe);
      }
      break;
    }
    case 'headphones': {
      const material = new MeshPhongMaterial({ color: look.colour, shininess: 70, specular: '#555555' });
      const band = new Mesh(new TorusGeometry(0.32, 0.035, 12, 40, Math.PI), material);
      band.position.y = 0.05;
      const cushion = new MeshStandardMaterial({ color: '#1a1a1e', roughness: 0.9 });
      for (const side of [-1, 1]) {
        const cup = new Mesh(new CylinderGeometry(0.13, 0.13, 0.09, 28), material);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(side * 0.32, -0.02, 0);
        const pad = new Mesh(new CylinderGeometry(0.11, 0.11, 0.04, 28), cushion);
        pad.rotation.z = Math.PI / 2;
        pad.position.set(side * 0.26, -0.02, 0);
        group.add(cup, pad);
      }
      group.add(band);
      group.rotation.y = -0.5;
      break;
    }
    case 'mirrorBall': {
      const ball = new Mesh(new IcosahedronGeometry(0.36, 2), new MeshPhongMaterial({ color: look.colour ?? '#d8dce8', shininess: 120, specular: '#ffffff', flatShading: true }));
      const cord = new Mesh(new CylinderGeometry(0.008, 0.008, 0.5, 6), new MeshStandardMaterial({ color: '#888888' }));
      cord.position.y = 0.6;
      group.add(ball, cord);
      break;
    }
    case 'confetti': {
      // A fixed scatter, so every preview is the same.
      let seed = 7;
      const next = () => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed / 2_147_483_648;
      };
      const piece = new PlaneGeometry(0.07, 0.04);
      for (let index = 0; index < 90; index += 1) {
        const flake = new Mesh(piece, new MeshBasicMaterial({ color: look.colours[index % look.colours.length]!, side: DoubleSide }));
        flake.position.set((next() - 0.5) * 1.5, (next() - 0.5) * 1.1, (next() - 0.5) * 0.8);
        flake.rotation.set(next() * Math.PI, next() * Math.PI, next() * Math.PI);
        group.add(flake);
      }
      break;
    }
  }
  return group;
}

/** Frees every geometry and material in a model. */
function dispose(group: Group): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  group.traverse((object) => {
    if (object instanceof Mesh) {
      geometries.add(object.geometry as BufferGeometry);
      materials.add(object.material as Material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

/** Where the preview camera stands for each kind: a three-quarter view from above the front. */
const VIEWS: Record<CosmeticLook['kind'], { position: [number, number, number]; target: [number, number, number] }> = {
  boothTrim: { position: [0.9, 0.55, 1.3], target: [0, -0.15, -0.05] },
  boothTape: { position: [0.9, 0.55, 1.3], target: [0, -0.15, -0.05] },
  headphones: { position: [0.5, 0.55, 1.05], target: [0, 0, 0] },
  mirrorBall: { position: [0.45, 0.3, 1.05], target: [0, 0.08, 0] },
  confetti: { position: [0, 0.2, 1.6], target: [0, 0, 0] },
};

const cache = new Map<string, string>();
const key = (look: CosmeticLook) => JSON.stringify(look);

/** A preview already drawn for a look, if any. */
export function cachedPreview(look: CosmeticLook): string | null {
  return cache.get(key(look)) ?? null;
}

/**
 * Draws a preview image (a data URL) for each look not drawn yet, with one
 * renderer thrown away afterwards. Returns the previews by look, or an empty
 * map if this browser has no WebGL.
 */
export function drawPreviews(looks: readonly CosmeticLook[]): Map<string, string> {
  const missing = looks.filter((look) => !cache.has(key(look)));
  if (missing.length > 0 && typeof document !== 'undefined') {
    let renderer: WebGLRenderer | null = null;
    try {
      const canvas = document.createElement('canvas');
      renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(2);
      renderer.setSize(PREVIEW_SIZE.width, PREVIEW_SIZE.height, false);
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.setClearColor(0x000000, 0);
      const camera = new PerspectiveCamera(38, PREVIEW_SIZE.width / PREVIEW_SIZE.height, 0.05, 20);
      for (const look of missing) {
        const scene = new Scene();
        scene.add(new AmbientLight('#ffffff', 0.7));
        const sun = new DirectionalLight('#ffffff', 2.2);
        sun.position.set(1.5, 2.5, 2);
        scene.add(sun);
        // Coloured lights catch a mirror ball's facets as a club's would.
        const pink = new PointLight('#ff4fd8', 6, 6);
        pink.position.set(-1.4, 0.6, 1);
        const blue = new PointLight('#4ea8ff', 6, 6);
        blue.position.set(1.4, -0.4, 1);
        scene.add(pink, blue);
        const model = previewModel(look);
        scene.add(model);
        const view = VIEWS[look.kind];
        camera.position.set(...view.position);
        camera.lookAt(...view.target);
        renderer.render(scene, camera);
        cache.set(key(look), canvas.toDataURL('image/png'));
        dispose(model);
      }
    } catch {
      // No WebGL here: the menu keeps its swatches.
    } finally {
      renderer?.dispose();
      renderer?.forceContextLoss();
    }
  }
  return new Map(looks.flatMap((look) => (cache.has(key(look)) ? [[key(look), cache.get(key(look))!] as const] : [])));
}

/** The key a look's preview is stored under. */
export const previewKey = key;
