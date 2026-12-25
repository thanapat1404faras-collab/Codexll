"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { Lang, MapSpec } from "@/lib/types";

export default function MapPreview({ map, lang = "th" }: { map: MapSpec | null; lang?: Lang }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el || !map) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(map.fog);
    scene.fog = new THREE.Fog(map.fog, 40, 180);

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
    camera.position.set(42, 28, 48);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);

    const hemi = new THREE.HemisphereLight(map.ambient, "#1a120c", 1.1);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight("#fff4d6", 1.15);
    sun.position.set(20, 40, 10);
    scene.add(sun);

    const grid = new THREE.GridHelper(180, 36, "#2a3a52", "#16202e");
    grid.position.y = -1.2;
    scene.add(grid);

    const meshes: THREE.Object3D[] = [];
    for (const part of map.parts) {
      const geo =
        part.shape === "ball"
          ? new THREE.SphereGeometry(Math.max(...part.size) / 2, 18, 18)
          : part.shape === "cylinder"
            ? new THREE.CylinderGeometry(part.size[0] / 2, part.size[0] / 2, part.size[1], 16)
            : new THREE.BoxGeometry(part.size[0], part.size[1], part.size[2]);
      const mat = new THREE.MeshStandardMaterial({
        color: part.color,
        roughness: part.material === "Neon" ? 0.25 : 0.7,
        metalness: part.material === "Metal" ? 0.55 : 0.08,
        emissive: part.material === "Neon" ? part.color : "#000000",
        emissiveIntensity: part.material === "Neon" ? 0.55 : 0,
        transparent: (part.transparency ?? 0) > 0,
        opacity: 1 - (part.transparency ?? 0),
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...part.position);
      mesh.rotation.y = ((part.rotationY ?? 0) * Math.PI) / 180;
      scene.add(mesh);
      meshes.push(mesh);
    }

    for (const light of map.lights) {
      const pl = new THREE.PointLight(light.color, light.brightness * 1.4, light.range);
      pl.position.set(...light.position);
      scene.add(pl);
    }

    const particleGroups: THREE.Points[] = [];
    for (const emitter of map.emitters) {
      const count = emitter.kind === "fog" ? 80 : 120;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] = (Math.random() - 0.5) * (emitter.kind === "fog" ? 28 : 8);
        positions[i * 3 + 1] = Math.random() * (emitter.kind === "fog" ? 6 : 10);
        positions[i * 3 + 2] = (Math.random() - 0.5) * (emitter.kind === "fog" ? 28 : 8);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color: emitter.color,
        size: emitter.kind === "fog" ? 0.7 : 0.28,
        transparent: true,
        opacity: emitter.kind === "fog" ? 0.28 : 0.85,
        depthWrite: false,
      });
      const points = new THREE.Points(geo, mat);
      points.position.set(...emitter.position);
      scene.add(points);
      particleGroups.push(points);
    }

    const target = new THREE.Vector3(map.theme === "fantasy" ? 48 : 0, 4, 0);
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let theta = 0.7;
    let phi = 0.95;
    let radius = map.theme === "fantasy" ? 78 : 62;

    const resize = () => {
      const w = el.clientWidth || 640;
      const h = el.clientHeight || 320;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      theta -= (e.clientX - lastX) * 0.005;
      phi = Math.min(1.4, Math.max(0.25, phi + (e.clientY - lastY) * 0.005));
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onWheel = (e: WheelEvent) => {
      radius = Math.min(140, Math.max(24, radius + e.deltaY * 0.04));
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: true });

    let frame = 0;
    let raf = 0;
    const tick = () => {
      frame += 1;
      camera.position.set(
        target.x + radius * Math.sin(phi) * Math.cos(theta),
        target.y + radius * Math.cos(phi),
        target.z + radius * Math.sin(phi) * Math.sin(theta),
      );
      camera.lookAt(target);
      for (const points of particleGroups) {
        points.rotation.y += 0.002;
        points.position.y += Math.sin(frame / 30) * 0.01;
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.dispose();
      renderer.domElement.remove();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else if (material) material.dispose();
      });
    };
  }, [map]);

  if (!map) {
    return <div className="preview-empty">{lang === "th" ? "ตัวอย่างแมป" : "Map preview"}</div>;
  }
  return <div className="preview-canvas" ref={host} />;
}
