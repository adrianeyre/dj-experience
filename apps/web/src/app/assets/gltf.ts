/**
 * The glTF loading code, in its own chunk: the Booth fetches it alongside
 * the asset manifest, so the loaders don't add to the Booth's own download.
 */
import { Mesh, type Material, type MeshStandardMaterial, type Object3D, type WebGLRenderer } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { GEAR_ENVIRONMENT_INTENSITY, gearEnvironment } from '../booth3d/parts.ts';

/** Where the KTX2 transcoder is served from (see `scripts/basis-transcoder.ts`). */
export const TRANSCODER_PATH = '/basis/';

let loader: GLTFLoader | null = null;

/** One loader for every asset: Meshopt geometry and KTX2 textures, from another origin. */
export function gltfLoader(renderer: WebGLRenderer): GLTFLoader {
  if (!loader) {
    const ktx2 = new KTX2Loader().setTranscoderPath(TRANSCODER_PATH).detectSupport(renderer);
    loader = new GLTFLoader().setCrossOrigin('anonymous').setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

/** Lets an asset's materials reflect the same studio environment as the parametric gear. */
export function addReflections(root: Object3D, renderer: WebGLRenderer): void {
  const map = gearEnvironment(renderer);
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    for (const material of [object.material].flat() as Material[]) {
      if (!('envMapIntensity' in material)) continue;
      const standard = material as MeshStandardMaterial;
      standard.envMap = map;
      standard.envMapIntensity = GEAR_ENVIRONMENT_INTENSITY;
    }
  });
}
