import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { pointCloudConfig } from '../config/pointCloudConfig';

/**
 * The result of loading the coloured kitchen point cloud.
 */
export interface LoadedPointCloud {
  /** The geometry, with `position` and `color` attributes attached. */
  geometry: THREE.BufferGeometry;
  /** Number of points actually loaded. */
  pointCount: number;
  /** Time taken to fetch and parse the file, in milliseconds. */
  loadTimeMs: number;
}

/**
 * Loads the coloured PLY point cloud.
 *
 * The PLY stores per-point colour as unsigned bytes that came straight
 * out of the source JPG albedo maps — that is, sRGB-encoded values.
 * Three.js expects linear vertex colours. Installed r169 PLYLoader reads
 * red/green/blue and converts sRGB to linear Float32 values itself.
 * The Float32 guard below preserves those values without double conversion;
 * the byte fallback exists for loaders supplying an integer attribute.
 */
export function usePointCloud(
  url: string = pointCloudConfig.plyUrl
): {
  pointCloud: LoadedPointCloud | null;
  loading: boolean;
  error: string | null;
} {
  const [pointCloud, setPointCloud] = useState<LoadedPointCloud | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Each effect invocation owns its cancellation flag, including StrictMode
    // setup/cleanup/setup; a new load cannot reactivate a stale callback.
    let cancelled = false;
    setLoading(true);
    setError(null);

    const loader = new PLYLoader();
    const startedAt = performance.now();

    loader.load(
      url,
      (geometry) => {
        if (cancelled) {
          geometry.dispose();
          return;
        }

        const position = geometry.getAttribute('position');
        const color = geometry.getAttribute('color');

        if (!position) {
          geometry.dispose();
          setError(
            `The point cloud at ${url} has no position attribute — it is not a usable PLY point cloud.`
          );
          setLoading(false);
          return;
        }

        if (!color) {
          geometry.dispose();
          setError(
            `The point cloud at ${url} has no colour attribute. The RGB values are required; no fallback colour is substituted.`
          );
          setLoading(false);
          return;
        }

        // r169 supplies linear floats; convert only an integer fallback.
        srgbToLinearInPlace(color as THREE.BufferAttribute);

        // The loader may produce a `uv` attribute that is unused here.
        geometry.deleteAttribute('uv');
        geometry.deleteAttribute('normal');

        const loadTimeMs = performance.now() - startedAt;

        setPointCloud({
          geometry,
          pointCount: position.count,
          loadTimeMs,
        });
        setLoading(false);
      },
      undefined,
      (err) => {
        if (cancelled) return;
        console.error('[usePointCloud] PLY failed to load:', url, err);
        setError(
          `Failed to load the kitchen point cloud: ${url}${
            err instanceof Error ? ` — ${err.message}` : ''
          }`
        );
        setLoading(false);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [url]);

  return { pointCloud, loading, error };
}

/**
 * Converts an sRGB-encoded byte colour attribute to linear floats,
 * in place.
 *
 * The PLY stores colour as three unsigned bytes per vertex. Three's
 * `SRGBToLinear` on a 0-255 byte would need the value scaled to 0-1
 * first, and the result has to be stored as a float attribute for the
 * shader to read it correctly.
 */
function srgbToLinearInPlace(attribute: THREE.BufferAttribute): void {
  const itemSize = attribute.itemSize;
  const count = attribute.count;

  // If the attribute already holds floats, it is very likely already
  // linear — leave it alone rather than double-converting.
  if (attribute.array instanceof Float32Array) return;

  const source = attribute.array as ArrayLike<number>;
  const target = new Float32Array(count * itemSize);

  for (let i = 0; i < count; i++) {
    for (let c = 0; c < itemSize; c++) {
      const srgb = source[i * itemSize + c] / 255;
      target[i * itemSize + c] = srgbToLinear(srgb);
    }
  }

  attribute.array = target;
  attribute.needsUpdate = true;
}

/**
 * The exact sRGB → linear transfer function (IEC 61966-2-1).
 */
function srgbToLinear(channel: number): number {
  return channel < 0.04045
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
}
