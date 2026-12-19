import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import type {DrawPhase, Participant, WinnerRecord} from '../types/raffle';
import {
  createHeroGlowTexture,
  createRadialShadowTexture,
  createTicketTexture,
} from '../three/ticketTexture';

interface RaffleBox3DProps {
  participants: Participant[];
  groupNameMap: Map<string, string>;
  phase: DrawPhase;
  remainingMs: number;
  winners: WinnerRecord[];
}

interface TicketBody {
  mesh: THREE.Mesh;
  textures: THREE.Texture[];
  materials: THREE.Material[];
  restPos: THREE.Vector3;
  restRot: THREE.Euler;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  phaseA: number;
  phaseB: number;
  orbitSpeed: number;
}

const MAX_POOL_TICKETS = 38;
const BOX_W = 3.4;
const BOX_H = 2.3;
const BOX_D = 2.5;
const FLOOR_Y = 0.3;
const CEIL_Y = FLOOR_Y + BOX_H;

// Pre-allocated scratch helpers for zero-GC render loop
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _heroTargetPos = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _eulerZero = new THREE.Euler();

const HERO_ACCENT_COLORS = ['#DC2626', '#1D4ED8'];

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function RaffleBox3D({
  participants,
  groupNameMap,
  phase,
  remainingMs,
  winners,
}: RaffleBox3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  // Latest React props mirrored into refs so the WebGL loop never tears down
  const phaseRef = useRef<DrawPhase>(phase);
  const remainingMsRef = useRef<number>(remainingMs);
  const winnersRef = useRef<WinnerRecord[]>(winners);
  const participantsRef = useRef<Participant[]>(participants);
  const groupNameMapRef = useRef<Map<string, string>>(groupNameMap);

  phaseRef.current = phase;
  remainingMsRef.current = remainingMs;
  winnersRef.current = winners;
  participantsRef.current = participants;
  groupNameMapRef.current = groupNameMap;

  const rebuildTicketsFnRef = useRef<(() => void) | null>(null);
  const rebuildHeroWinnersFnRef = useRef<((list: WinnerRecord[]) => void) | null>(null);

  useEffect(() => {
    rebuildTicketsFnRef.current?.();
  }, [participants, groupNameMap]);

  useEffect(() => {
    rebuildHeroWinnersFnRef.current?.(winners);
  }, [winners]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    const handleContextRestored = () => {
      setWebglFailed(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const bgColor = new THREE.Color(0xf1f3f6);
    scene.background = bgColor;
    scene.fog = new THREE.Fog(0xf1f3f6, 13, 28);

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    camera.position.set(0, 2.7, 6.4);

    renderer.setSize(width, height, false);

    // Studio environment reflection via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // 3-Point Studio Lighting + Cool/Warm Contrast
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0xd6d3cd, 0.85);
    hemiLight.position.set(0, 10, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.85);
    keyLight.position.set(4.5, 7.5, 5.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe0f2fe, 0.9);
    rimLight.position.set(-4.5, 4.2, -4.8);
    scene.add(rimLight);

    // Gallery Stage Floor & Contact Shadow
    const floorGeo = new THREE.PlaneGeometry(36, 36);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xe9ecf1,
      roughness: 0.92,
      metalness: 0.02,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);

    const shadowTex = createRadialShadowTexture();
    const contactShadowGeo = new THREE.PlaneGeometry(5.8, 4.4);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.008;
    scene.add(contactShadow);

    // Composite Raffle Box Assembly (THREE.Group)
    const boxAssembly = new THREE.Group();
    scene.add(boxAssembly);

    const slateMat = new THREE.MeshStandardMaterial({
      color: 0x161b26,
      roughness: 0.62,
      metalness: 0.25,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a942,
      roughness: 0.24,
      metalness: 0.9,
    });
    const velvetMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      roughness: 0.92,
      metalness: 0.04,
    });
    const nozzleGlowMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.32,
      metalness: 0.8,
      emissive: new THREE.Color(0xe11d48),
      emissiveIntensity: 0,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.06,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      reflectivity: 0.9,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // 1. Pedestal Feet (4 corners sitting flush at y=0)
    const footGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.06, 20);
    const footPositions: [number, number][] = [
      [-1.72, -1.28],
      [1.72, -1.28],
      [-1.72, 1.28],
      [1.72, 1.28],
    ];
    for (const [fx, fz] of footPositions) {
      const foot = new THREE.Mesh(footGeo, brassMat);
      foot.position.set(fx, 0.03, fz);
      foot.castShadow = !isSoftwareGl;
      boxAssembly.add(foot);
    }

    // 2. Lower Obsidian Plinth
    const plinthGeo = new THREE.BoxGeometry(BOX_W + 0.44, 0.14, BOX_D + 0.44);
    const plinth = new THREE.Mesh(plinthGeo, slateMat);
    plinth.position.y = 0.13;
    plinth.castShadow = !isSoftwareGl;
    plinth.receiveShadow = !isSoftwareGl;
    boxAssembly.add(plinth);

    // 3. Upper Brass Trim Collar
    const collarGeo = new THREE.BoxGeometry(BOX_W + 0.24, 0.08, BOX_D + 0.24);
    const collar = new THREE.Mesh(collarGeo, brassMat);
    collar.position.y = 0.24;
    collar.castShadow = !isSoftwareGl;
    collar.receiveShadow = !isSoftwareGl;
    boxAssembly.add(collar);

    // 4. Inner Velvet Floor Pad
    const velvetGeo = new THREE.BoxGeometry(BOX_W - 0.08, 0.03, BOX_D - 0.08);
    const velvetPad = new THREE.Mesh(velvetGeo, velvetMat);
    velvetPad.position.y = FLOOR_Y - 0.015;
    velvetPad.receiveShadow = !isSoftwareGl;
    boxAssembly.add(velvetPad);

    // 5. Four Corner Air-Jet Blower Nozzles inside floor corners
    const nozzleGeo = new THREE.CylinderGeometry(0.06, 0.09, 0.18, 16);
    const nozzleOffsets: [number, number][] = [
      [-BOX_W / 2 + 0.22, -BOX_D / 2 + 0.22],
      [BOX_W / 2 - 0.22, -BOX_D / 2 + 0.22],
      [-BOX_W / 2 + 0.22, BOX_D / 2 - 0.22],
      [BOX_W / 2 - 0.22, BOX_D / 2 - 0.22],
    ];
    for (const [nx, nz] of nozzleOffsets) {
      const nozzle = new THREE.Mesh(nozzleGeo, nozzleGlowMat);
      nozzle.position.set(nx, FLOOR_Y + 0.05, nz);
      nozzle.lookAt(0, FLOOR_Y + 1.2, 0);
      nozzle.rotateX(Math.PI / 2);
      boxAssembly.add(nozzle);
    }

    // 6. Front Beveled Brass Nameplate Plaque
    const plaqueShape = new THREE.Shape();
    const pw = 1.05;
    const ph = 0.14;
    plaqueShape.moveTo(-pw / 2, -ph / 2);
    plaqueShape.lineTo(pw / 2, -ph / 2);
    plaqueShape.lineTo(pw / 2, ph / 2);
    plaqueShape.lineTo(-pw / 2, ph / 2);
    plaqueShape.closePath();
    const plaqueGeo = new THREE.ExtrudeGeometry(plaqueShape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    const plaque = new THREE.Mesh(plaqueGeo, brassMat);
    plaque.position.set(0, 0.16, (BOX_D + 0.44) / 2);
    boxAssembly.add(plaque);

    // 7. Four Brass Corner Posts + Top/Bottom Rails + Corner Finials
    const postGeo = new THREE.BoxGeometry(0.08, BOX_H + 0.08, 0.08);
    const finialGeo = new THREE.SphereGeometry(0.065, 16, 16);
    const cornerSigns: [number, number][] = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (const [sx, sz] of cornerSigns) {
      const post = new THREE.Mesh(postGeo, brassMat);
      post.position.set(sx * (BOX_W / 2), FLOOR_Y + BOX_H / 2, sz * (BOX_D / 2));
      post.castShadow = !isSoftwareGl;
      boxAssembly.add(post);

      const finial = new THREE.Mesh(finialGeo, brassMat);
      finial.position.set(sx * (BOX_W / 2), CEIL_Y + 0.06, sz * (BOX_D / 2));
      boxAssembly.add(finial);
    }

    const railXGeo = new THREE.BoxGeometry(BOX_W, 0.055, 0.055);
    const railZGeo = new THREE.BoxGeometry(0.055, 0.055, BOX_D);
    for (const ry of [FLOOR_Y + 0.02, CEIL_Y]) {
      for (const sz of [-1, 1]) {
        const railX = new THREE.Mesh(railXGeo, brassMat);
        railX.position.set(0, ry, sz * (BOX_D / 2));
        boxAssembly.add(railX);
      }
      for (const sx of [-1, 1]) {
        const railZ = new THREE.Mesh(railZGeo, brassMat);
        railZ.position.set(sx * (BOX_W / 2), ry, 0);
        boxAssembly.add(railZ);
      }
    }

    // 8. Clear Acrylic Chamber Walls (rendered after opaque tickets inside)
    const frontBackGlassGeo = new THREE.PlaneGeometry(BOX_W - 0.06, BOX_H - 0.06);
    const leftRightGlassGeo = new THREE.PlaneGeometry(BOX_D - 0.06, BOX_H - 0.06);

    const frontGlass = new THREE.Mesh(frontBackGlassGeo, glassMat);
    frontGlass.position.set(0, FLOOR_Y + BOX_H / 2, BOX_D / 2);
    frontGlass.renderOrder = 5;
    boxAssembly.add(frontGlass);

    const backGlass = new THREE.Mesh(frontBackGlassGeo, glassMat);
    backGlass.position.set(0, FLOOR_Y + BOX_H / 2, -BOX_D / 2);
    backGlass.rotation.y = Math.PI;
    backGlass.renderOrder = 5;
    boxAssembly.add(backGlass);

    const leftGlass = new THREE.Mesh(leftRightGlassGeo, glassMat);
    leftGlass.position.set(-BOX_W / 2, FLOOR_Y + BOX_H / 2, 0);
    leftGlass.rotation.y = -Math.PI / 2;
    leftGlass.renderOrder = 5;
    boxAssembly.add(leftGlass);

    const rightGlass = new THREE.Mesh(leftRightGlassGeo, glassMat);
    rightGlass.position.set(BOX_W / 2, FLOOR_Y + BOX_H / 2, 0);
    rightGlass.rotation.y = Math.PI / 2;
    rightGlass.renderOrder = 5;
    boxAssembly.add(rightGlass);

    // 9. Hinged Top Acrylic Lid & Brass Handle
    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, CEIL_Y + 0.03, -BOX_D / 2);
    boxAssembly.add(lidPivot);

    const lidGlassGeo = new THREE.PlaneGeometry(BOX_W - 0.14, BOX_D - 0.14);
    const lidGlass = new THREE.Mesh(lidGlassGeo, glassMat);
    lidGlass.rotation.x = -Math.PI / 2;
    lidGlass.position.set(0, 0, BOX_D / 2);
    lidGlass.renderOrder = 6;
    lidPivot.add(lidGlass);

    const lidFrameFront = new THREE.Mesh(new THREE.BoxGeometry(BOX_W - 0.08, 0.035, 0.05), brassMat);
    lidFrameFront.position.set(0, 0, BOX_D - 0.03);
    lidPivot.add(lidFrameFront);

    const lidFrameBack = new THREE.Mesh(new THREE.BoxGeometry(BOX_W - 0.08, 0.035, 0.05), brassMat);
    lidFrameBack.position.set(0, 0, 0.03);
    lidPivot.add(lidFrameBack);

    const lidHandle = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 0.08), brassMat);
    lidHandle.position.set(0, 0.035, BOX_D - 0.14);
    lidPivot.add(lidHandle);

    // Tickets Container inside the Chamber
    const ticketsGroup = new THREE.Group();
    boxAssembly.add(ticketsGroup);

    const ticketGeo = new THREE.BoxGeometry(0.84, 0.42, 0.014);
    const ticketEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xe7e2d8,
      roughness: 0.78,
      metalness: 0.05,
    });

    let ticketBodies: TicketBody[] = [];
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const clearTickets = () => {
      for (const body of ticketBodies) {
        ticketsGroup.remove(body.mesh);
        body.textures.forEach((t) => t.dispose());
        body.materials.forEach((m) => m.dispose());
      }
      ticketBodies = [];
    };

    const buildTickets = () => {
      clearTickets();
      const pool = participantsRef.current;
      const gMap = groupNameMapRef.current;
      const count =
        pool.length === 0 ? 10 : Math.min(MAX_POOL_TICKETS, Math.max(12, pool.length));

      // Create up to 16 distinct CanvasTextures to keep GPU upload fast & crisp
      const textureCacheSize = pool.length === 0 ? 4 : Math.min(16, pool.length);
      const cachedTextures: THREE.CanvasTexture[] = [];
      const cachedFaceMats: THREE.MeshStandardMaterial[] = [];

      for (let tIdx = 0; tIdx < textureCacheSize; tIdx++) {
        const entry = pool[tIdx];
        const tex = createTicketTexture(
          entry
            ? {
                name: entry.name,
                ticketNumber: entry.ticketNumber,
                groupName: gMap.get(entry.groupId) ?? 'General',
                detail: entry.detail,
              }
            : {
                name: 'Raffle Ticket',
                ticketNumber: `T-000${tIdx + 1}`,
                groupName: 'Ready',
                detail: 'Add participants to begin',
              },
          tIdx,
          maxAnisotropy,
          false,
        );
        cachedTextures.push(tex);
        cachedFaceMats.push(
          new THREE.MeshStandardMaterial({
            map: tex,
            emissive: new THREE.Color(0xffffff),
            emissiveMap: tex,
            emissiveIntensity: 0.22,
            roughness: 0.82,
            metalness: 0.0,
            envMapIntensity: 0.2,
          }),
        );
      }

      for (let i = 0; i < count; i++) {
        const matIdx = i % cachedFaceMats.length;
        const faceMat = cachedFaceMats[matIdx];
        const mesh = new THREE.Mesh(ticketGeo, [
          ticketEdgeMat,
          ticketEdgeMat,
          ticketEdgeMat,
          ticketEdgeMat,
          faceMat,
          faceMat,
        ]);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;

        // Arrange calmly in a natural layered pile on the velvet floor
        const cols = 4;
        const col = i % cols;
        const row = Math.floor(i / cols) % 3;
        const layer = Math.floor(i / 12);

        const rx = -1.02 + col * 0.68 + (Math.random() - 0.5) * 0.28;
        const rz = -0.68 + row * 0.68 + (Math.random() - 0.5) * 0.24;
        const ry = FLOOR_Y + 0.04 + layer * 0.055 + Math.random() * 0.02;

        const restPos = new THREE.Vector3(rx, ry, rz);
        const restRot = new THREE.Euler(
          -Math.PI / 2 + (Math.random() - 0.5) * 0.22,
          (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 0.22,
        );

        mesh.position.copy(restPos);
        mesh.rotation.copy(restRot);
        ticketsGroup.add(mesh);

        ticketBodies.push({
          mesh,
          textures: i < cachedTextures.length ? [cachedTextures[i]] : [],
          materials: i < cachedFaceMats.length ? [cachedFaceMats[i]] : [],
          restPos,
          restRot,
          pos: restPos.clone(),
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 2.5,
            1.5 + Math.random() * 2.0,
            (Math.random() - 0.5) * 2.5,
          ),
          rot: restRot.clone(),
          angVel: new THREE.Vector3(
            (Math.random() - 0.5) * 6,
            (Math.random() - 0.5) * 6,
            (Math.random() - 0.5) * 6,
          ),
          phaseA: Math.random() * Math.PI * 2,
          phaseB: Math.random() * Math.PI * 2,
          orbitSpeed: (Math.random() > 0.5 ? 1 : -1) * (2.8 + Math.random() * 2.0),
        });
      }
    };

    rebuildTicketsFnRef.current = buildTickets;
    buildTickets();

    // Hero Winning 3D Tickets (supports 1 centered winner or 2 side-by-side winners)
    const heroTicketGeo = new THREE.BoxGeometry(2.6, 1.3, 0.032);
    const heroEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xd4a942,
      roughness: 0.22,
      metalness: 0.88,
    });
    const heroGlowTex = createHeroGlowTexture();
    const heroGlowGeo = new THREE.PlaneGeometry(4.2, 2.5);

    interface HeroSlot {
      mesh: THREE.Mesh;
      faceMat: THREE.MeshBasicMaterial;
      glowMat: THREE.MeshBasicMaterial;
      texture: THREE.CanvasTexture | null;
      currentPos: THREE.Vector3;
      currentScale: number;
    }

    const createHeroSlot = (index: number): HeroSlot => {
      const faceMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(heroTicketGeo, [
        heroEdgeMat,
        heroEdgeMat,
        heroEdgeMat,
        heroEdgeMat,
        faceMat,
        faceMat,
      ]);
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.renderOrder = 10 + index * 2;

      const glowMat = new THREE.MeshBasicMaterial({
        map: heroGlowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
      });
      const glowMesh = new THREE.Mesh(heroGlowGeo, glowMat);
      glowMesh.position.set(0, 0, -0.06);
      glowMesh.renderOrder = 9 + index * 2;
      mesh.add(glowMesh);

      scene.add(mesh);

      return {
        mesh,
        faceMat,
        glowMat,
        texture: null,
        currentPos: new THREE.Vector3(0, 1.4, 0),
        currentScale: 0.36,
      };
    };

    const heroSlots: HeroSlot[] = [createHeroSlot(0), createHeroSlot(1)];

    const rebuildHeroWinners = (list: WinnerRecord[]) => {
      const activeList = list.slice(0, 2);
      for (let i = 0; i < heroSlots.length; i++) {
        const slot = heroSlots[i];
        const w = activeList[i] ?? null;

        if (slot.texture) {
          slot.texture.dispose();
          slot.texture = null;
        }

        if (!w) {
          slot.faceMat.map = null;
          slot.faceMat.needsUpdate = true;
          slot.mesh.visible = false;
          continue;
        }

        slot.texture = createTicketTexture(
          {
            name: w.name,
            ticketNumber: w.ticketNumber,
            groupName: w.groupName,
            detail: w.detail,
            prize: w.prize,
          },
          i,
          maxAnisotropy,
          true,
          activeList.length > 1 ? HERO_ACCENT_COLORS[i] : undefined,
        );
        slot.faceMat.map = slot.texture;
        slot.faceMat.needsUpdate = true;
        slot.currentPos.set(activeList.length > 1 ? (i === 0 ? -0.35 : 0.35) : 0, 1.4, 0);
        slot.currentScale = 0.32;
        slot.mesh.position.copy(slot.currentPos);
        slot.mesh.scale.setScalar(slot.currentScale);
        slot.mesh.rotation.set(0, 0, 0);
        slot.mesh.visible = true;
      }
    };

    rebuildHeroWinnersFnRef.current = rebuildHeroWinners;
    rebuildHeroWinners(winnersRef.current);

    // Interactive OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.4, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 9.5;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.update();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ResizeObserver for crisp layout transitions (e.g. Presenter Mode toggle)
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(entry.contentRect.width, 320);
        const h = Math.max(entry.contentRect.height, 320);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    // Animation & Physics Loop
    const clock = new THREE.Clock();
    let frameId = 0;
    let isDisposed = false;
    let lidAngle = 0;
    let camTargetY = 1.4;
    let prevPhase: DrawPhase = phaseRef.current;

    // Redraw canvas textures cleanly once Google Fonts (Manrope / JetBrains Mono) finish loading
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (isDisposed) return;
        buildTickets();
        if (winnersRef.current.length > 0) {
          rebuildHeroWinners(winnersRef.current);
        }
      });
    }

    const innerHalfW = BOX_W / 2 - 0.42;
    const innerHalfD = BOX_D / 2 - 0.42;
    const innerMinY = FLOOR_Y + 0.16;
    const innerMaxY = CEIL_Y - 0.22;

    function afterDraw(cb: () => void) {
      if (isDisposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (isDisposed) return;

      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const currentPhase = phaseRef.current;

      // Kick upward impulse the moment COUNTDOWN starts
      if (currentPhase === 'COUNTDOWN' && prevPhase !== 'COUNTDOWN') {
        for (const body of ticketBodies) {
          body.vel.set(
            (Math.random() - 0.5) * 6.5,
            4.8 + Math.random() * 3.4,
            (Math.random() - 0.5) * 6.5,
          );
          body.angVel.set(
            (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 14,
          );
        }
      }
      prevPhase = currentPhase;

      // Blower nozzle glow & lid articulation
      const targetGlow = currentPhase === 'COUNTDOWN' ? 1.45 : 0;
      nozzleGlowMat.emissiveIntensity = THREE.MathUtils.damp(
        nozzleGlowMat.emissiveIntensity,
        targetGlow,
        6,
        delta,
      );

      const targetLidAngle = currentPhase === 'REVEALED' ? -Math.PI * 0.42 : 0;
      lidAngle = THREE.MathUtils.damp(lidAngle, targetLidAngle, 5.5, delta);
      lidPivot.rotation.x = lidAngle;

      camTargetY = THREE.MathUtils.damp(camTargetY, 1.4, 4.5, delta);
      controls.target.y = camTargetY;
      controls.update();

      // Update tickets inside the box
      if (currentPhase === 'COUNTDOWN') {
        const leftRatio = Math.max(0.25, remainingMsRef.current / 6000);
        const energy = 0.85 + 0.55 * leftRatio;

        for (const body of ticketBodies) {
          // Brisk vortex swirl force around box center + buoyant air turbulence
          const angle = Math.atan2(body.pos.z, body.pos.x);
          const swirlForce = body.orbitSpeed * 7.2 * energy;
          const tx = -Math.sin(angle) * swirlForce;
          const tz = Math.cos(angle) * swirlForce;

          const liftTarget = FLOOR_Y + 1.12 + Math.sin(elapsed * 4.2 + body.phaseA) * 0.72;
          const fy =
            (liftTarget - body.pos.y) * 12.5 + Math.cos(elapsed * 6.0 + body.phaseB) * 5.8;

          // Gentle inward centering so tickets stay nicely inside chamber
          const centerPullX = -body.pos.x * 1.9;
          const centerPullZ = -body.pos.z * 1.9;

          body.vel.x += (tx + centerPullX) * delta;
          body.vel.y += fy * delta;
          body.vel.z += (tz + centerPullZ) * delta;

          // Lighter air drag for livelier speed
          const damping = Math.exp(-1.15 * delta);
          body.vel.multiplyScalar(damping);

          body.pos.addScaledVector(body.vel, delta);

          // Elastic containment inside acrylic walls
          if (body.pos.x > innerHalfW) {
            body.pos.x = innerHalfW;
            body.vel.x = -Math.abs(body.vel.x) * 0.84;
          } else if (body.pos.x < -innerHalfW) {
            body.pos.x = -innerHalfW;
            body.vel.x = Math.abs(body.vel.x) * 0.84;
          }
          if (body.pos.z > innerHalfD) {
            body.pos.z = innerHalfD;
            body.vel.z = -Math.abs(body.vel.z) * 0.84;
          } else if (body.pos.z < -innerHalfD) {
            body.pos.z = -innerHalfD;
            body.vel.z = Math.abs(body.vel.z) * 0.84;
          }
          if (body.pos.y > innerMaxY) {
            body.pos.y = innerMaxY;
            body.vel.y = -Math.abs(body.vel.y) * 0.82;
          } else if (body.pos.y < innerMinY) {
            body.pos.y = innerMinY;
            body.vel.y = Math.abs(body.vel.y) * 0.9 + 1.8;
          }

          body.rot.x += body.angVel.x * delta * 1.35 * energy;
          body.rot.y += body.angVel.y * delta * 1.35 * energy;
          body.rot.z += body.angVel.z * delta * 1.35 * energy;

          body.mesh.position.copy(body.pos);
          body.mesh.rotation.copy(body.rot);
        }
      } else {
        // IDLE or REVEALED: tickets gently settle back onto the velvet floor
        for (const body of ticketBodies) {
          body.pos.x = THREE.MathUtils.damp(body.pos.x, body.restPos.x, 4.5, delta);
          body.pos.y = THREE.MathUtils.damp(body.pos.y, body.restPos.y, 4.5, delta);
          body.pos.z = THREE.MathUtils.damp(body.pos.z, body.restPos.z, 4.5, delta);

          body.rot.x = THREE.MathUtils.damp(body.rot.x, body.restRot.x, 4.5, delta);
          body.rot.y = THREE.MathUtils.damp(body.rot.y, body.restRot.y, 4.5, delta);
          body.rot.z = THREE.MathUtils.damp(body.rot.z, body.restRot.z, 4.5, delta);

          body.mesh.position.copy(body.pos);
          body.mesh.position.y += Math.sin(elapsed * 1.4 + body.phaseA) * 0.004;
          body.mesh.rotation.copy(body.rot);
        }
      }

      // Hero Winning 3D Tickets float, center-screen highlight & presentation
      const activeWinnersCount = Math.min(2, winnersRef.current.length);
      if (currentPhase === 'REVEALED' && activeWinnersCount > 0) {
        camera.getWorldDirection(_camForward);
        _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
        _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

        const isDual = activeWinnersCount === 2;
        const isPortraitStack = isDual && camera.aspect < 1.02;

        // Compute distance & scale so single or dual tickets fit crisply with breathing room
        const dist = isDual ? 3.55 : 2.95;
        let targetScale: number;
        if (!isDual) {
          targetScale = camera.aspect < 1.48 ? Math.max(0.55, camera.aspect / 1.48) : 1.0;
        } else if (isPortraitStack) {
          targetScale = Math.min(0.68, Math.max(0.46, camera.aspect * 0.72));
        } else {
          // Side-by-side layout: two 2.6-wide tickets + gap
          const maxFitScale = (camera.aspect * 2.15) / 5.75;
          targetScale = Math.min(0.76, Math.max(0.44, maxFitScale));
        }

        const halfWidth = 1.3 * targetScale;
        const halfHeight = 0.65 * targetScale;
        const spreadX = halfWidth + 0.16 * targetScale;
        const spreadY = halfHeight + 0.14 * targetScale;

        for (let i = 0; i < heroSlots.length; i++) {
          const slot = heroSlots[i];
          if (i >= activeWinnersCount) {
            slot.mesh.visible = false;
            continue;
          }

          slot.mesh.visible = true;
          _heroTargetPos.copy(camera.position).addScaledVector(_camForward, dist);

          if (isDual) {
            const sign = i === 0 ? -1 : 1;
            if (isPortraitStack) {
              // Ticket 1 (Members) on top, Ticket 2 (Invites) below
              _heroTargetPos.addScaledVector(_camUp, -sign * spreadY);
            } else {
              // Ticket 1 (Members) on left, Ticket 2 (Invites) on right
              _heroTargetPos.addScaledVector(_camRight, sign * spreadX);
            }
          }

          const bobPhase = elapsed * 2.0 + i * 1.15;
          _heroTargetPos.addScaledVector(_camUp, Math.sin(bobPhase) * 0.025);

          slot.currentPos.x = THREE.MathUtils.damp(slot.currentPos.x, _heroTargetPos.x, 5.5, delta);
          slot.currentPos.y = THREE.MathUtils.damp(slot.currentPos.y, _heroTargetPos.y, 5.5, delta);
          slot.currentPos.z = THREE.MathUtils.damp(slot.currentPos.z, _heroTargetPos.z, 5.5, delta);
          slot.mesh.position.copy(slot.currentPos);

          slot.currentScale = THREE.MathUtils.damp(slot.currentScale, targetScale, 5.8, delta);
          slot.mesh.scale.setScalar(slot.currentScale);

          // Keep ticket planes parallel to screen for zero perspective blur
          slot.mesh.quaternion.copy(camera.quaternion);
          const tilt = Math.sin(elapsed * 1.35 + i * 1.6) * (isDual ? 0.01 : 0.012);
          _eulerZero.set(0, 0, tilt);
          _targetQuat.setFromEuler(_eulerZero);
          slot.mesh.quaternion.multiply(_targetQuat);
        }
      } else {
        for (const slot of heroSlots) {
          slot.mesh.visible = false;
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      frameId = requestAnimationFrame(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();

      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      clearTickets();
      ticketGeo.dispose();
      ticketEdgeMat.dispose();

      for (const slot of heroSlots) {
        if (slot.texture) slot.texture.dispose();
        slot.faceMat.dispose();
        slot.glowMat.dispose();
      }
      heroTicketGeo.dispose();
      heroEdgeMat.dispose();
      heroGlowTex.dispose();
      heroGlowGeo.dispose();

      floorGeo.dispose();
      floorMat.dispose();
      shadowTex.dispose();
      contactShadowGeo.dispose();
      contactShadowMat.dispose();

      boxAssembly.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });

      slateMat.dispose();
      brassMat.dispose();
      velvetMat.dispose();
      nozzleGlowMat.dispose();
      glassMat.dispose();
      envTarget.dispose();

      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center rounded-xl border border-slate-200 bg-[#F1F3F6] p-8 text-center">
        <p className="font-display text-xl font-bold text-slate-900">
          3D Raffle Box Preview Unavailable
        </p>
        <p className="mt-2 max-w-md text-sm text-slate-600">
          Your browser could not initialize WebGL. Draws and countdowns will still run normally.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="h-full w-full cursor-grab active:cursor-grabbing select-none"
      aria-label="Interactive 3D Raffle Draw Box"
    />
  );
}
