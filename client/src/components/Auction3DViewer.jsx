import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Interactive Three.js 3D showcase for auction lots.
 * Loads a GLB/GLTF model when `modelUrl` is provided; otherwise builds
 * a 3D museum pedestal & framed product display using `imageUrl`.
 */
export function Auction3DViewer({ imageUrl, modelUrl, title }) {
  const mountRef = useRef(null);
  const controlsRef = useRef(null);
  const cameraRef = useRef(null);
  const [autoRotate, setAutoRotate] = useState(() =>
    typeof window !== 'undefined'
      ? !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : true
  );
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return undefined;

    let renderer;
    let rafId = 0;
    const disposables = [];

    try {
      const width = container.clientWidth || 600;
      const height = container.clientHeight || 450;

      const scene = new THREE.Scene();

      const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
      camera.position.set(0, 0.55, 3.6);
      cameraRef.current = camera;

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.enablePan = false;
      controls.minDistance = 2.1;
      controls.maxDistance = 6;
      controls.autoRotate = autoRotate;
      controls.autoRotateSpeed = 1.4;
      controlsRef.current = controls;

      // Studio 3-point lighting
      const ambient = new THREE.AmbientLight(0xffffff, 0.9);
      const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
      keyLight.position.set(3, 5, 4);
      const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.8);
      rimLight.position.set(-3, 2, -3);
      scene.add(ambient, keyLight, rimLight);

      // Subtle reflective pedestal base
      const baseGeo = new THREE.CylinderGeometry(1.15, 1.25, 0.14, 48);
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x18181b,
        metalness: 0.65,
        roughness: 0.35,
      });
      const baseMesh = new THREE.Mesh(baseGeo, baseMat);
      baseMesh.position.y = -1.05;
      scene.add(baseMesh);
      disposables.push(baseGeo, baseMat);

      if (modelUrl) {
        const loader = new GLTFLoader();
        loader.load(
          modelUrl,
          (gltf) => {
            const root = gltf.scene;
            const box = new THREE.Box3().setFromObject(root);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z) || 1;
            const scale = 1.8 / maxDim;
            root.scale.setScalar(scale);
            root.position.sub(center.multiplyScalar(scale));
            root.position.y += 0.05;
            scene.add(root);
          },
          undefined,
          () => setWebglError(true)
        );
      } else {
        // Framed 3D showcase card textured with the product image
        const frameGeo = new THREE.BoxGeometry(1.92, 1.44, 0.12);
        const frameMat = new THREE.MeshStandardMaterial({
          color: 0x27272a,
          metalness: 0.55,
          roughness: 0.35,
        });
        const frameMesh = new THREE.Mesh(frameGeo, frameMat);
        scene.add(frameMesh);
        disposables.push(frameGeo, frameMat);

        const texLoader = new THREE.TextureLoader();
        texLoader.setCrossOrigin('anonymous');
        texLoader.load(
          imageUrl || '/images/product.jpg',
          (texture) => {
            texture.colorSpace = THREE.SRGBColorSpace;
            disposables.push(texture);
            const artGeo = new THREE.PlaneGeometry(1.78, 1.32);
            const artMat = new THREE.MeshStandardMaterial({
              map: texture,
              roughness: 0.25,
              metalness: 0.05,
            });
            const front = new THREE.Mesh(artGeo, artMat);
            front.position.z = 0.062;
            const back = new THREE.Mesh(artGeo, artMat);
            back.position.z = -0.062;
            back.rotation.y = Math.PI;
            scene.add(front, back);
            disposables.push(artGeo, artMat);
          },
          undefined,
          () => {
            // Keep neutral frame if external image CORS blocks WebGL texture upload
          }
        );
      }

      const handleResize = () => {
        if (!container || !renderer) return;
        const w = container.clientWidth || 600;
        const h = container.clientHeight || 450;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };

      const ro = new ResizeObserver(handleResize);
      ro.observe(container);

      const animate = () => {
        rafId = requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene, camera);
      };
      animate();

      return () => {
        cancelAnimationFrame(rafId);
        ro.disconnect();
        controls.dispose();
        disposables.forEach((d) => d.dispose?.());
        renderer?.dispose();
        if (renderer?.domElement?.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    } catch {
      setWebglError(true);
      return undefined;
    }
    // autoRotate updates via dedicated effect above without recreating WebGL context
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl, modelUrl]);

  const handleReset = () => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(0, 0.55, 3.6);
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  };

  if (webglError) {
    return (
      <div className="aspect-[4/3] w-full grid place-items-center bg-muted/60 text-sm text-muted-foreground p-6 text-center">
        3D preview unavailable on this device. Switch back to 2D Photos.
      </div>
    );
  }

  return (
    <div className="relative aspect-[4/3] w-full bg-gradient-to-b from-muted/40 via-background to-muted/70">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label={`Interactive 3D view of ${title}`}
      />
      <div className="absolute bottom-4 left-4 flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 px-2.5 text-xs bg-background/85 backdrop-blur border border-border"
          onClick={() => setAutoRotate((v) => !v)}
        >
          {autoRotate ? <Pause className="h-3.5 w-3.5 mr-1" /> : <Play className="h-3.5 w-3.5 mr-1" />}
          {autoRotate ? 'Pause' : 'Spin'}
        </Button>
        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="h-8 w-8 bg-background/85 backdrop-blur border border-border"
          onClick={handleReset}
          aria-label="Reset 3D camera"
          title="Reset camera"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
      </div>
      <span className="pointer-events-none absolute top-4 left-4 rounded-full bg-background/80 backdrop-blur border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
        Drag to rotate · Scroll to zoom
      </span>
    </div>
  );
}
