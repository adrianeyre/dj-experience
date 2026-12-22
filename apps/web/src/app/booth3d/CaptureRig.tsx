import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { setCaptureCanvas } from '../recording/set-capture.ts';
import { aimCamera } from './FirstPersonCamera.tsx';
import { photoMode } from './photo-mode.ts';

/**
 * Hands the 3D Booth's renderer to Photo Mode, which saves pictures of it,
 * and its canvas to Highlight Clips, which film it (PRD §8.6). Mounted inside
 * the Canvas.
 */
export function CaptureRig() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    photoMode.setRenderer({ gl, scene, camera, aim: aimCamera });
    setCaptureCanvas(gl.domElement);
    return () => {
      photoMode.setRenderer(null);
      setCaptureCanvas(null);
    };
  }, [gl, scene, camera]);
  return null;
}
