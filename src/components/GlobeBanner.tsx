import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { prefersReducedMotion } from '../lib/motion';
import { watchPixelRatio } from '../lib/pixelRatio';

// Vertex shader from pen
const vertexShader = `
    uniform sampler2D u_map_tex;
    uniform float u_dot_size;
    uniform float u_time_since_click;
    uniform vec3 u_pointer;
    #define PI 3.14159265359
    varying float vOpacity;
    varying vec2 vUv;
    void main() {
        vUv = uv;
        float visibility = step(.2, texture2D(u_map_tex, uv).r);
        gl_PointSize = visibility * u_dot_size;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vOpacity = (1. / length(mvPosition.xyz) - .7);
        vOpacity = clamp(vOpacity, .03, 1.);
        float t = u_time_since_click - .1;
        t = max(0., t);
        float max_amp = .15;
        float dist = 1. - .5 * length(position - u_pointer);
        float damping = 1. / (1. + 20. * t);
        float delta = max_amp * damping * sin(5. * t * (1. + 2. * dist) - PI);
        delta *= 1. - smoothstep(.8, 1., dist);
        vec3 pos = position;
        pos *= (1. + delta);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.);
    }
`;

// Fragment shader from pen
const fragmentShader = `
    uniform sampler2D u_map_tex;
    varying float vOpacity;
    varying vec2 vUv;
    void main() {
        vec3 color = texture2D(u_map_tex, vUv).rgb;
        color -= .2 * length(gl_PointCoord.xy - vec2(.5));
        float dot = 1. - smoothstep(.38, .4, length(gl_PointCoord.xy - vec2(.5)));
        if (dot < 0.5) discard;
        gl_FragColor = vec4(color, dot * vOpacity);
    }
`;

// Helper: convert lat/lng to cartesian coordinates on unit sphere
function latLngToCartesian(lat: number, lng: number) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (180 - lng) * (Math.PI / 180);
  const x = Math.sin(phi) * Math.cos(theta);
  const y = Math.cos(phi);
  const z = Math.sin(phi) * Math.sin(theta);
  return new THREE.Vector3(x, y, z);
}

const SIZE = 220;
const champaign = latLngToCartesian(40.1106, -88.2073);

export default function GlobeBanner() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true });
    } catch {
      return;
    }
    const gl = renderer.getContext();
    renderer.setSize(SIZE, SIZE);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1.1, 1.1, 1.1, -1.1, 0, 3);
    // Start with the marker in view, including for visitors who turn motion off.
    camera.position.copy(champaign).multiplyScalar(1.1);
    const motion = !prefersReducedMotion();
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = controls.enableZoom = false;
    controls.enableDamping = controls.autoRotate = motion;
    controls.minPolarAngle = controls.maxPolarAngle = 0.4 * Math.PI;
    controls.autoRotateSpeed = 0.6;
    controls.update();

    let frame = 0;
    let inView = false;
    let ready = false;
    let disposed = false;
    const texture = new THREE.TextureLoader().load('https://ksenia-k.com/img/earth-map-colored.png', () => {
      if (disposed) return;
      ready = true;
      sync();
    });
    const geometry = new THREE.IcosahedronGeometry(1, 22);
    const sphereGeometry = new THREE.SphereGeometry(1, 24, 16);
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        u_map_tex: { value: texture },
        u_dot_size: { value: 0.04 * SIZE },
        u_pointer: { value: new THREE.Vector3() },
        u_time_since_click: { value: 0 },
      },
      transparent: true,
    });
    const globe = new THREE.Mesh(sphereGeometry, new THREE.MeshBasicMaterial({
      color: 0x222222, transparent: true, opacity: 0.05,
    }));
    scene.add(new THREE.Points(geometry, material), globe);

    const color = getComputedStyle(canvas).getPropertyValue('--signal').trim();
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 16), new THREE.MeshBasicMaterial({ color }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 16),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45 }));
    dot.position.copy(champaign);
    halo.position.copy(champaign);
    scene.add(dot, halo);

    // Only raycast on a click. Dragging the globe is handled by OrbitControls.
    const pointer = new THREE.Vector2();
    const ray = new THREE.Raycaster();
    const hits: THREE.Intersection[] = [];
    let clickedAt: number | undefined;
    const ripple = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((event.clientY - rect.top) / rect.height) * 2,
      );
      ray.setFromCamera(pointer, camera);
      hits.length = 0;
      ray.intersectObject(globe, false, hits);
      if (!hits.length) return;
      material.uniforms.u_pointer.value.copy(hits[0].point);
      clickedAt = performance.now();
    };

    function visible() {
      return !disposed && ready && inView && !document.hidden && !gl.isContextLost();
    }
    function draw() {
      if (visible()) renderer.render(scene, camera);
    }
    function animate(now: number) {
      if (clickedAt !== undefined) material.uniforms.u_time_since_click.value = (now - clickedAt) / 1000;
      halo.scale.setScalar(1.3 - 0.3 * Math.cos(now * Math.PI / 1100));
      controls.update();
      draw();
      frame = requestAnimationFrame(animate);
    }
    function sync() {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!visible()) return;
      if (motion) frame = requestAnimationFrame(animate);
      else draw();
    }
    const unwatch = watchPixelRatio((ratio) => {
      renderer.setPixelRatio(ratio);
      sync();
    });
    const observer = new IntersectionObserver((entries) => {
      inView = entries[entries.length - 1].isIntersecting;
      sync();
    });
    observer.observe(canvas);
    const onContextLost = (event: Event) => {
      event.preventDefault();
      cancelAnimationFrame(frame);
      frame = 0;
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', sync);
    document.addEventListener('visibilitychange', sync);
    if (motion) canvas.addEventListener('click', ripple);
    else controls.addEventListener('change', draw);

    return () => {
      disposed = true;
      unwatch();
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', sync);
      document.removeEventListener('visibilitychange', sync);
      canvas.removeEventListener('click', ripple);
      controls.removeEventListener('change', draw);
      controls.dispose();
      geometry.dispose();
      sphereGeometry.dispose();
      globe.material.dispose();
      material.dispose();
      for (const marker of [dot, halo]) {
        marker.geometry.dispose();
        marker.material.dispose();
      }
      texture.dispose();
      renderer.dispose();
      // StrictMode replays this effect on the same, still connected canvas.
      if (!canvas.isConnected && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  return <canvas ref={canvasRef} width={SIZE} height={SIZE} className="cursor-grab active:cursor-grabbing" aria-hidden />;
}
