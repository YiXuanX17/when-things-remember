import { useEffect, useRef } from 'react';
import type * as THREE from 'three';
import { BACKGROUND_LAYER, FOREGROUND_LAYER, enableLayerDeep } from './renderLayers';

/**
 * The scene's lighting rig.
 *
 * **Why this exists.** The kitchen point cloud is drawn with a custom
 * *unlit* shader — the stored photographic colours are written straight
 * to the fragment shader with no lighting response at all. That is
 * deliberate: the photogrammetry already contains its own lighting, and
 * shading it again would double-count it and shift every colour.
 *
 * The kettle, however, is a real mesh with `MeshStandardMaterial` and
 * its own albedo, normal, AO and roughness maps. A standard material
 * with **no lights in the scene renders pure black** — which is exactly
 * what the kettle looked like: a black silhouette floating in the room.
 *
 * These lights exist only for that mesh. They are placed to agree with
 * the photograph rather than to light the scene:
 *
 *   - an **ambient** fill so the kettle's shadow side is not solid black
 *   - a **hemisphere** light, warm from above and cool from the floor,
 *     which is how a room lit by a window actually reads
 *   - a **directional** key from the direction of the window
 *
 * The window in the reconstruction sits at roughly x ≈ −0.5, high up
 * (y ≈ −0.7) and towards the back-left (z ≈ −0.2), so the key light
 * points from that side towards the middle of the room.
 *
 * None of this touches the point cloud, which ignores lights entirely.
 */
export function KitchenLights() {
  const groupRef = useRef<THREE.Group>(null);

  // Lights must remain available to the ordinary scene and to both v2.9
  // presentation passes; Three.js applies layer tests when collecting lights.
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    [BACKGROUND_LAYER, FOREGROUND_LAYER].forEach((layer) =>
      enableLayerDeep(group, layer)
    );
  }, []);

  return (
    <group ref={groupRef}>
      {/* A gentle overall fill, matched to the warm ivory palette. */}
      <ambientLight intensity={1.35} color="#f3ead9" />

      {/* Warm from the ceiling, cooler from the floor — the bounce a
          window-lit room actually has. */}
      <hemisphereLight
        intensity={1.1}
        color="#fff6e8"
        groundColor="#b9ae9c"
        position={[0, 2, 0]}
      />

      {/* The key light, coming from the window's direction. */}
      <directionalLight
        intensity={2.1}
        color="#fff3e2"
        position={[-1.6, 2.4, -1.1]}
      />

      {/* A weak bounce from the opposite side so the kettle's far edge
          does not fall into pure shadow. */}
      <directionalLight
        intensity={0.45}
        color="#e8dfd0"
        position={[1.8, -0.6, 1.4]}
      />
    </group>
  );
}
