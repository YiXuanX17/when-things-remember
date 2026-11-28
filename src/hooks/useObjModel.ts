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
 * Loads an OBJ together with its MTL and every dependent texture.
 *
 * The single LoadingManager covers the MTL file, all textures created by
 * `materials.preload()`, and the OBJ file. `onReady` fires only after that
 * manager is idle, so callers never see a model before its materials exist.
 */
export function useObjModel(
  objUrl: string,
  mtlUrl: string,
  onLoaded?: (model: LoadedModel) => void,
  onReady?: () => void,
  onError?: (message: string) => void
): { object: THREE.Object3D | null; loading: boolean; error: string | null } {
  const [object, setObject] = useState<THREE.Object3D | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let settled = false;
    let managerDone = false;
    let loadedObject: THREE.Object3D | null = null;
    const textured: string[] = [];
    const manager = new THREE.LoadingManager();

    setLoading(true);
    setError(null);

    const fail = (message: string) => {
      if (settled || cancelled) return;
      settled = true;
      setError(message);
      setLoading(false);
      onError?.(message);
      onReady?.();
    };

    const finish = () => {
      if (!managerDone || !loadedObject || settled || cancelled) return;
      settled = true;
      setObject(loadedObject);
      setLoading(false);
      onLoaded?.({ object: loadedObject, texturedMaterials: textured });
      onReady?.();
    };

    manager.onLoad = () => {
      managerDone = true;
      finish();
    };
    manager.onError = (url) => fail(`Failed to load asset: ${url}`);

    const mtlLoader = new MTLLoader(manager);
    const objLoader = new OBJLoader(manager);

    /**
     * The MTL references its textures with relative paths, so the loader
     * resolves them against the directory the MTL lives in.
     */
    mtlLoader.setResourcePath(mtlUrl.replace(/[^/]+$/, ''));

    mtlLoader.load(
      mtlUrl,
      (materials) => {
        if (cancelled || settled) return;

        // Starts every MTL texture request on the shared manager.
        materials.preload();

        const created = (
          materials as unknown as { materials: Record<string, THREE.Material> }
        ).materials;

        Object.values(created).forEach((material) => {
          const mat = material as THREE.MeshStandardMaterial;
          if (mat.map) {
            textured.push(material.name);
            mat.map.colorSpace = THREE.SRGBColorSpace;
            mat.map.anisotropy = 8;
          }
          if (mat.normalMap) mat.normalMap.colorSpace = THREE.NoColorSpace;
          if (mat.aoMap) mat.aoMap.colorSpace = THREE.NoColorSpace;
          if (mat.roughnessMap) mat.roughnessMap.colorSpace = THREE.NoColorSpace;
          mat.needsUpdate = true;
        });

        objLoader.setMaterials(materials);
        objLoader.load(
          objUrl,
          (obj) => {
            if (cancelled || settled) return;
            loadedObject = obj;
            obj.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                const mesh = child as THREE.Mesh;
                mesh.castShadow = false;
                mesh.receiveShadow = true;
              }
            });
            finish();
          },
          undefined,
          () => fail(`Failed to load OBJ: ${objUrl}`)
        );
      },
      undefined,
      () => fail(`Failed to load MTL: ${mtlUrl}`)
    );

    return () => {
      cancelled = true;
    };
  }, [objUrl, mtlUrl, onLoaded, onReady, onError]);

  return { object, loading, error };
}
