import { useMemo, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';

/**
 * The Kettle's existing idle hover cue, shared with the four kitchen props.
 *
 * Only the outer placement group's scale is touched, and only while the
 * object is in its idle kitchen state. During presentation the GSAP rig owns
 * that transform, so hover feedback cannot overwrite entry/return animation.
 * The nested hover-pivot group remains free for horizontal inspection yaw.
 */
const HOVER_SCALE_MULTIPLIER = 1.03;
const HOVER_ENTER_LERP = 0.12;
const HOVER_LEAVE_LERP = 0.1;

interface IdleHoverScaleOptions {
  groupRef: RefObject<THREE.Group>;
  enabled: boolean;
  baseScale?: number;
}

export function useIdleHoverScale({
  groupRef,
  enabled,
  baseScale = 1,
}: IdleHoverScaleOptions) {
  const [hovered, setHovered] = useState(false);
  const targetScale = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const group = groupRef.current;
    if (!group || !enabled) return;

    targetScale.setScalar(baseScale * (hovered ? HOVER_SCALE_MULTIPLIER : 1));
    group.scale.lerp(targetScale, hovered ? HOVER_ENTER_LERP : HOVER_LEAVE_LERP);
  });

  return setHovered;
}
