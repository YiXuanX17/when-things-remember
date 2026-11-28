import type * as THREE from 'three';

/**
 * v2.9 render-layer split.
 *
 * Layer 0 is the ordinary full scene used by the entrance. During object
 * presentation the background composer renders only layer 1, applies the
 * existing frosted-glass shader, then layer 3 draws the audio-reactive particle
 * environment and finally layer 2 draws the selected object sharply on top.
 * DOM interface remains above the canvas as before.
 */
export const BACKGROUND_LAYER = 1;
export const FOREGROUND_LAYER = 2;
/** Audio-reactive particle field: composited after frost, before the Kettle. */
export const PARTICLE_LAYER = 3;

/** Enable a layer without disturbing the object's other layers. */
export function enableLayer(object: THREE.Object3D, layer: number): void {
  object.layers.enable(layer);
}

/** Enable the same layers on an object and all of its descendants. */
export function enableLayerDeep(
  object: THREE.Object3D,
  layer: number
): void {
  object.traverse((child) => child.layers.enable(layer));
}

/** Disable a layer on an object and all of its descendants. */
export function disableLayerDeep(
  object: THREE.Object3D,
  layer: number
): void {
  object.traverse((child) => child.layers.disable(layer));
}
