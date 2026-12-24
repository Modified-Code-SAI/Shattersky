/**
 * Interactive 3D Hero Showcase pedestal for Hero Select (F22).
 *
 * - Real 3D Pedestal Mode (hardware WebGL/WebGPU when `!software && quality !== 'low'`):
 *   Creates ONE `WebGPURenderer` per mounted showcase instance (never recreated on
 *   Paragon switch), 3-point studio lighting (`PMREMGenerator` + `RoomEnvironment`),
 *   gilded obsidian sky-plinth, pointer drag-to-orbit, `orrin.glb` with MeshoptDecoder +
 *   `AnimationMixer`, procedural sculpted rigs (`buildParagonRig` + `poseRigGeometry`)
 *   for Vessa Kirin, Isolde Wren, Sol Maren (and Orrin fallback), equipped Mastery skin
 *   cloth tinting, and power-pill hover/focus animation preview.
 * - Automatic `.webp` Studio Portrait Fallback Mode (SwiftShader software WebGL, `low`
 *   quality, or WebGL init/context loss): renders the 4x-oversampled 192x192 studio
 *   portrait inside the same ornate obsidian-and-brass pedestal frame with full WCAG
 *   `showcase-toggle-spin` control and interactive power pills.
 */
import { GAME_DATA } from '@shattersky/data';
import { useEffect, useRef, useState } from 'preact/hooks';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, clamp, float, max, mix, vec3 } from 'three/tsl';
import {
  AnimationMixer,
  Box3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  LoopOnce,
  LoopRepeat,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  Scene,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  WebGPURenderer,
  type AnimationAction,
  type AnimationClip,
  type Bone,
  type BufferGeometry,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type RenderTarget,
  type SkinnedMesh,
  type Texture,
} from 'three/webgpu';
import { equippedSkinFor, masterySummaryFor, type MasteryProgress } from '../game/mastery.ts';
import { PARAGON_THEMES, type ParagonId } from '../game/paragons.ts';
import type { QualityName } from '../game/stage.ts';
import { filterSpikeTriangles, poseHumanoidHeroStance } from '../render/assets/model-convert.ts';
import { assetUrl } from '../render/assets/textures.ts';
import {
  buildParagonRig,
  poseRigGeometry,
  prestigeFromRank,
  type Rig,
} from '../render/entities/rig.ts';
import { CornerFiligree } from './Filigree.tsx';
import { portraitOf } from './portraits.ts';
import {
  applyOrbitDrag,
  pedestalAuraForRank,
  prestigeBadgeForRank,
  shouldUse3dShowcase,
  showcaseAriaLabel,
  showcaseClipFor,
  type PedestalAuraSpec,
  type ShowcaseSlot,
} from './showcase-helpers.ts';

const DEFAULT_CLOTH = new Color()
  .setRGB(0.886, 0.283, 0.247, SRGBColorSpace)
  .lerp(new Color().setRGB(0.78, 0.78, 0.78, SRGBColorSpace), 0.12)
  .multiplyScalar(0.8);

const TONE = 0.76;
const POSE_STEP_MS = 50; // 20 Hz CPU pose skinning for procedural rigs with immediate disposal.
const AUTO_SPIN_RAD_PER_SEC = 0.42;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function clothColorFor(rigHex: number | null): Color {
  if (rigHex === null) return DEFAULT_CLOTH.clone();
  return new Color(rigHex).multiplyScalar(0.88);
}

function glbMaterialFor(name: string, cloth: Color): Material {
  const base = name.replace(/\.\d+$/, '');
  if (base === 'sky_glow') {
    const glow = new MeshBasicNodeMaterial();
    glow.vertexColors = true;
    return glow;
  }
  const material = new MeshStandardNodeMaterial();
  material.vertexColors = true;
  const metal = base === 'sky_metal';
  material.roughness = metal ? 0.46 : 0.9;
  material.metalness = metal ? 0.58 : 0.04;
  material.color = base.endsWith('_team') ? cloth.clone() : new Color(TONE, TONE, TONE);
  return material;
}

