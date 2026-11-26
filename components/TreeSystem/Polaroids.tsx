import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { getRandomSpherePoint } from "../../utils/geometry";
import { TREE_CONFIG, COLORS, STATIC_PHOTO_FILES } from "../../constants";
import { useStore } from "../../store";

import { photoGesture } from "../../utils/photoGesture";

const buildPhotoUrl = (filename: string): string => {
  const base = import.meta.env.BASE_URL || "/";
  return `${base}static/photos/${encodeURIComponent(filename)}`;
};

// --- Single Polaroid Component ---
const PolaroidFrame: React.FC<{
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: number;
  delayOffset: number;
  texture: THREE.Texture | null;
  isLandscape: boolean;
}> = ({ position, rotation, scale, delayOffset, texture, isLandscape }) => {
  // Dimensions: ~ 0.8 x 1.0 units (Aspect ratio ~ 4:5)
  const width = isLandscape ? 1.0 : 0.8;
  const height = isLandscape ? 0.8 : 1.0;
  const thickness = 0.02;
  const borderTop = height * 0.05;
  const borderSide = width * 0.0625;
  const borderBottom = height * 0.25; // Classic thick bottom

  // Inner photo dimensions
  const maxWidth = width - borderSide * 2;
  const maxHeight = height - borderTop - borderBottom;
  const image = texture?.image as HTMLImageElement | undefined;
  const aspect = image ? image.width / image.height : maxWidth / maxHeight;
  const photoW = Math.min(maxWidth, maxHeight * aspect);
  const photoH = photoW / aspect;

  // Random slight sway for realism
  const groupRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.elapsedTime;

    // Wind sway effect
    const swayX = Math.sin(t * 1.5 + delayOffset) * 0.05;
    const swayZ = Math.cos(t * 1.2 + delayOffset) * 0.05;

    groupRef.current.rotation.x = rotation.x + swayX;
    groupRef.current.rotation.z = rotation.z + swayZ;

    // Add rotation.y from props (facing outwards)
    groupRef.current.rotation.y = rotation.y;
  });

  const photoOffsetY = (borderBottom - borderTop) / 2;
  if (texture) texture.colorSpace = THREE.SRGBColorSpace;

  return (
    <group ref={groupRef} position={position} scale={scale}>
      {/* The Clip/Hook (Visual detail) */}
      <mesh position={[0, height / 2 + 0.05, 0]} castShadow>
        <torusGeometry args={[0.05, 0.01, 8, 16]} />
        <meshStandardMaterial
          color={COLORS.ornamentGold}
          metalness={0.8}
          roughness={0.2}
        />
      </mesh>

      {/* White Paper Frame */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[width, height, thickness]} />
        <meshStandardMaterial
          color="#ffffff"
          roughness={0.4} // Matte paper feel
          metalness={0.0}
        />
      </mesh>

      {/* Photo Area (Placeholder for user upload) */}
      <mesh position={[0, photoOffsetY, thickness / 2]}>
        <planeGeometry args={[photoW, photoH]} />
        <meshStandardMaterial color="#000000" roughness={0.8} metalness={0.0} />
      </mesh>

      <mesh position={[0, photoOffsetY, thickness / 2 + 0.002]}>
        <planeGeometry args={[photoW, photoH]} />
        <meshBasicMaterial
          color="#ffffff"
          map={texture ?? undefined}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
};

