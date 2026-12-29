"use client";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

/** Общая обвязка сцены: рендерер, изменение размеров, цикл анимации и освобождение ресурсов. */
function mountScene(host: HTMLDivElement, build: (scene: THREE.Scene, camera: THREE.PerspectiveCamera, canvas: HTMLCanvasElement) => (t: number) => void) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  host.appendChild(renderer.domElement);
  Object.assign(renderer.domElement.style, { width: "100%", height: "100%", display: "block" });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  const frame = build(scene, camera, renderer.domElement);
  const resize = () => {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  renderer.setAnimationLoop((t) => {
    frame(still ? 0 : t / 1000);
    renderer.render(scene, camera);
  });
  return () => {
    observer.disconnect();
    renderer.setAnimationLoop(null);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const material of [m.material].flat().filter(Boolean)) {
        (material as THREE.SpriteMaterial).map?.dispose();
        material.dispose();
      }
    });
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };
}

export function LoginScene() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      return mountScene(ref.current!, (scene, camera) => {
        camera.position.z = 26;
        const group = new THREE.Group();
        scene.add(group);
        const pts = new Float32Array(900 * 3).map(() => (Math.random() - 0.5) * 60);
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(pts, 3));
        group.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x60a5fa, size: 0.09, transparent: true, opacity: 0.7 })));
        // «Летающие документы»
        const sheet = new THREE.PlaneGeometry(1.5, 2.1);
        const edges = new THREE.EdgesGeometry(sheet);
        const sheets = Array.from({ length: 36 }, (_, i) => {
          const doc = new THREE.Group();
          const color = [0x38bdf8, 0x818cf8, 0x34d399][i % 3];
          doc.add(new THREE.Mesh(sheet, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.07, side: THREE.DoubleSide })));
          doc.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 })));
          const lines: number[] = [];
          for (let l = 0; l < 6; l++) lines.push(-0.5, 0.65 - l * 0.26, 0, l % 3 === 2 ? 0.1 : 0.5, 0.65 - l * 0.26, 0);
          const lg = new THREE.BufferGeometry();
          lg.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
          doc.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35 })));
          doc.position.set((Math.random() - 0.5) * 42, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 18);
          group.add(doc);
          return { doc, speed: 0.15 + Math.random() * 0.35, phase: Math.random() * 6, y: doc.position.y };
        });
        return (t) => {
          group.rotation.y = Math.sin(t * 0.06) * 0.25;
          for (const s of sheets) {
            s.doc.position.y = s.y + Math.sin(t * s.speed + s.phase) * 1.6;
            s.doc.rotation.set(Math.sin(t * s.speed + s.phase) * 0.35, t * s.speed * 0.5 + s.phase, 0.1);
          }
        };
      });
    } catch {
      return;
    }
  }, []);
  return <div ref={ref} className="pointer-events-none fixed inset-0" aria-hidden />;
}

function label(text: string, color: string, size = 34) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const c = canvas.getContext("2d")!;
  c.font = `600 ${size}px system-ui, sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.fillText(text, 128, 32, 250);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(3.4, 0.85, 1);
  return sprite;
}

export type Bar = { name: string; values: number[] };

/** Трёхмерная диаграмма: по оси X — отделы, по оси Z — показатели. Вращается мышью. */
export function Bars3D({ data, series }: { data: Bar[]; series: { name: string; color: string }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify([data, series]);
  useEffect(() => {
    const [bars, sets] = JSON.parse(key) as [Bar[], { color: string }[]];
    try {
      return mountScene(ref.current!, (scene, camera, canvas) => {
        const group = new THREE.Group();
        scene.add(group, new THREE.AmbientLight(0xffffff, 1.3));
        const sun = new THREE.DirectionalLight(0xffffff, 1.8);
        sun.position.set(6, 12, 8);
        scene.add(sun);
        const max = Math.max(1, ...bars.flatMap((b) => b.values));
        const step = Math.max(3.4, sets.length * 1.2 + 1.2);
        const width = bars.length * step;
        const grid = new THREE.GridHelper(width + 2, 18, 0x334155, 0x1e293b);
        grid.scale.z = Math.min(1, 7 / (width + 2));
        group.add(grid);
        const geometry = new THREE.BoxGeometry(1.1, 1, 1.1);
        geometry.translate(0, 0.5, 0);
        const meshes: { mesh: THREE.Mesh; h: number; delay: number }[] = [];
        bars.forEach((bar, i) => {
          const x = (i - (bars.length - 1) / 2) * step;
          bar.values.forEach((v, j) => {
            const color = new THREE.Color(sets[j].color);
            const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.18, roughness: 0.35, metalness: 0.3 }));
            const h = Math.max(0.06, (v / max) * 7);
            mesh.position.set(x + (j - (bar.values.length - 1) / 2) * 1.2, 0, 0);
            group.add(mesh);
            meshes.push({ mesh, h, delay: i * 0.08 + j * 0.05 });
            const value = label(String(v), sets[j].color, 40);
            value.position.set(mesh.position.x, h + 0.5, 0);
            group.add(value);
          });
          const name = label(bar.name, "#cbd5e1");
          name.position.set(x, -0.6, 1.8);
          group.add(name);
        });
        const distance = Math.max(15, width * 0.92);
        let angle = -0.12, drag: number | null = null, touched = false, start: number | null = null;
        canvas.style.cursor = "grab";
        canvas.style.touchAction = "pan-y";
        canvas.onpointerdown = (e) => {
          drag = e.clientX;
          touched = true;
          canvas.setPointerCapture(e.pointerId);
        };
        canvas.onpointermove = (e) => {
          if (drag === null) return;
          angle += (e.clientX - drag) * 0.008;
          drag = e.clientX;
        };
        canvas.onpointerup = canvas.onpointercancel = () => (drag = null);
        return (t) => {
          start ??= t;
          group.rotation.y = touched ? angle : angle + Math.sin(t * 0.25) * 0.18;
          const d = distance * Math.max(1, 1.7 / camera.aspect);
          camera.position.set(0, d * 0.42, d * 0.9);
          camera.lookAt(0, 2.8, 0);
          for (const m of meshes) {
            const p = t === 0 ? 1 : Math.min(1, Math.max(0, (t - start - m.delay) / 0.9));
            m.mesh.scale.y = Math.max(0.001, m.h * (1 - (1 - p) ** 3));
          }
        };
      });
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true);
    }
  }, [key]);
  return (
    <div>
      <div ref={ref} className="h-80 w-full">{failed && <p className="pt-32 text-center text-sm text-slate-500">3D-графика недоступна в этом браузере</p>}</div>
      <div className="mt-2 flex flex-wrap justify-center gap-4 text-xs text-slate-400">
        {series.map((s) => (
          <span key={s.name} className="flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
        <span className="text-slate-600">↔ вращайте мышью</span>
      </div>
    </div>
  );
}