function proceduralHeroMaterial(cloth: Color): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const tint = attribute('color', 'vec3');
  const paint = attribute('paint', 'vec3');
  const team = paint.x;
  const glow = paint.y;
  const metal = paint.z;

  const clothVec = vec3(cloth.r, cloth.g, cloth.b);
  const shade = max(tint.r, max(tint.g, tint.b));
  const base = mix(tint.mul(TONE), clothVec.mul(shade), team);
  const glowMask = clamp(glow, 0, 1);

  material.colorNode = mix(base, tint, glowMask);
  material.metalnessNode = metal.mul(0.74);
  material.roughnessNode = mix(float(0.84), float(0.28), metal);
  material.emissiveNode = tint.mul(clamp(glow, 0, 1.5)).mul(0.45);
  return material;
}

function isMesh(object: Object3D): object is Mesh {
  return (object as Mesh).isMesh === true;
}

interface PedestalParts {
  readonly group: Group;
  readonly geometries: readonly BufferGeometry[];
  readonly materials: readonly Material[];
  readonly inlayMaterial: MeshBasicNodeMaterial;
  readonly haloMesh: Mesh;
  readonly haloMaterial: MeshBasicNodeMaterial;
}

function buildPedestal(accentHex: string): PedestalParts {
  const group = new Group();
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];

  const baseGeom = new CylinderGeometry(0.95, 1.08, 0.22, 8);
  const baseMat = new MeshStandardNodeMaterial({
    color: new Color('#1a2030'),
    roughness: 0.72,
    metalness: 0.28,
  });
  const baseMesh = new Mesh(baseGeom, baseMat);
  baseMesh.position.y = -0.11;
  group.add(baseMesh);
  geometries.push(baseGeom);
  materials.push(baseMat);

  const rimGeom = new TorusGeometry(0.96, 0.045, 10, 32);
  const rimMat = new MeshStandardNodeMaterial({
    color: new Color('#d8a245'),
    roughness: 0.34,
    metalness: 0.82,
  });
  const rimMesh = new Mesh(rimGeom, rimMat);
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.y = 0.005;
  group.add(rimMesh);
  geometries.push(rimGeom);
  materials.push(rimMat);

  // 4 cardinal gilded finial studs framing the obsidian sky-plinth rim.
  const studGeom = new CylinderGeometry(0.05, 0.075, 0.14, 6);
  geometries.push(studGeom);
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    const stud = new Mesh(studGeom, rimMat);
    stud.position.set(Math.cos(angle) * 0.96, 0.05, Math.sin(angle) * 0.96);
    group.add(stud);
  }

  const inlayGeom = new CylinderGeometry(0.72, 0.72, 0.02, 24);
  const inlayMat = new MeshBasicNodeMaterial({
    color: new Color(accentHex),
    transparent: true,
    opacity: 0.22,
  });
  const inlayMesh = new Mesh(inlayGeom, inlayMat);
  inlayMesh.position.y = 0.012;
  group.add(inlayMesh);
  geometries.push(inlayGeom);
  materials.push(inlayMat);

  // Elevated Prestige Astrolabe Halo Ring activated at Veteran/Gilded/Starforged Mastery Ranks.
  const haloGeom = new TorusGeometry(1.1, 0.022, 8, 40);
  const haloMat = new MeshBasicNodeMaterial({
    color: new Color('#f4cd78'),
    transparent: true,
    opacity: 0.78,
  });
  const haloMesh = new Mesh(haloGeom, haloMat);
  haloMesh.rotation.x = Math.PI / 2 + 0.14;
  haloMesh.position.y = 0.16;
  haloMesh.visible = false;
  group.add(haloMesh);
  geometries.push(haloGeom);
  materials.push(haloMat);

  return {
    group,
    geometries,
    materials,
    inlayMaterial: inlayMat,
    haloMesh,
    haloMaterial: haloMat,
  };
}

const PARAGON_GLBS: Readonly<Record<ParagonId, { readonly path: string; readonly pbr: boolean }>> =
  {
    orrinVale: { path: 'models/units/orrin.glb', pbr: false },
    vessaKirin: { path: 'models/units/char_vessa_kirin.glb', pbr: true },
    isoldeWren: { path: 'models/units/char_isolde_wren.glb', pbr: true },
    solMaren: { path: 'models/units/char_sol_maren.glb', pbr: true },
  };

