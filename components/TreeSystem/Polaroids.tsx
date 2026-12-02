import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { getRandomSpherePoint } from "../../utils/geometry";
import { TREE_CONFIG, COLORS, STATIC_PHOTO_FILES } from "../../constants";
import { useStore } from "../../store";

import { photoGesture } from "../../utils/photoGesture";

const PHOTO_ENTRY_INTERVAL = 3;
const PHOTO_FLOW_SLOTS = 3;

function preparePhotoTexture(texture: THREE.Texture) {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 1;
}

function releasePhotoTexture(texture: THREE.Texture) {
  const image = texture.image as HTMLImageElement | ImageBitmap | undefined;
  texture.dispose();
  texture.image = null as unknown as HTMLImageElement;
  if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) image.close();
  else if (image instanceof HTMLImageElement) image.src = "";
}

function shufflePhotos(ids: string[]) {
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

interface FlowClock {
  time: number;
  nextEntry: number;
  photos: string[] | null;
  queue: string[];
  startedAt: Map<string, number>;
  reserveFocusSlot: boolean;
}

const PHOTO_ORBIT_SPEED = 2 * Math.PI / 30;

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
  const publishedPhotoUrls = useStore((state) => state.publishedPhotoUrls);
  const uploadedPhotoUrls = useStore((state) => state.uploadedPhotoUrls);
  const staticPhotoUrls = useMemo(
    () => STATIC_PHOTO_FILES.map(buildPhotoUrl),
    []
  );
  const photoUrls = useMemo(() => {
    return [...new Set([...staticPhotoUrls, ...publishedPhotoUrls, ...uploadedPhotoUrls])];
  }, [staticPhotoUrls, publishedPhotoUrls, uploadedPhotoUrls]);

  const count = photoUrls.length;
  const flowClock = useRef<FlowClock>({
    time: 0, nextEntry: 0, photos: null, queue: [], startedAt: new Map(), reserveFocusSlot: false,
  });
  const lifetime = Math.min(count, PHOTO_FLOW_SLOTS) * PHOTO_ENTRY_INTERVAL;
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const cursor = useMemo(() => new THREE.Vector2(), []);
  const confirmation = useRef(photoGesture.confirm);
  const hasExpanded = useRef(false);
  const pointingTarget = useRef<{ id: string | null; since: number; consumed: boolean }>({
    id: null, since: 0, consumed: false,
  });
  useFrame(({ camera, clock }, elapsed) => {
    const state = useStore.getState();
    const flow = flowClock.current;
    if (!state.photoFlow) {
      flow.photos = null;
    } else if (count > 0) {
      if (flow.photos !== photoUrls) {
        flow.photos = photoUrls;
        flow.time = lifetime - PHOTO_ENTRY_INTERVAL;
        flow.nextEntry = 0;
        flow.queue = shufflePhotos(photoUrls);
        flow.startedAt.clear();
      } else {
        flow.time += Math.min(elapsed, 0.05) * state.photoSpeed;
      }
      for (const [id, started] of flow.startedAt) {
        if (flow.time - started >= lifetime) flow.startedAt.delete(id);
      }
      while (flow.time >= flow.nextEntry && flow.startedAt.size < PHOTO_FLOW_SLOTS) {
        if (flow.queue.length === 0) flow.queue = shufflePhotos(photoUrls);
        const id = flow.queue[0];
        if (flow.startedAt.has(id)) {
          // The same photo can be drawn across rounds. Let its first appearance finish.
          flow.nextEntry = flow.startedAt.get(id)! + lifetime;
          break;
        }
        flow.queue.shift();
        flow.startedAt.set(id, flow.nextEntry);
        flow.nextEntry += PHOTO_ENTRY_INTERVAL;
      }
      flow.reserveFocusSlot = Boolean(state.focusedPhoto && !flow.startedAt.has(state.focusedPhoto));
    }

    if (state.photoFlow || state.morphProgress <= 0.12) {
      hasExpanded.current = true;
    }
    if (hasExpanded.current && !state.photoFlow && state.morphProgress >= 0.2) {
      hasExpanded.current = false;
      redistributeTreeSlots(items);
    }

    const expanded = state.photoFlow;
    const pointing = expanded && photoGesture.active && photoGesture.pointing;
    const target = pointingTarget.current;

    if (confirmation.current !== photoGesture.confirm) {
      confirmation.current = photoGesture.confirm;
      if (state.focusedPhoto) state.focusPhoto(null);
    }

    if (!pointing) {
      target.id = null;
      target.consumed = false;
      return;
    }
    if (state.focusedPhoto) {
      target.consumed = true;
      return;
    }
    if (target.consumed || !groupRef.current) return;

    groupRef.current.updateWorldMatrix(true, true);
    cursor.set(photoGesture.x, photoGesture.y);
    raycaster.setFromCamera(cursor, camera);
    let id: string | null = null;
    for (const intersection of raycaster.intersectObject(groupRef.current, true)) {
      let card: THREE.Object3D | null = intersection.object;
      while (card && !card.userData.photoId) card = card.parent;
      if (card?.visible && card.userData.photoId) {
        id = card.userData.photoId;
        break;
      }
    }
    if (target.id !== id) {
      target.id = id;
      target.since = clock.elapsedTime;
    } else if (id && clock.elapsedTime - target.since >= 0.35) {
      target.consumed = true;
      state.focusPhoto(id);
    }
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
      {items.map((item, index) => (
        <MovingGroup key={item.id} item={item} ease={ease} index={index}
          flowClock={flowClock} lifetime={lifetime} />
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

function redistributeTreeSlots(items: PhotoParticle[]) {
  const [first] = items;
  if (!first) return;
  if (items.length === 1) {
    const { x, z } = first.tPos;
    const angle = Math.atan2(x, z) + Math.PI * (0.5 + Math.random());
    const radius = Math.hypot(x, z);
    first.tPos.setX(Math.sin(angle) * radius).setZ(Math.cos(angle) * radius);
    first.rotation.y = angle;
    return;
  }

  // A cyclic shuffle gives each photo a different slot while preserving the tree layout.
  const slots = items.map(({ tPos, rotation }) => ({
    position: tPos.clone(),
    rotation: rotation.clone(),
  }));
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * i);
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  items.forEach((item, index) => {
    item.tPos.copy(slots[index].position);
    item.rotation.copy(slots[index].rotation);
  });
}

const MovingGroup: React.FC<{
  item: PhotoParticle;
  ease: (t: number) => number;
  index: number;
  flowClock: React.RefObject<FlowClock>;
  lifetime: number;
}> = ({ item, ease, index, flowClock, lifetime }) => {
  const groupRef = useRef<THREE.Group>(null);
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const focused = useStore((state) => state.focusedPhoto === item.id);
  const [fullTexture, setFullTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!focused || !item.photoUrl.startsWith("/api/album/photos/")) return;
    const url = item.photoUrl.replace(/thumb$/, "full");
    let active = true;
    const loaded = new THREE.TextureLoader().load(url, (result) => {
      if (!active) {
        releasePhotoTexture(result);
        return;
      }
      preparePhotoTexture(result);
      setFullTexture(result);
    });
    return () => {
      active = false;
      setFullTexture(null);
      if (loaded.image) releasePhotoTexture(loaded);
    };
  }, [focused, item.photoUrl]);
  const flowing = useStore((state) => state.photoFlow);
  const facing = useMemo(() => new THREE.Euler(), []);
  useEffect(() => {
    let active = true;
    const loaded = new THREE.TextureLoader().load(item.photoUrl, (result) => {
      if (!active) {
        releasePhotoTexture(result);
        return;
      }
      preparePhotoTexture(result);
      setTexture(result);
    }, undefined, () => {
      if (active) console.warn("Unable to load photo", item.id);
    });
    return () => {
      active = false;
      if (loaded.image) releasePhotoTexture(loaded);
    };
  }, [item.photoUrl, item.id]);
  const trajectory = useMemo(() => ({
    x: 0, y: 0, depth: 8 + item.delayOffset * 4,
    target: new THREE.Vector3(),
    parentScale: new THREE.Vector3(),
    orientation: new THREE.Quaternion(),
    parentOrientation: new THREE.Quaternion(),
    phase: 0,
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
    const streaming = state.photoFlow;
    const focused = state.focusedPhoto === item.id;
    let background = false;
    let recycled = false;
    let scale = item.baseScale;
    if (streaming) {
      const { time, startedAt, reserveFocusSlot } = flowClock.current;
      const start = startedAt.get(item.id);
      const age = start === undefined ? lifetime : time - start;
      const scheduled = start !== undefined && (!reserveFocusSlot || age >= PHOTO_ENTRY_INTERVAL);
      background = !focused && !scheduled;

      trajectory.phase = (trajectory.phase + PHOTO_ORBIT_SPEED * dt) % (2 * Math.PI);
      const { steering } = trajectory;
      const vx = photoGesture.active ? photoGesture.vx : pointer.x * 0.15;
      const vy = photoGesture.active ? photoGesture.vy : pointer.y * 0.15;
      steering.x += (vx - steering.x) * alpha;
      steering.y += (vy - steering.y) * alpha;
      trajectory.x = THREE.MathUtils.damp(trajectory.x, steering.x * 0.35, 2, dt);
      trajectory.y = THREE.MathUtils.damp(trajectory.y, steering.y * 0.35, 2, dt);
      const nextDepth = background
        ? 49 + 10 * Math.sin(item.delayOffset) ** 2
        : THREE.MathUtils.lerp(48, 1.7, age / lifetime);
      recycled = !focused && !background && nextDepth > trajectory.depth + 20;
      trajectory.depth = nextDepth;
    }
    if (streaming || focused) {
      const depth = focused ? 5 : trajectory.depth;
      const fov = (camera as THREE.PerspectiveCamera).fov;
      const extent = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * depth;
      const aspect = size.width / size.height;
      // Flow targets live in camera space, so tree rotation alone cannot orbit them.
      const seedX = Math.sin(item.delayOffset * 8) * 0.82;
      const seedY = Math.cos(item.delayOffset * 6) * 0.72;
      const cos = Math.cos(trajectory.phase);
      const sin = Math.sin(trajectory.phase);
      // Spiral inward as the card approaches, leaving each card a distinct lane.
      const distance = THREE.MathUtils.smoothstep(depth, 5, 38);
      const orbit = THREE.MathUtils.lerp(0.3, 0.75, distance);
      const steeringWeight = THREE.MathUtils.lerp(0.3, 1, distance);
      const backgroundAngle = trajectory.phase + index * 2.399963;
      const backgroundRadius = 0.68 + 0.18 * Math.sin(item.delayOffset) ** 2;
      const x = background
        ? Math.cos(backgroundAngle) * backgroundRadius
        : (seedX * cos - seedY * sin) * orbit + trajectory.x * steeringWeight;
      const y = background
        ? Math.sin(backgroundAngle) * backgroundRadius * 0.86
        : (seedX * sin + seedY * cos) * orbit + trajectory.y * steeringWeight;
      trajectory.target.set(focused ? 0 : x * extent * aspect, focused ? 0 : y * extent, -depth);
      camera.localToWorld(trajectory.target);
      group.parent?.worldToLocal(trajectory.target);
      camera.getWorldQuaternion(trajectory.orientation);
      if (group.parent) {
        group.parent.getWorldQuaternion(trajectory.parentOrientation).invert();
        trajectory.orientation.premultiply(trajectory.parentOrientation);
      }
      const fade = Math.min(1, (48 - depth) / 5, (depth - 1.7) / 2);
      const parentScale = group.parent?.getWorldScale(trajectory.parentScale).x ?? 1;
      if (focused) {
        scale = Math.min(2.4, extent * 1.35, extent * aspect * 1.4) / parentScale;
      } else if (background) {
        scale = Math.min(item.baseScale * 0.75 * state.photoSize, extent * 0.085 / parentScale,
          extent * aspect * 0.1 / parentScale);
      } else {
        scale = Math.min(item.baseScale * state.photoSize, extent * 0.55 / parentScale,
          extent * aspect * 0.65 / parentScale) * Math.max(0.01, fade);
      }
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
      if (event.nativeEvent.button !== 0 || !groupRef.current?.visible || state.treeState.startsWith("RIDE")) return;
      event.stopPropagation();
      state.focusPhoto(state.focusedPhoto === item.id ? null : item.id);
    }}>
      <PolaroidFrame
        position={new THREE.Vector3(0, 0, 0)} // Local zero
        rotation={flowing || focused ? facing : item.rotation}
        scale={1}
        delayOffset={item.delayOffset}
        texture={focused && fullTexture ? fullTexture : texture}
        isLandscape={isLandscape}
      />
    </group>
  );
};

export default Polaroids;