// --- Manager Component ---
const Polaroids: React.FC = () => {
  const groupRef = useRef<THREE.Group>(null);
  const uploadedPhotoUrls = useStore((state) => state.uploadedPhotoUrls);
  const staticPhotoUrls = useMemo(
    () => STATIC_PHOTO_FILES.map(buildPhotoUrl),
    []
  );
  const photoUrls = useMemo(() => {
    return [...new Set([...staticPhotoUrls, ...uploadedPhotoUrls])];
  }, [staticPhotoUrls, uploadedPhotoUrls]);

  const count = photoUrls.length;
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const cursor = useMemo(() => new THREE.Vector2(), []);
  const confirmation = useRef(photoGesture.confirm);
  useFrame(({ camera }) => {
    const state = useStore.getState();
    photoGesture.hovered = null;
    if (state.photoFlow && state.morphProgress < 0.14 && photoGesture.active && groupRef.current) {
      groupRef.current.updateWorldMatrix(true, true);
      cursor.set(photoGesture.x, photoGesture.y);
      raycaster.setFromCamera(cursor, camera);
      let hit = raycaster.intersectObject(groupRef.current, true)[0]?.object;
      while (hit && !hit.userData.photoId) hit = hit.parent ?? undefined;
      photoGesture.hovered = hit?.userData.photoId ?? null;
    }
    if (confirmation.current === photoGesture.confirm) return;
    confirmation.current = photoGesture.confirm;
    if (state.photoFlow && state.morphProgress < 0.14) state.focusPhoto(state.focusedPhoto ? null : photoGesture.hovered);
  });

  // Generate Positions
  const items = useMemo(() => {
    if (count === 0) {
      return [];
    }
    const itemsData = [];
    const height = TREE_CONFIG.treeHeight;
    const radius = TREE_CONFIG.treeRadius;
    const chaosR = TREE_CONFIG.chaosRadius;

    // Use Stratified Sampling to ensure even distribution from top to bottom
    // We split the height into equal segments and place one polaroid in each.
    // This guarantees "average frequency" is visually consistent across the whole tree.

    for (let i = 0; i < count; i++) {
      // Vertical Position: Stratified
      // Normalizes i to 0..1 range, adds random jitter within the segment
      const segmentSize = 1.0 / count;
      const yNorm = i * segmentSize + Math.random() * segmentSize * 0.8; // 0.8 to avoid overlap at edges

      // Actual Y coordinate (-height/2 to height/2)
      // yNorm 0 is Bottom, 1 is Top.
      const yPos = yNorm * height - height / 2;

      // Radius at this height (Cone shape)
      // 1.0 at bottom, 0.0 at top
      const rAtY = (1 - yNorm) * radius;

      // Angle: Random
      const theta = Math.random() * Math.PI * 2;

      // Target Position (On surface)
      // Push slightly out (1.1x) so they hang clearly
      const tX = Math.cos(theta) * rAtY * 1.1;
      const tZ = Math.sin(theta) * rAtY * 1.1;

      const tPos = new THREE.Vector3(tX, yPos, tZ);

      // Chaos Position (Random sphere)
      const cPos = getRandomSpherePoint(chaosR);

      // Calculate rotation to face outwards
      const angle = Math.atan2(tX, tZ);
      const rotation = new THREE.Euler(
        (Math.random() - 0.5) * 0.15, // Slight random tilt X
        angle, // Face outward Y
        (Math.random() - 0.5) * 0.15 // Random dangle tilt Z
      );

      itemsData.push({
        id: photoUrls[i],
        cPos,
        tPos,
        rotation,
        // Fixed scale ~0.7 to match Gift Boxes (which are 0.6 size)
        // Polaroid frame is 0.8 x 1.0.
        // 0.8 * 0.7 = 0.56 (Width). 1.0 * 0.7 = 0.7 (Height).
        baseScale: 0.7,
        delayOffset: Math.random() * 10,
        photoUrl: photoUrls[i],
      });
    }

    // Keep image order: bottom -> top
    return itemsData;
  }, [count, photoUrls]);

  // Easing function
  const ease = (t: number) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  if (count === 0) {
    return null;
  }

  return (
    <group ref={groupRef}>
      {items.map((item) => (
        <MovingGroup key={item.id} item={item} ease={ease} />
      ))}
    </group>
  );
};

interface PhotoParticle {
  id: string;
  cPos: THREE.Vector3;
  tPos: THREE.Vector3;
  rotation: THREE.Euler;
  baseScale: number;
  delayOffset: number;
  photoUrl: string;
}