const _breathAxis = new Vector3(1, 0, 0);
const _breathQuat = new Quaternion();

function isSkinnedMesh(object: Object3D): object is SkinnedMesh {
  return (object as SkinnedMesh).isSkinnedMesh === true;
}

interface ShowcaseRuntime {
  readonly renderer: WebGPURenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly room: RenderTarget;
  readonly turntable: Group;
  readonly heroGroup: Group;
  readonly pedestal: PedestalParts;
  readonly rimLight: DirectionalLight;
  readonly loader: GLTFLoader;
  readonly dracoLoader: DRACOLoader;
  heroGeometries: BufferGeometry[];
  heroMaterials: Material[];
  heroTextures: Texture[];
  breathBone: { readonly bone: Bone; readonly baseQuat: Quaternion } | null;
  rig: Rig | null;
  rigMesh: Mesh | null;
  posedGeometry: BufferGeometry | null;
  mixer: AnimationMixer | null;
  glbClips: AnimationClip[];
  activeAction: AnimationAction | null;
  isGlb: boolean;
  activeParagon: ParagonId;
  aura: PedestalAuraSpec;
  hoveredSlot: ShowcaseSlot | null;
  spinning: boolean;
  yaw: number;
  dragging: boolean;
  lastPointerX: number;
  poseClockMs: number;
  lastPoseAtMs: number;
  loadToken: number;
  rafId: number;
  disposed: boolean;
}

function disposeHero(rt: ShowcaseRuntime): void {
  if (rt.mixer !== null) {
    rt.mixer.stopAllAction();
    rt.mixer = null;
  }
  rt.activeAction = null;
  rt.glbClips = [];
  rt.breathBone = null;
  rt.isGlb = false;

  while (rt.heroGroup.children.length > 0) {
    const child = rt.heroGroup.children[0];
    if (child !== undefined) rt.heroGroup.remove(child);
  }
  if (rt.posedGeometry !== null) {
    rt.posedGeometry.dispose();
    rt.posedGeometry = null;
  }
  rt.rigMesh = null;
  if (rt.rig !== null) {
    rt.rig.geometry.dispose();
    rt.rig.poses.dispose();
    rt.rig.map?.dispose();
    rt.rig = null;
  }
  for (const geom of rt.heroGeometries) geom.dispose();
  rt.heroGeometries = [];
  for (const mat of rt.heroMaterials) mat.dispose();
  rt.heroMaterials = [];
  for (const tex of rt.heroTextures) tex.dispose();
  rt.heroTextures = [];
}

function fitHeroToPedestal(root: Object3D): void {
  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root);
  if (box.isEmpty()) return;
  const size = box.getSize(new Vector3());
  const maxDim = Math.max(size.y, size.x * 0.9, size.z * 0.9, 0.25);
  const targetHeight = 1.92;
  const scale = targetHeight / maxDim;
  root.scale.setScalar(scale);
  root.updateMatrixWorld(true);
  const scaled = new Box3().setFromObject(root);
  const center = scaled.getCenter(new Vector3());
  root.position.set(-center.x, -scaled.min.y + 0.02, -center.z);
}

function applyClipSelection(rt: ShowcaseRuntime): void {
  const spec = showcaseClipFor(rt.activeParagon, rt.hoveredSlot, rt.isGlb);
  rt.poseClockMs = spec.atMs;
  rt.lastPoseAtMs = -1000;

  if (rt.isGlb && rt.mixer !== null) {
    const clip =
      rt.glbClips.find((entry) => entry.name === spec.clip) ??
      rt.glbClips.find((entry) => entry.name.toLowerCase().includes(spec.clip.toLowerCase())) ??
      rt.glbClips[0];
    if (clip !== undefined) {
      const nextAction = rt.mixer.clipAction(clip);
      if (rt.activeAction !== nextAction) {
        rt.activeAction?.fadeOut(0.16);
        nextAction.reset();
        nextAction.setLoop(spec.loop ? LoopRepeat : LoopOnce, spec.loop ? Infinity : 1);
        nextAction.clampWhenFinished = !spec.loop;
        nextAction.fadeIn(0.16).play();
        rt.activeAction = nextAction;
      } else if (!spec.loop) {
        nextAction.reset().play();
      }
    }
    return;
  }

  if (rt.rig !== null && rt.rigMesh !== null) {
    const nextGeom = poseRigGeometry(rt.rig, spec.clip, spec.atMs);
    const prevGeom = rt.posedGeometry;
    rt.rigMesh.geometry = nextGeom;
    rt.posedGeometry = nextGeom;
    prevGeom?.dispose();
  }
}

