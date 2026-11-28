import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

export interface LoadedModel {
  object: THREE.Object3D;
  /** Names of the materials that were successfully textured. */
  texturedMaterials: string[];
}

/**
 * Loads an OBJ together with its MTL and original textures.
 *
 * The `.mtl` references its textures with relative paths (e.g.
 * `textures/abc.jpg`), so the MTL is fetched from the OBJ's own directory
 * and Three resolves the texture paths against the MTL's base URL.
 *
 * Materials are left otherwise untouched — the original maps, colour and
 * photogrammetry imperfections are preserved as authored.
 */
export function useObjModel(
  objUrl: string,
  mtlUrl: string,
  onLoaded?: (model: LoadedModel) => void
): { object: THREE.Object3D | null; loading: boolean; error: string | null } {
  const [object, setObject] = useState<THREE.Object3D | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const manager = new THREE.LoadingManager();

    setLoading(true);
    setError(null);

    const mtlLoader = new MTLLoader(manager);
    const objLoader = new OBJLoader(manager);

    /**
     * The MTL references its textures with relative paths
     * (e.g. `textures/abc.jpg`). MTLLoader only resolves those against a
     * resource path, so it is set to the directory the MTL lives in —
     * otherwise the loader treats the path as a material property.
     */
    mtlLoader.setResourcePath(mtlUrl.replace(/[^/]+$/, ''));

    mtlLoader.load(
      mtlUrl,
      (materials) => {
        if (cancelled) return;

        materials.preload();

        const textured: string[] = [];

        /**
         * `MaterialCreator` keeps the materials it built in a `materials`
         * object keyed by name. (`materialsArray` is only populated by
         * `getAsArray()`, which `preload()` does not call.)
         */
        const created = (
          materials as unknown as {
            materials: Record<string, THREE.Material>;
          }
        ).materials;

        Object.values(created).forEach((material) => {
          const mat = material as THREE.MeshStandardMaterial;
          if (mat.map) {
            textured.push(material.name);
            // Photogrammetry albedo maps are already lit; keeping them in
            // sRGB is correct for the textures shipped with this project.
            mat.map.colorSpace = THREE.SRGBColorSpace;
            mat.map.anisotropy = 8;
            mat.map.needsUpdate = true;
          }
          if (mat.normalMap) {
            mat.normalMap.colorSpace = THREE.NoColorSpace;
            mat.normalMap.needsUpdate = true;
          }
          if (mat.aoMap) {
            mat.aoMap.colorSpace = THREE.NoColorSpace;
            mat.aoMap.needsUpdate = true;
          }
          if (mat.roughnessMap) {
            mat.roughnessMap.colorSpace = THREE.NoColorSpace;
            mat.roughnessMap.needsUpdate = true;
          }
          mat.needsUpdate = true;
        });

        objLoader.setMaterials(materials);

        objLoader.load(
          objUrl,
          (obj) => {
            if (cancelled) return;

            // Ensure shadows receive properly across the merged mesh.
            obj.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                const mesh = child as THREE.Mesh;
                mesh.castShadow = false;
                mesh.receiveShadow = true;
              }
            });

            setObject(obj);
            setLoading(false);
            onLoaded?.({ object: obj, texturedMaterials: textured });
          },
          undefined,
          (err) => {
            if (cancelled) return;
            console.error('[useObjModel] OBJ failed to load:', objUrl, err);
            setError(
              `Failed to load OBJ: ${objUrl}${
                err instanceof Error ? ` — ${err.message}` : ''
              }`
            );
            setLoading(false);
          }
        );
      },
      undefined,
      (err) => {
        if (cancelled) return;
        console.error(
          '[useObjModel] MTL failed to load:',
          mtlUrl,
          err,
          err instanceof Error ? err.stack : ''
        );
        setError(
          `Failed to load MTL: ${mtlUrl}${
            err instanceof Error ? ` — ${err.message}` : ''
          }`
        );
        setLoading(false);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [objUrl, mtlUrl, onLoaded]);

  return { object, loading, error };
}