const MovingGroup: React.FC<{
  item: PhotoParticle;
  ease: (t: number) => number;
}> = ({ item, ease }) => {
  const groupRef = useRef<THREE.Group>(null);
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const flowing = useStore((state) => state.photoFlow);
  const facing = useMemo(() => new THREE.Euler(), []);
  useEffect(() => {
    let active = true;
    const loaded = new THREE.TextureLoader().load(item.photoUrl, (result) => {
      if (!active) return;
      result.colorSpace = THREE.SRGBColorSpace;
      setTexture(result);
    }, undefined, () => {
      if (active) console.warn("Unable to load photo", item.id);
    });
    return () => {
      active = false;
      loaded.dispose();
    };
  }, [item.photoUrl, item.id]);
  const trajectory = useMemo(() => ({
    x: 0, y: 0, depth: 8 + item.delayOffset * 4,
    target: new THREE.Vector3(),
    parentScale: new THREE.Vector3(),
    orientation: new THREE.Quaternion(),
    steering: new THREE.Vector2(),
  }), [item.delayOffset]);
  const isLandscape = useMemo(() => {
    const img = texture?.image as HTMLImageElement | undefined;
    return !!img && img.width > img.height;
  }, [texture]);

  useFrame(({ camera, pointer, size }, elapsed) => {
    const group = groupRef.current;
    if (!group) return;
    const dt = Math.min(elapsed, 0.05);
    const alpha = 1 - Math.exp(-8 * dt);
    const state = useStore.getState();
    const streaming = state.photoFlow && state.morphProgress < 0.14;
    const focused = streaming && state.focusedPhoto === item.id;
    let recycled = false;
    let scale = item.baseScale;
    if (streaming) {
      const { steering } = trajectory;
      const vx = photoGesture.active ? photoGesture.vx : pointer.x * 0.15;
      const vy = photoGesture.active ? photoGesture.vy : pointer.y * 0.15;
      steering.x += (vx - steering.x) * alpha;
      steering.y += (vy - steering.y) * alpha;
      trajectory.x += (steering.x + Math.sin(trajectory.depth * 0.4) * 0.08) * dt;
      trajectory.y += steering.y * dt;
      trajectory.depth -= (3 + item.delayOffset * 0.36) * dt * state.photoSpeed;
      if (trajectory.depth < 1.7 || Math.abs(trajectory.x) > 1.8 || Math.abs(trajectory.y) > 1.8) {
        trajectory.depth = 48;
        trajectory.x = 0;
        trajectory.y = 0;
        recycled = !focused;
      }
      const depth = focused ? 5 : trajectory.depth;
      const fov = (camera as THREE.PerspectiveCamera).fov;
      const extent = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * depth;
      const x = Math.sin(item.delayOffset * 8) * 0.82 + trajectory.x;
      const y = Math.cos(item.delayOffset * 6) * 0.72 + trajectory.y;
      trajectory.target.set(focused ? 0 : x * extent * size.width / size.height,
        focused ? 0 : y * extent, -depth);
      camera.localToWorld(trajectory.target);
      group.parent?.worldToLocal(trajectory.target);
      trajectory.orientation.copy(camera.quaternion);
      const fade = Math.min(1, (48 - depth) / 5, (depth - 1.7) / 2);
      const parentScale = group.parent?.getWorldScale(trajectory.parentScale).x ?? 1;
      scale = focused ? Math.min(2.4, extent * 1.35, extent * size.width / size.height * 1.4) / parentScale : item.baseScale * state.photoSize * Math.max(0.01, fade) *
        (photoGesture.hovered === item.id ? 1.2 : 1);
    } else {
      trajectory.target.lerpVectors(item.cPos, item.tPos, ease(state.morphProgress));
      trajectory.orientation.identity();
    }
    if (recycled) {
      group.position.copy(trajectory.target);
      group.scale.setScalar(0.01);
    } else {
      group.position.lerp(trajectory.target, alpha);
      group.scale.setScalar(THREE.MathUtils.lerp(group.scale.x, scale, alpha));
    }
    group.quaternion.slerp(trajectory.orientation, alpha);
  });

  if (!texture) return null;

  return (
    <group ref={groupRef} userData={{ photoId: item.id }} onClick={(event) => {
      const state = useStore.getState();
      if (!state.photoFlow || state.morphProgress >= 0.14) return;
      event.stopPropagation();
      state.focusPhoto(state.focusedPhoto ? null : item.id);
    }}>
      <PolaroidFrame
        position={new THREE.Vector3(0, 0, 0)} // Local zero
        rotation={flowing ? facing : item.rotation}
        scale={1}
        delayOffset={item.delayOffset}
        texture={texture}
        isLandscape={isLandscape}
      />
    </group>
  );
};

export default Polaroids;