function mountProceduralHero(
  rt: ShowcaseRuntime,
  paragon: ParagonId,
  height: number,
  rank: number,
  rigHex: number | null,
): void {
  disposeHero(rt);
  const rig = buildParagonRig(paragon, height, prestigeFromRank(rank));
  const mat = proceduralHeroMaterial(clothColorFor(rigHex));
  const spec = showcaseClipFor(paragon, rt.hoveredSlot, false);
  const posed = poseRigGeometry(rig, spec.clip, spec.atMs);
  const mesh = new Mesh(posed, mat);
  mesh.frustumCulled = false;

  const wrapper = new Group();
  wrapper.add(mesh);
  fitHeroToPedestal(wrapper);
  rt.heroGroup.add(wrapper);

  rt.rig = rig;
  rt.rigMesh = mesh;
  rt.posedGeometry = posed;
  rt.heroMaterials = [mat];
  rt.isGlb = false;
  rt.poseClockMs = spec.atMs;
  rt.lastPoseAtMs = 0;
}

async function loadHeroIntoStage(
  rt: ShowcaseRuntime,
  paragon: ParagonId,
  height: number,
  rank: number,
  rigHex: number | null,
): Promise<void> {
  const token = ++rt.loadToken;
  rt.activeParagon = paragon;
  const theme = PARAGON_THEMES[paragon];
  const aura = pedestalAuraForRank(rank);
  rt.aura = aura;
  rt.rimLight.color.set(theme.accent);
  rt.rimLight.intensity = aura.rimIntensity;
  rt.pedestal.inlayMaterial.color.set(theme.accent);
  rt.pedestal.inlayMaterial.opacity = aura.inlayOpacity;
  rt.pedestal.haloMesh.visible = aura.haloVisible;
  if (aura.haloColor !== null) {
    rt.pedestal.haloMaterial.color.set(aura.haloColor);
  }

  // Show procedural stand-in immediately while GLB streams so the pedestal is never empty.
  mountProceduralHero(rt, paragon, height, rank, rigHex);

  const glbSpec = PARAGON_GLBS[paragon];
  try {
    const gltf = await rt.loader.loadAsync(assetUrl(glbSpec.path));
    if (rt.disposed || rt.loadToken !== token) {
      gltf.scene.traverse((obj) => {
        if (isMesh(obj)) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            (m as MeshStandardMaterial).map?.dispose();
            m.dispose();
          }
        }
      });
      return;
    }

    disposeHero(rt);
    const cloth = clothColorFor(rigHex);
    const geometries: BufferGeometry[] = [];
    const materials: Material[] = [];
    const textures: Texture[] = [];
    let skeletonBones: readonly Bone[] = [];

    gltf.scene.traverse((obj) => {
      if (!isMesh(obj)) return;
      if (glbSpec.pbr) {
        filterSpikeTriangles(obj.geometry);
        if (isSkinnedMesh(obj) && skeletonBones.length === 0) {
          skeletonBones = obj.skeleton.bones;
        }
      }
      geometries.push(obj.geometry);
      const original = Array.isArray(obj.material) ? obj.material : [obj.material];
      const replaced = original.map((m) => {
        const baseMap = glbSpec.pbr ? (m as MeshStandardMaterial).map : null;
        let next: Material;
        if (baseMap !== null && baseMap !== undefined) {
          textures.push(baseMap);
          const pbrMat = new MeshStandardNodeMaterial({
            map: baseMap,
            color: new Color(0.95, 0.95, 0.95),
            roughness: 0.76,
            metalness: 0.16,
          });
          next = pbrMat;
        } else {
          next = glbMaterialFor(m.name, cloth);
        }
        m.dispose();
        materials.push(next);
        return next;
      });
      obj.material = Array.isArray(obj.material) ? replaced : (replaced[0] ?? obj.material);
      obj.frustumCulled = false;
    });

    let breathBone: { readonly bone: Bone; readonly baseQuat: Quaternion } | null = null;
    if (glbSpec.pbr && gltf.animations.length === 0 && skeletonBones.length > 0) {
      poseHumanoidHeroStance(gltf.scene, skeletonBones, 0);
      const chest = skeletonBones.find((b) =>
        /spine2|spine1/i.test(b.name.replace(/^mixamorig\d*[:_.-]?/i, '')),
      );
      if (chest !== undefined) {
        breathBone = { bone: chest, baseQuat: chest.quaternion.clone() };
      }
    }

    const wrapper = new Group();
    wrapper.add(gltf.scene);
    fitHeroToPedestal(wrapper);
    rt.heroGroup.add(wrapper);

    rt.heroGeometries = geometries;
    rt.heroMaterials = materials;
    rt.heroTextures = textures;
    rt.breathBone = breathBone;
    rt.mixer = gltf.animations.length > 0 ? new AnimationMixer(gltf.scene) : null;
    rt.glbClips = gltf.animations;
    rt.isGlb = true;
    applyClipSelection(rt);
  } catch {
    // Keep procedural rig active if GLB fetch/decode fails offline or in restricted envs.
  }
}

