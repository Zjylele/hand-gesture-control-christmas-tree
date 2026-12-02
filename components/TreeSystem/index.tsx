import React, { Suspense, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import Foliage from './Foliage';
import Ornaments from './Ornaments';
import Gifts from './Gifts';
import Ribbon from './Ribbon';
import Star from './Star';
import BaseRings from './BaseRings';
import Polaroids from './Polaroids';
import { useStore } from '../../store';

const EXPANDED_ROTATION_SPEED = THREE.MathUtils.degToRad(12);

const ChristmasTree: React.FC<{ touchDevice: boolean }> = ({ touchDevice }) => {
  const groupRef = useRef<THREE.Group>(null);
  const rotationSpeed = useRef(0);
  const morphProgress = useStore(state => state.morphProgress);
  
  useFrame((_, dt) => {
    const state = useStore.getState();
    if (groupRef.current) {
      const step = Math.min(dt, 0.05);
      const targetSpeed = state.photoFlow ? EXPANDED_ROTATION_SPEED : 0;
      rotationSpeed.current = THREE.MathUtils.damp(rotationSpeed.current, targetSpeed, 4, step);
      groupRef.current.rotation.y = (groupRef.current.rotation.y + rotationSpeed.current * step) % (2 * Math.PI);

      // Map morphProgress (0 = Open/Scattered, 1 = Closed/Tree) to Scale
      // Open Hand (0) -> Scale 3x
      // Closed Hand (1) -> Scale 1x
      const targetScale = THREE.MathUtils.lerp(3.0, 1.0, morphProgress);
      
      // Smooth interpolation: scaleFactor += (targetScale - scaleFactor) * 0.1
      const currentScale = groupRef.current.scale.x;
      const smoothScale = THREE.MathUtils.lerp(currentScale, targetScale, 0.1);
      
      groupRef.current.scale.setScalar(smoothScale);
    }
  });

  return (
    <group ref={groupRef}>
      <Foliage touchDevice={touchDevice} />
      <Ornaments touchDevice={touchDevice} />
      <Gifts />
      <Suspense fallback={null}><Polaroids /></Suspense>
      {morphProgress > 0.6 && <BaseRings />}
      <Ribbon />
      <Star />
    </group>
  );
};

export default ChristmasTree;