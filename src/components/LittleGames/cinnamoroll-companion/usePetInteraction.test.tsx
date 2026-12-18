import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createCompanionRuntime, type CompanionRuntime } from "./logic/companionRuntime";
import type { BuiltRig } from "./cinnamorollRig";

const three = vi.hoisted(() => ({
  state: null as { gl: { domElement: HTMLCanvasElement }; camera: unknown } | null,
}));
vi.mock("@react-three/fiber", () => ({
  useThree: (selector: (state: unknown) => unknown) => selector(three.state),
}));

import { usePetInteraction } from "./usePetInteraction";

const SIZE = 400;
let canvas: HTMLCanvasElement;
let runtime: CompanionRuntime;
let head: THREE.Mesh;
let hits: BuiltRig["hits"];
let container: HTMLDivElement;
let root: Root;
let raycasts: ReturnType<typeof vi.spyOn>;
let frames: Map<number, FrameRequestCallback>;
let nextFrame = 1;

function Harness() {
  usePetInteraction(runtime, { current: head }, hits);
  return null;
}

function runFrames() {
  const pending = [...frames.values()];
  frames.clear();
  pending.forEach((callback) => callback(performance.now()));
}

function pointer(
  type: string,
  x: number,
  y: number,
  pointerType: "mouse" | "touch" = "mouse",
) {
  canvas.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType,
      button: 0,
      clientX: x,
      clientY: y,
    }),
  );
}

function farMesh(x: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.01));
  mesh.position.set(x, 50, 0);
  return mesh;
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
  frames = new Map();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = nextFrame++;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });

  canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: SIZE, height: SIZE, right: SIZE, bottom: SIZE }) as DOMRect;
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = vi.fn(() => false);
  document.body.appendChild(canvas);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  three.state = { gl: { domElement: canvas }, camera };

  // The head sits at the centre of the canvas; the other parts are far away.
  head = new THREE.Mesh(new THREE.SphereGeometry(1));
  hits = {
    leftEar: farMesh(-3),
    rightEar: farMesh(-1),
    belly: farMesh(1),
    wave: farMesh(3),
  };
  runtime = createCompanionRuntime(0);
  raycasts = vi.spyOn(THREE.Raycaster.prototype, "intersectObjects");

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<Harness />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  canvas.remove();
  vi.restoreAllMocks();
});

describe("usePetInteraction probing", () => {
  it("raycasts at most once per animation frame while the cursor hovers", () => {
    pointer("pointermove", 10, 10);
    pointer("pointermove", 100, 100);
    pointer("pointermove", SIZE / 2, SIZE / 2);
    expect(raycasts).not.toHaveBeenCalled();
    expect(frames.size).toBe(1);

    runFrames();

    expect(raycasts).toHaveBeenCalledTimes(1);
    // The latest position wins: the cursor rests on the head centre.
    expect(runtime.look.active).toBe(true);
    expect(runtime.look.x).toBeCloseTo(0, 5);
    expect(runtime.look.y).toBeCloseTo(0, 5);
    expect(canvas.style.cursor).toBe("pointer");

    pointer("pointermove", 10, 10);
    runFrames();
    expect(raycasts).toHaveBeenCalledTimes(2);
    expect(canvas.style.cursor).toBe("grab");
  });

  it("turns immediately on every move of a spin drag without raycasting", () => {
    pointer("pointerdown", 10, 10, "touch");
    expect(raycasts).toHaveBeenCalledTimes(1);
    const start = runtime.spin;

    pointer("pointermove", 60, 10, "touch");
    const afterFirst = runtime.spin;
    pointer("pointermove", 120, 10, "touch");
    const afterSecond = runtime.spin;

    expect(afterFirst).not.toEqual(start);
    expect(afterSecond).not.toEqual(afterFirst);
    expect(raycasts).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);

    pointer("pointerup", 120, 10, "touch");
    expect(raycasts).toHaveBeenCalledTimes(1);
  });

  it("keeps the desktop look following the cursor during a spin drag", () => {
    pointer("pointerdown", 10, 10);
    pointer("pointermove", 100, SIZE / 2);
    const left = runtime.look.x;
    pointer("pointermove", 300, SIZE / 2);

    expect(runtime.look.active).toBe(true);
    expect(left).toBeLessThan(0);
    expect(runtime.look.x).toBeGreaterThan(0);
    expect(raycasts).toHaveBeenCalledTimes(1);
  });

  it("still pats on a head tap, applying a queued hover move first", () => {
    pointer("pointermove", 10, 10);
    pointer("pointerdown", SIZE / 2, SIZE / 2);
    expect(frames.size).toBe(0);
    expect(canvas.style.cursor).toBe("pointer");

    pointer("pointerup", SIZE / 2, SIZE / 2);

    expect(runtime.pet.phase).toBe("petting");
  });

  it("stops following once the cursor has left, even with a move still queued", () => {
    pointer("pointermove", 100, 100);
    pointer("pointerleave", 0, 100);
    runFrames();

    expect(runtime.look.active).toBe(false);
  });

  it("cancels its pending frame on unmount", () => {
    pointer("pointermove", 10, 10);
    expect(frames.size).toBe(1);

    act(() => root.render(null));

    expect(frames.size).toBe(0);
    expect(raycasts).not.toHaveBeenCalled();
  });
});