export function ParagonShowcase({
  paragon,
  mastery,
  software,
  quality,
}: {
  paragon: ParagonId;
  mastery: MasteryProgress;
  software: boolean;
  quality: QualityName;
}) {
  const [webglFailed, setWebglFailed] = useState(false);
  const [ready3d, setReady3d] = useState(false);
  const [spinning, setSpinning] = useState<boolean>(() => !prefersReducedMotion());
  const [hoveredSlot, setHoveredSlot] = useState<ShowcaseSlot | null>(null);
  const [dragging, setDragging] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<ShowcaseRuntime | null>(null);

  const paragonDef =
    GAME_DATA.paragons.find((entry) => entry.id === paragon) ?? GAME_DATA.paragons[0];
  const theme = PARAGON_THEMES[paragon];
  const summary = masterySummaryFor(mastery, paragon);
  const equippedSkin = equippedSkinFor(mastery, paragon);
  const prestigeBadge = prestigeBadgeForRank(summary.rank);
  const portraitUrl = portraitOf(paragon);
  const use3d = shouldUse3dShowcase(software, quality, webglFailed);
  const height = paragonDef !== undefined ? paragonDef.heightMilli / 1000 : 1.8;

  // Keep auto-rotate synchronized with OS reduced-motion preference changes.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent): void => {
      setSpinning(!event.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Boot ONE WebGPURenderer per mounted showcase in 3D mode, with complete disposal on unmount.
  useEffect(() => {
    if (!use3d) return;
    const canvas = canvasRef.current;
    if (canvas === null) return;

    let cancelled = false;
    let runtime: ShowcaseRuntime | null = null;
    let renderer: WebGPURenderer | null = null;

    const onContextLost = (event: Event): void => {
      event.preventDefault();
      setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const boot = async (): Promise<void> => {
      try {
        renderer = new WebGPURenderer({
          canvas,
          antialias: true,
          alpha: true,
          forceWebGL: true,
        });
        await renderer.init();
        if (cancelled) {
          void renderer.dispose();
          return;
        }

        const width = Math.max(180, Math.round(canvas.clientWidth || 240));
        const heightPx = Math.max(120, Math.round(canvas.clientHeight || 160));
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, heightPx, false);
        renderer.setClearColor(0x000000, 0);

        const scene = new Scene();
        const pmrem = new PMREMGenerator(renderer);
        const envScene = new RoomEnvironment();
        const room = pmrem.fromScene(envScene, 0.04);
        envScene.dispose();
        pmrem.dispose();
        scene.environment = room.texture;
        scene.environmentIntensity = 0.35;

        scene.add(new HemisphereLight(0xdfe9ff, 0x7a6650, 1.15));
        const keyLight = new DirectionalLight(0xfff0d8, 2.5);
        keyLight.position.set(-3, 6, 6);
        scene.add(keyLight);
        const rimLight = new DirectionalLight(new Color(theme.accent), 2.3);
        rimLight.position.set(5, 4.5, -5.5);
        scene.add(rimLight);

        const camera = new PerspectiveCamera(33, width / heightPx, 0.1, 60);
        camera.position.set(0, 1.55, 4.35);
        camera.lookAt(0, 0.96, 0);

        const turntable = new Group();
        const pedestal = buildPedestal(theme.accent);
        const heroGroup = new Group();
        turntable.add(pedestal.group);
        turntable.add(heroGroup);
        scene.add(turntable);

        const dracoLoader = new DRACOLoader();
        dracoLoader.setDecoderPath(assetUrl('draco/'));
        const loader = new GLTFLoader()
          .setMeshoptDecoder(MeshoptDecoder)
          .setDRACOLoader(dracoLoader);

        runtime = {
          renderer,
          scene,
          camera,
          room,
          turntable,
          heroGroup,
          pedestal,
          rimLight,
          loader,
          dracoLoader,
          heroGeometries: [],
          heroMaterials: [],
          heroTextures: [],
          breathBone: null,
          rig: null,
          rigMesh: null,
          posedGeometry: null,
          mixer: null,
          glbClips: [],
          activeAction: null,
          isGlb: false,
          activeParagon: paragon,
          aura: pedestalAuraForRank(summary.rank),
          hoveredSlot,
          spinning,
          yaw: -0.35,
          dragging: false,
          lastPointerX: 0,
          poseClockMs: 0,
          lastPoseAtMs: 0,
          loadToken: 0,
          rafId: 0,
          disposed: false,
        };
        stageRef.current = runtime;
        // Kick off GLB stream non-blockingly so the procedural hero paints on frame 1 immediately.
        void loadHeroIntoStage(runtime, paragon, height, summary.rank, equippedSkin.rigHex);
        if (cancelled || runtime.disposed) return;

        let lastTime = performance.now();
        let painted = false;
        const tick = (now: number): void => {
          if (runtime === null || runtime.disposed) return;
          const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
          lastTime = now;

          // Resize cleanly if CSS layout changed.
          const cw = Math.max(160, Math.round(canvas.clientWidth || 240));
          const ch = Math.max(110, Math.round(canvas.clientHeight || 160));
          if (Math.abs(camera.aspect - cw / ch) > 0.02) {
            camera.aspect = cw / ch;
            camera.updateProjectionMatrix();
            runtime.renderer.setSize(cw, ch, false);
          }

          if (runtime.spinning && !runtime.dragging) {
            runtime.yaw = applyOrbitDrag(runtime.yaw, dt * AUTO_SPIN_RAD_PER_SEC, 1);
          }
          runtime.turntable.rotation.y = runtime.yaw;
          runtime.turntable.position.y = runtime.spinning ? Math.sin(now * 0.0018) * 0.035 : 0;

          // Animate Prestige Mastery Astrolabe Halo Ring and hover ability power-flare.
          const flare = runtime.hoveredSlot !== null ? 1 : 0;
          runtime.rimLight.intensity = runtime.aura.rimIntensity + flare * 0.85;
          runtime.pedestal.inlayMaterial.opacity = Math.min(
            0.72,
            runtime.aura.inlayOpacity + flare * 0.18 + Math.sin(now * 0.0028) * 0.04,
          );
          if (runtime.pedestal.haloMesh.visible) {
            runtime.pedestal.haloMesh.rotation.z +=
              dt * (runtime.aura.haloSpinSpeed + flare * 0.45);
            runtime.pedestal.haloMesh.position.y = 0.16 + Math.sin(now * 0.0024) * 0.04;
          }

          if (runtime.isGlb && runtime.mixer !== null) {
            runtime.mixer.update(dt);
          } else if (runtime.isGlb && runtime.breathBone !== null) {
            const angle = Math.sin(now * 0.0022) * (runtime.hoveredSlot !== null ? 0.075 : 0.035);
            _breathQuat.setFromAxisAngle(_breathAxis, angle);
            runtime.breathBone.bone.quaternion
              .copy(runtime.breathBone.baseQuat)
              .multiply(_breathQuat);
          } else if (
            runtime.rig !== null &&
            runtime.rigMesh !== null &&
            (runtime.spinning || runtime.hoveredSlot !== null) &&
            now - runtime.lastPoseAtMs >= POSE_STEP_MS
          ) {
            runtime.lastPoseAtMs = now;
            const spec = showcaseClipFor(runtime.activeParagon, runtime.hoveredSlot, false);
            const clip = runtime.rig.clips.get(spec.clip);
            const durationMs = Math.max(200, (clip?.seconds ?? 1.2) * 1000);
            runtime.poseClockMs = spec.loop
              ? (runtime.poseClockMs + POSE_STEP_MS) % durationMs
              : Math.min(durationMs - 1, runtime.poseClockMs + POSE_STEP_MS);
            const nextGeom = poseRigGeometry(runtime.rig, spec.clip, runtime.poseClockMs);
            const prevGeom = runtime.posedGeometry;
            runtime.rigMesh.geometry = nextGeom;
            runtime.posedGeometry = nextGeom;
            prevGeom?.dispose();
          }

          void runtime.renderer.render(runtime.scene, runtime.camera);
          if (!painted && !cancelled) {
            painted = true;
            setReady3d(true);
          }
          runtime.rafId = window.requestAnimationFrame(tick);
        };
        runtime.rafId = window.requestAnimationFrame(tick);
      } catch {
        if (!cancelled) setWebglFailed(true);
      }
    };

    void boot();

    return () => {
      cancelled = true;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (runtime !== null) {
        runtime.disposed = true;
        if (runtime.rafId !== 0) window.cancelAnimationFrame(runtime.rafId);
        disposeHero(runtime);
        runtime.dracoLoader.dispose();
        for (const g of runtime.pedestal.geometries) g.dispose();
        for (const m of runtime.pedestal.materials) m.dispose();
        runtime.room.dispose();
        stageRef.current = null;
      }
      if (renderer !== null) {
        const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
        void renderer.dispose();
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      }
    };
  }, [use3d]);

  // Swap hero mesh/skin inside the existing WebGPURenderer when Paragon/Rank/Skin changes.
  useEffect(() => {
    const rt = stageRef.current;
    if (!use3d || rt === null || rt.disposed) return;
    void loadHeroIntoStage(rt, paragon, height, summary.rank, equippedSkin.rigHex);
  }, [use3d, paragon, height, summary.rank, equippedSkin.rigHex]);

  // Sync hovered power preview slot and spin state without recreating meshes.
  useEffect(() => {
    const rt = stageRef.current;
    if (rt === null || rt.disposed) return;
    rt.spinning = spinning;
  }, [spinning]);

  useEffect(() => {
    const rt = stageRef.current;
    if (rt === null || rt.disposed) return;
    rt.hoveredSlot = hoveredSlot;
    applyClipSelection(rt);
  }, [hoveredSlot]);

  const ariaLabel = showcaseAriaLabel(
    paragonDef?.name ?? theme.shortName,
    paragonDef?.title ?? theme.roleTag,
    summary.rank,
    equippedSkin.name,
    use3d ? '3d' : 'portrait',
  );

  const aura = pedestalAuraForRank(summary.rank);

  return (
    <div
      class={`paragon-showcase prestige-aura-${aura.tier}${hoveredSlot !== null ? ' power-flare' : ''}${dragging ? ' dragging' : ''}`}
      data-testid="paragon-showcase"
      data-paragon={paragon}
      data-mode={use3d ? '3d' : 'portrait'}
      data-prestige-aura={aura.tier}
      aria-label={ariaLabel}
      style={{
        '--paragon-accent': theme.accent,
        '--paragon-glow': theme.accentGlow,
        '--skin-swatch': equippedSkin.swatchHex,
      }}
    >
      <CornerFiligree variant="showcase" />

      <div class="showcase-bar">
        <div class="showcase-meta">
          <span class="showcase-rank-badge">Rank {summary.rank}</span>
          {prestigeBadge !== null ? (
            <span class={`showcase-prestige tier-${prestigeBadge.tier}`}>
              {prestigeBadge.label}
            </span>
          ) : null}
          <span class="showcase-skin-chip">
            <span class="showcase-skin-dot" aria-hidden="true" />
            {equippedSkin.name}
          </span>
        </div>
        <button
          type="button"
          class={spinning ? 'quiet showcase-spin-btn on' : 'quiet showcase-spin-btn'}
          aria-pressed={spinning}
          aria-label="Auto-rotate champion showcase"
          onClick={() => setSpinning((was) => !was)}
          data-testid="showcase-toggle-spin"
        >
          <span class="showcase-spin-dot" aria-hidden="true" />
          <span>Auto-rotate</span>
        </button>
      </div>

      <div
        class="showcase-stage"
        onPointerDown={(event) => {
          const rt = stageRef.current;
          if (rt === null) return;
          rt.dragging = true;
          rt.lastPointerX = event.clientX;
          setDragging(true);
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // Pointer capture may fail for synthetic events.
          }
        }}
        onPointerMove={(event) => {
          const rt = stageRef.current;
          if (!rt?.dragging) return;
          const deltaX = event.clientX - rt.lastPointerX;
          rt.lastPointerX = event.clientX;
          rt.yaw = applyOrbitDrag(rt.yaw, deltaX);
        }}
        onPointerUp={() => {
          const rt = stageRef.current;
          if (rt !== null) rt.dragging = false;
          setDragging(false);
        }}
        onPointerCancel={() => {
          const rt = stageRef.current;
          if (rt !== null) rt.dragging = false;
          setDragging(false);
        }}
      >
        <span
          class={spinning ? 'showcase-pedestal-ring spinning' : 'showcase-pedestal-ring'}
          aria-hidden="true"
        />
        {use3d ? (
          <>
            {!ready3d && portraitUrl !== null ? (
              <div class="showcase-portrait-pedestal">
                <img
                  src={portraitUrl}
                  alt=""
                  width="192"
                  height="192"
                  draggable={false}
                  class="showcase-portrait-img"
                />
              </div>
            ) : null}
            <canvas
              ref={canvasRef}
              class="showcase-canvas"
              width={240}
              height={148}
              aria-label={ariaLabel}
            />
          </>
        ) : (
          <div class="showcase-portrait-pedestal">
            {portraitUrl !== null ? (
              <img
                src={portraitUrl}
                alt=""
                width="192"
                height="192"
                draggable={false}
                class="showcase-portrait-img"
              />
            ) : null}
          </div>
        )}
        <span class="showcase-plinth-glow" aria-hidden="true" />
        {use3d ? (
          <span class="showcase-drag-hint" aria-hidden="true">
            Drag to orbit
          </span>
        ) : null}
      </div>

      {paragonDef !== undefined ? (
        <div
          class="showcase-powers"
          role="group"
          aria-label={`${paragonDef.name} abilities preview`}
        >
          {paragonDef.powers.map((power, index) => {
            const slot = index as ShowcaseSlot;
            const active = hoveredSlot === slot;
            return (
              <button
                key={power.id}
                type="button"
                class={`showcase-power-pill${active ? ' on' : ''}${slot === 2 ? ' ultimate' : ''}`}
                aria-pressed={active}
                onMouseEnter={() => setHoveredSlot(slot)}
                onMouseLeave={() => setHoveredSlot((cur) => (cur === slot ? null : cur))}
                onFocus={() => setHoveredSlot(slot)}
                onBlur={() => setHoveredSlot((cur) => (cur === slot ? null : cur))}
                onClick={() => setHoveredSlot((cur) => (cur === slot ? null : slot))}
              >
                <span class="showcase-power-slot" aria-hidden="true">
                  {slot === 2 ? 'ULT' : `P${slot + 1}`}
                </span>
                <span class="showcase-power-name">{power.name}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
