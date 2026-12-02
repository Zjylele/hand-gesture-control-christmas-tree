import React, { Suspense, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, PerspectiveCamera } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import ChristmasTree from './TreeSystem';
import WishSystem from './WishSystem';
import Snow from './Snow';
import CameraRig from './CameraRig';
import { useStore } from '../store';
import { COLORS } from '../constants';

function RenderStats() {
  const sample = useRef({ seconds: 0, frames: 0 });
  useFrame(({ gl }, delta) => {
    sample.current.seconds += delta;
    sample.current.frames++;
    if (sample.current.seconds < 2) return;
    useStore.setState({
      renderStats: {
        fps: Math.round(sample.current.frames / sample.current.seconds),
        textures: gl.info.memory.textures,
      },
    });
    sample.current = { seconds: 0, frames: 0 };
  });
  return null;
}

const Scene: React.FC<{ touchDevice: boolean }> = ({ touchDevice }) => {
  const showStats = useStore((state) => state.showStats);
  const economy = useStore((state) => state.economyGraphics);
  const lightGraphics = economy || touchDevice;
  return (
    <Canvas
      style={touchDevice ? { touchAction: "none" } : undefined}
      shadows={!lightGraphics}
      dpr={touchDevice ? [1, 1.35] : economy ? 1 : [1, 1.5]}
      fallback={<p className="p-6 text-white">当前浏览器无法启动 3D 场景，请尝试使用系统浏览器打开。</p>}
      gl={{ 
        antialias: false, 
        powerPreference: "high-performance",
        alpha: false,
        stencil: false,
        depth: true
      }}
    >
      <color attach="background" args={[COLORS.background]} />
      
      {/* 
         Camera Position: 
         - Further back (Z=50) to ensure full tree visibility including base rings.
         - Positioned higher (Y=6) for a better angle.
      */}
      <PerspectiveCamera makeDefault position={[0, 6, 50]} fov={40} />
      
      {/* Camera Rig handles all controls (Mouse, Keyboard, Gesture) */}
      <CameraRig touchDevice={touchDevice} />

      {/* Lighting */}
      <ambientLight intensity={0.1} color="#330011" />
      {touchDevice && <>
        <hemisphereLight args={["#fff4dc", "#35445c", 1.8]} />
        <directionalLight position={[4, 8, 12]} intensity={2} />
      </>}
      <spotLight 
        position={[20, 30, 10]} 
        angle={0.5} 
        penumbra={1} 
        intensity={2} 
        color="#fff0f5" 
      />
      <pointLight position={[-10, 5, -10]} intensity={1.5} color="#ffaa00" />

      {/* 
         Content Group: 
         - Positioned at Y=-2 to elevate the tree structure relative to the center 
      */}
      <group position={[0, -2, 0]}>
        <ChristmasTree touchDevice={touchDevice} />
        <WishSystem />
      </group>
      
      <Snow />
      {showStats && <RenderStats />}

      {/* Post Processing */}
      {!lightGraphics && <EffectComposer enableNormalPass={false} multisampling={0}>
        {/* Cinematic Bloom */}
        <Bloom 
            luminanceThreshold={0.2} 
            mipmapBlur 
            intensity={1.2} 
            radius={0.6} 
            levels={8}
        />
        <Vignette eskil={false} offset={0.1} darkness={1.0} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>}
      
      {!touchDevice && <Suspense fallback={null}><Environment preset="city" /></Suspense>}
    </Canvas>
  );
};

export default Scene;