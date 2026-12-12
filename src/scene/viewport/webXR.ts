import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { BathroomSceneController } from '../buildBathroom';
import { createVrFootprintIndicator, createVrHandController, type AvatarHeightCm } from '../vrAvatar';
import type { GyroPanoramaController } from '../vrPanorama';
import type { CameraMotion } from './cameraMotion';

const VR_ARC_SEGMENTS = 24;
const VR_COLOR_VALID = 0x9cb8a4;
const VR_COLOR_INVALID = 0xd47a7a;

/** Create the rig before the first shader compilation, in the original scene order. */
export function createXrRig(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  // VR Rig + Oculus Quest 2 parabolic teleport arc, floor reticle & subtle controller pointers
  const vrRig = new THREE.Group();
  vrRig.name = 'VRRig';
  vrRig.userData.ignoreRaycast = true;
  scene.add(vrRig);

  const vrTeleportMarker = new THREE.Group();
  vrTeleportMarker.name = 'VRTeleportMarker';
  vrTeleportMarker.visible = false;
  vrTeleportMarker.userData.ignoreRaycast = true;

  const vrTeleportGeo = new THREE.RingGeometry(0.175, 0.235, 36);
  const vrTeleportMat = new THREE.MeshBasicMaterial({
    color: VR_COLOR_VALID,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const vrTeleportRing = new THREE.Mesh(vrTeleportGeo, vrTeleportMat);
  vrTeleportRing.rotation.x = -Math.PI / 2;
  vrTeleportRing.position.y = 0.018;
  vrTeleportRing.userData.ignoreRaycast = true;
  vrTeleportMarker.add(vrTeleportRing);

  const vrTeleportDotGeo = new THREE.CircleGeometry(0.068, 24);
  const vrTeleportDotMat = new THREE.MeshBasicMaterial({
    color: VR_COLOR_VALID,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const vrTeleportDot = new THREE.Mesh(vrTeleportDotGeo, vrTeleportDotMat);
  vrTeleportDot.rotation.x = -Math.PI / 2;
  vrTeleportDot.position.y = 0.02;
  vrTeleportDot.userData.ignoreRaycast = true;
  vrTeleportMarker.add(vrTeleportDot);
  scene.add(vrTeleportMarker);

  const vrArcPositions = new Float32Array((VR_ARC_SEGMENTS + 1) * 3);
  const vrArcPosAttr = new THREE.BufferAttribute(vrArcPositions, 3);
  vrArcPosAttr.setUsage(THREE.DynamicDrawUsage);
  const vrTeleportArcGeo = new THREE.BufferGeometry();
  vrTeleportArcGeo.setAttribute('position', vrArcPosAttr);
  const vrTeleportArcMat = new THREE.LineBasicMaterial({
    color: VR_COLOR_VALID,
    transparent: true,
    opacity: 0.92,
  });
  const vrTeleportArc = new THREE.Line(vrTeleportArcGeo, vrTeleportArcMat);
  vrTeleportArc.name = 'VRTeleportArc';
  vrTeleportArc.frustumCulled = false;
  vrTeleportArc.visible = false;
  vrTeleportArc.userData.ignoreRaycast = true;
  scene.add(vrTeleportArc);

  const vrRayGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -0.24),
  ]);
  const vrRayMat = new THREE.LineBasicMaterial({
    color: VR_COLOR_VALID,
    transparent: true,
    opacity: 0.42,
  });
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const xrControllers = [renderer.xr.getController(0), renderer.xr.getController(1)];
  const xrCtrlHandedness: Array<'left' | 'right' | 'none' | null> = [null, null];
  const xrHands = [
    createVrHandController('left', maxAniso),
    createVrHandController('right', maxAniso),
  ];
  const xrControllerLines = xrControllers.map((ctrl, idx) => {
    const line = new THREE.Line(vrRayGeo, vrRayMat);
    line.name = 'VRControllerTip';
    line.visible = false;
    line.userData.ignoreRaycast = true;
    ctrl.add(line);

    xrHands[idx].group.visible = false;
    ctrl.add(xrHands[idx].group);

    vrRig.add(ctrl);
    return line;
  });

  // Subtle VR floor clearance ring beneath the user's head during Quest 2 sessions
  const vrFootprint = createVrFootprintIndicator();
  scene.add(vrFootprint.group);

  function dispose() {
    scene.remove(vrRig, vrTeleportMarker, vrTeleportArc, vrFootprint.group);
    vrTeleportGeo.dispose();
    vrTeleportMat.dispose();
    vrTeleportDotGeo.dispose();
    vrTeleportDotMat.dispose();
    vrTeleportArcGeo.dispose();
    vrTeleportArcMat.dispose();
    vrRayGeo.dispose();
    vrRayMat.dispose();
    xrHands[0].dispose();
    xrHands[1].dispose();
    vrFootprint.dispose();
  }

  return {
    vrRig, vrTeleportMarker, vrTeleportRing, vrTeleportMat, vrTeleportDotMat,
    vrArcPositions, vrArcPosAttr, vrTeleportArcGeo, vrTeleportArcMat, vrTeleportArc,
    xrControllers, xrCtrlHandedness, xrHands, xrControllerLines, vrFootprint,
    dispose,
  };
}

interface WebXROptions {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  container: HTMLElement;
  bathroom: BathroomSceneController;
  rig: ReturnType<typeof createXrRig>;
  panoState: CameraMotion['panoState'];
  gyroController: GyroPanoramaController;
  getEyeHeight: () => number;
  getAvatarHeight: () => AvatarHeightCm;
  getPreset: () => string;
  getViewpoint: () => string;
  selectViewpoint: (id: string) => void;
  isPanorama: () => boolean;
  isWalking: () => boolean;
  onRoomChange: (room: string) => void;
  onSessionChange: (active: boolean) => void;
  requestRender: () => void;
  shadowDirtyRef: { current: boolean };
  recordFrameFps: (now: number, drawStart: number) => void;
  resetFrameFps: () => void;
  getDisplayedFps: () => number;
}

export function createWebXR({
  renderer, camera, controls, container, bathroom, rig, panoState, gyroController,
  getEyeHeight, getAvatarHeight, getPreset, getViewpoint, selectViewpoint,
  isPanorama, isWalking, onRoomChange, onSessionChange, requestRender, shadowDirtyRef,
  recordFrameFps, resetFrameFps, getDisplayedFps,
}: WebXROptions) {
  const {
    vrRig, vrTeleportMarker, vrTeleportRing, vrTeleportMat, vrTeleportDotMat,
    vrArcPositions, vrArcPosAttr, vrTeleportArcGeo, vrTeleportArcMat, vrTeleportArc,
    xrControllers, xrCtrlHandedness, xrHands, xrControllerLines, vrFootprint,
  } = rig;
  const nav = bathroom.navigation;
  const navColliders = nav.colliders;
  let disposed = false;
  const _upAxis = new THREE.Vector3(0, 1, 0);
  const _xrTempMat4 = new THREE.Matrix4();
  const _xrRayOrigin = new THREE.Vector3();
  const _xrRayDir = new THREE.Vector3();
  const _xrHeadPos = new THREE.Vector3();
  const _xrLocalHeadPos = new THREE.Vector3();
  const _xrLocalHeadQuat = new THREE.Quaternion();
  const _xrHeadQuat = new THREE.Quaternion();
  const _xrLocalCtrlPos = new THREE.Vector3();
  const _xrLocalCtrlQuat = new THREE.Quaternion();
  const _xrForward = new THREE.Vector3();
  const _xrRight = new THREE.Vector3();
  const _xrArcPrev = new THREE.Vector3();
  const _xrArcCurr = new THREE.Vector3();

  const xrOptions = new URLSearchParams(window.location.search);
  const xrScale = xrOptions.get('xrScale') === '0.8' ? 0.8 : 1;
  const xrStats = xrOptions.get('xrStats') === '1';
  let lastXrStatsMs = 0;
  const xrPointLights = xrOptions.get('xrLights') !== 'off';
  type RateAwareSession = XRSession & {
    frameRate?: number;
    supportedFrameRates?: Float32Array;
    updateTargetFrameRate?: (rate: number) => Promise<void>;
  };
  let xrPresenting = false;
  let activeXrSession: RateAwareSession | null = null;
  let xrHasLocalHeadPose = false;
  let xrNeedsInitialAlign = false;
  let xrTeleportValid = false;
  let xrTeleportArmed = false;
  let xrTeleportX = panoState.x;
  let xrTeleportZ = panoState.z;
  let xrWalkVx = 0;
  let xrWalkVz = 0;
  let xrSnapReady = true;
  let xrCycleBtnLatch = false;
  let xrActiveAimCtrl = 1;
  let xrLastRoom = '';
  let xrLastTime = performance.now();

  // Authoritative world head pose from vrRig.matrixWorld + XRFrame viewerPose (never stale ArrayCamera)
  const refreshXrWorldHead = () => {
    vrRig.updateMatrixWorld(true);
    if (xrHasLocalHeadPose) {
      _xrHeadPos.copy(_xrLocalHeadPos).applyMatrix4(vrRig.matrixWorld);
      _xrHeadQuat.copy(vrRig.quaternion).multiply(_xrLocalHeadQuat);
    } else {
      _xrHeadPos.set(vrRig.position.x, getEyeHeight(), vrRig.position.z);
      _xrHeadQuat.copy(vrRig.quaternion);
    }
  };

  const teleportXrHeadTo = (targetX: number, targetZ: number, nextYaw?: number) => {
    const safe = nav.resolveWalkCollision(targetX, targetZ);
    if (nextYaw !== undefined) {
      vrRig.rotation.set(0, nextYaw, 0);
    }
    refreshXrWorldHead();
    vrRig.position.x += safe.x - _xrHeadPos.x;
    vrRig.position.z += safe.z - _xrHeadPos.z;
    refreshXrWorldHead();
    panoState.x = _xrHeadPos.x;
    panoState.z = _xrHeadPos.z;
    xrWalkVx = 0;
    xrWalkVz = 0;
    const room = nav.getRoomNameAt(panoState.x, panoState.z);
    if (room !== xrLastRoom) {
      xrLastRoom = room;
      onRoomChange(room);
    }
    shadowDirtyRef.current = true;
  };

  const isPointBlockedByWall = (x: number, z: number): boolean => {
    for (let i = 0; i < navColliders.length; i++) {
      const b = navColliders[i];
      if (x >= b.x0 + 0.01 && x <= b.x1 - 0.01 && z >= b.z0 + 0.01 && z <= b.z1 - 0.01) {
        return true;
      }
    }
    return false;
  };

  // Track controller handedness so teleport arc attaches to the right hand (or active hand)
  const handleXrConnected = (ctrlIdx: number) => (event: { data?: XRInputSource }) => {
    const hand = event.data?.handedness ?? 'none';
    xrCtrlHandedness[ctrlIdx] = hand;
    if (hand === 'right' || xrCtrlHandedness[xrActiveAimCtrl] !== 'right') {
      xrActiveAimCtrl = ctrlIdx;
    }
    xrHands[ctrlIdx].setHandedness(hand === 'left' ? 'left' : 'right');
    xrHands[ctrlIdx].group.visible = xrPresenting;
    xrControllerLines[ctrlIdx].visible = xrPresenting;
  };

  const handleXrDisconnected = (ctrlIdx: number) => () => {
    xrCtrlHandedness[ctrlIdx] = null;
    xrHands[ctrlIdx].group.visible = false;
    xrControllerLines[ctrlIdx].visible = false;
    if (xrActiveAimCtrl === ctrlIdx) {
      const other = ctrlIdx === 0 ? 1 : 0;
      if (xrCtrlHandedness[other] !== null) {
        xrActiveAimCtrl = other;
      }
    }
  };

  // Quest 2 Controller trigger -> instant floor teleport to aimed valid point
  const handleXrSelectStart = (ctrlIdx: number) => () => {
    if (!xrPresenting) return;
    // Right controller (or active aim controller) trigger teleports when aiming at valid floor
    if (xrCtrlHandedness[ctrlIdx] === 'right' || xrCtrlHandedness[xrActiveAimCtrl] !== 'right') {
      xrActiveAimCtrl = ctrlIdx;
    }
    if (xrTeleportValid) {
      xrTeleportArmed = false;
      teleportXrHeadTo(xrTeleportX, xrTeleportZ);
    }
  };

  const xrConnectedHandlers = [handleXrConnected(0), handleXrConnected(1)];
  const xrDisconnectedHandlers = [handleXrDisconnected(0), handleXrDisconnected(1)];
  const xrSelectHandlers = [handleXrSelectStart(0), handleXrSelectStart(1)];
  xrControllers[0].addEventListener('connected', xrConnectedHandlers[0]);
  xrControllers[1].addEventListener('connected', xrConnectedHandlers[1]);
  xrControllers[0].addEventListener('disconnected', xrDisconnectedHandlers[0]);
  xrControllers[1].addEventListener('disconnected', xrDisconnectedHandlers[1]);
  xrControllers[0].addEventListener('selectstart', xrSelectHandlers[0]);
  xrControllers[1].addEventListener('selectstart', xrSelectHandlers[1]);

  // Dedicated 72/90Hz stereoscopic WebXR frame loop (active ONLY while Quest 2 VR session is presenting)
  const xrRenderFrame = (now: number, frame?: XRFrame) => {
    if (disposed || !xrPresenting) return;
    const dt = Math.min(Math.max((now - xrLastTime) / 1000, 0.001), 0.05);
    xrLastTime = now;

    const session = renderer.xr.getSession();
    const refSpace = renderer.xr.getReferenceSpace();

    // 1. Read authoritative current-frame headset pose directly from WebXR frame
    if (frame && refSpace) {
      const viewerPose = frame.getViewerPose(refSpace);
      if (viewerPose) {
        const lp = viewerPose.transform.position;
        const lo = viewerPose.transform.orientation;
        _xrLocalHeadPos.set(lp.x, lp.y, lp.z);
        _xrLocalHeadQuat.set(lo.x, lo.y, lo.z, lo.w);
        xrHasLocalHeadPose = true;
      }
    }

    refreshXrWorldHead();

    // On first valid XR pose, center user's actual eyes on the chosen room viewpoint
    if (xrNeedsInitialAlign && xrHasLocalHeadPose) {
      xrNeedsInitialAlign = false;
      teleportXrHeadTo(panoState.x, panoState.z, panoState.yaw);
    }

    if (session) {
      let leftX = 0;
      let leftY = 0;
      let rightX = 0;
      let rightY = 0;
      let leftTrigger = 0;
      let leftGrip = 0;
      let rightTrigger = 0;
      let rightGrip = 0;
      let hasRightController = false;
      let cyclePressed = false;
      let aimInputSource: XRInputSource | null = null;

      for (let i = 0; i < session.inputSources.length; i++) {
        const src = session.inputSources[i];
        const gp = src.gamepad;

        if (src.handedness === 'right') {
          hasRightController = true;
          aimInputSource = src;
        } else if (!aimInputSource && src.targetRayMode === 'tracked-pointer') {
          aimInputSource = src;
        }

        if (!gp || !gp.axes) continue;

        // Quest 2 Touch thumbsticks map to axes[2] (X) and axes[3] (Y)
        const axX = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] ?? 0;
        const axY = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] ?? 0;
        const trigVal = gp.buttons[0]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);
        const gripVal = gp.buttons[1]?.value ?? (gp.buttons[1]?.pressed ? 1 : 0);

        if (src.handedness === 'left') {
          leftX = axX;
          leftY = axY;
          leftTrigger = trigVal;
          leftGrip = gripVal;
        } else if (src.handedness === 'right') {
          rightX = axX;
          rightY = axY;
          rightTrigger = trigVal;
          rightGrip = gripVal;
        } else if (!hasRightController) {
          leftX = axX;
          leftY = axY;
          leftTrigger = trigVal;
          leftGrip = gripVal;
        }

        // Button A / X (index 4 on Quest 2 Touch) cycles apartment room viewpoints
        if (gp.buttons.length > 4 && gp.buttons[4]?.pressed) {
          cyclePressed = true;
        }
      }

      // 2. Left thumbstick -> smooth Walk-Mode-like locomotion along headset gaze with wall collision
      const rawMag = Math.hypot(leftX, leftY);
      let targetVx = 0;
      let targetVz = 0;
      if (rawMag > 0.18) {
        const normMag = Math.min(1, (rawMag - 0.18) / (1 - 0.18));
        const curvedMag = Math.pow(normMag, 1.35);
        const inputRight = (leftX / rawMag) * curvedMag;
        const inputFwd = (-leftY / rawMag) * curvedMag;

        _xrForward.set(0, 0, -1).applyQuaternion(_xrHeadQuat);
        _xrForward.y = 0;
        if (_xrForward.lengthSq() > 1e-5) {
          _xrForward.normalize();
          _xrRight.crossVectors(_xrForward, _upAxis).normalize();
          const maxWalkSpeed = 1.65;
          targetVx = (_xrForward.x * inputFwd + _xrRight.x * inputRight) * maxWalkSpeed;
          targetVz = (_xrForward.z * inputFwd + _xrRight.z * inputRight) * maxWalkSpeed;
        }
      }

      xrWalkVx = THREE.MathUtils.damp(xrWalkVx, targetVx, 11, dt);
      xrWalkVz = THREE.MathUtils.damp(xrWalkVz, targetVz, 11, dt);
      if (Math.hypot(xrWalkVx, xrWalkVz) < 0.004) {
        xrWalkVx = 0;
        xrWalkVz = 0;
      }

      if (xrWalkVx !== 0 || xrWalkVz !== 0) {
        const desiredX = _xrHeadPos.x + xrWalkVx * dt;
        const desiredZ = _xrHeadPos.z + xrWalkVz * dt;
        const safe = nav.resolveWalkCollision(desiredX, desiredZ);
        vrRig.position.x += safe.x - _xrHeadPos.x;
        vrRig.position.z += safe.z - _xrHeadPos.z;
        refreshXrWorldHead();
        panoState.x = _xrHeadPos.x;
        panoState.z = _xrHeadPos.z;
        const room = nav.getRoomNameAt(panoState.x, panoState.z);
        if (room !== xrLastRoom) {
          xrLastRoom = room;
          onRoomChange(room);
        }
      }

      // 3. Right thumbstick UP -> parabolic floor teleport aim; release stick -> teleport!
      //    Right thumbstick LEFT/RIGHT (when not pushing up) -> 30° snap-turn around head
      const pushingTeleportUp = rightY < -0.5 && Math.abs(rightX) < 0.62;
      const previewingTeleport = rightY < -0.26 && Math.abs(rightX) < 0.68;
      const canceledTeleport = rightY > 0.45;

      if (pushingTeleportUp) {
        xrTeleportArmed = true;
      } else if (canceledTeleport) {
        xrTeleportArmed = false;
      }

      // Snap-turn only when NOT aiming teleport
      if (!xrTeleportArmed && rightY > -0.35) {
        if (Math.abs(rightX) > 0.65 && xrSnapReady) {
          xrSnapReady = false;
          const angle = rightX > 0 ? -Math.PI / 6 : Math.PI / 6;
          const headX = _xrHeadPos.x;
          const headZ = _xrHeadPos.z;
          vrRig.rotation.y += angle;
          refreshXrWorldHead();
          vrRig.position.x += headX - _xrHeadPos.x;
          vrRig.position.z += headZ - _xrHeadPos.z;
          refreshXrWorldHead();
          const safeAfterTurn = nav.resolveWalkCollision(_xrHeadPos.x, _xrHeadPos.z);
          vrRig.position.x += safeAfterTurn.x - _xrHeadPos.x;
          vrRig.position.z += safeAfterTurn.z - _xrHeadPos.z;
          refreshXrWorldHead();
          panoState.x = _xrHeadPos.x;
          panoState.z = _xrHeadPos.z;
          shadowDirtyRef.current = true;
        } else if (Math.abs(rightX) < 0.25) {
          xrSnapReady = true;
        }
      }

      // 4. A / X button cycles curated room viewpoints cleanly inside the apartment
      if (cyclePressed && !xrCycleBtnLatch) {
        xrCycleBtnLatch = true;
        xrTeleportArmed = false;
        const idx = nav.vrViewpoints.findIndex((v) => v.id === getViewpoint());
        const nextVp = nav.vrViewpoints[(idx + 1) % nav.vrViewpoints.length];
        selectViewpoint(nextVp.id);
      } else if (!cyclePressed) {
        xrCycleBtnLatch = false;
      }

      // 5. Parabolic floor teleport arc from right controller (or active tracked controller)
      xrTeleportValid = false;
      let hasAimOrigin = false;
      let hitSomething = false;
      let hitX = 0;
      let hitZ = 0;

      if (frame && refSpace && aimInputSource?.targetRaySpace) {
        const rayPose = frame.getPose(aimInputSource.targetRaySpace, refSpace);
        if (rayPose) {
          const p = rayPose.transform.position;
          const o = rayPose.transform.orientation;
          _xrLocalCtrlPos.set(p.x, p.y, p.z);
          _xrLocalCtrlQuat.set(o.x, o.y, o.z, o.w);
          _xrRayOrigin.copy(_xrLocalCtrlPos).applyMatrix4(vrRig.matrixWorld);
          _xrRayDir
            .set(0, 0, -1)
            .applyQuaternion(_xrLocalCtrlQuat)
            .applyQuaternion(vrRig.quaternion)
            .normalize();
          hasAimOrigin = true;
        }
      }

      if (!hasAimOrigin && session.inputSources.length > 0) {
        const rightIdx = xrCtrlHandedness[0] === 'right' ? 0 : xrCtrlHandedness[1] === 'right' ? 1 : xrActiveAimCtrl;
        const aimCtrl = xrControllers[rightIdx] ?? xrControllers[0];
        if (aimCtrl) {
          _xrTempMat4.identity().extractRotation(aimCtrl.matrixWorld);
          _xrRayOrigin.setFromMatrixPosition(aimCtrl.matrixWorld);
          _xrRayDir.set(0, 0, -1).applyMatrix4(_xrTempMat4).normalize();
          hasAimOrigin = true;
        }
      }

      if (hasAimOrigin) {
        xrControllerLines[0].visible = xrCtrlHandedness[0] !== null;
        xrControllerLines[1].visible = xrCtrlHandedness[1] !== null;

        const speed0 = 6.2;
        const gravity = -9.8;
        const stepDt = 0.062;
        const vx = _xrRayDir.x * speed0;
        const vy = _xrRayDir.y * speed0;
        const vz = _xrRayDir.z * speed0;

        let blockedByWall = false;
        let arcEndIdx = VR_ARC_SEGMENTS;
        _xrArcPrev.copy(_xrRayOrigin);
        vrArcPositions[0] = _xrRayOrigin.x;
        vrArcPositions[1] = _xrRayOrigin.y;
        vrArcPositions[2] = _xrRayOrigin.z;

        for (let s = 1; s <= VR_ARC_SEGMENTS; s++) {
          const t = s * stepDt;
          const px = _xrRayOrigin.x + vx * t;
          const py = _xrRayOrigin.y + vy * t + 0.5 * gravity * t * t;
          const pz = _xrRayOrigin.z + vz * t;
          _xrArcCurr.set(px, py, pz);

          // Stop arc if it hits a solid architectural wall mid-flight
          if (
            s >= 2 &&
            py > 0.04 &&
            py < 2.65 &&
            Math.hypot(px - _xrRayOrigin.x, pz - _xrRayOrigin.z) > 0.22 &&
            isPointBlockedByWall(px, pz)
          ) {
            blockedByWall = true;
            hitSomething = true;
            hitX = px;
            hitZ = pz;
            arcEndIdx = s;
            vrArcPositions[s * 3] = px;
            vrArcPositions[s * 3 + 1] = py;
            vrArcPositions[s * 3 + 2] = pz;
            break;
          }

          // Intersect walkable floor plane y = 0.018
          if (py <= 0.018 && _xrArcPrev.y > 0.018) {
            const frac = (_xrArcPrev.y - 0.018) / Math.max(_xrArcPrev.y - py, 1e-4);
            hitX = _xrArcPrev.x + (px - _xrArcPrev.x) * frac;
            hitZ = _xrArcPrev.z + (pz - _xrArcPrev.z) * frac;
            hitSomething = true;
            arcEndIdx = s;
            vrArcPositions[s * 3] = hitX;
            vrArcPositions[s * 3 + 1] = 0.018;
            vrArcPositions[s * 3 + 2] = hitZ;
            break;
          }

          vrArcPositions[s * 3] = px;
          vrArcPositions[s * 3 + 1] = Math.max(0.018, py);
          vrArcPositions[s * 3 + 2] = pz;
          _xrArcPrev.copy(_xrArcCurr);
        }

        if (hitSomething && !blockedByWall) {
          const distFromHead = Math.hypot(hitX - _xrHeadPos.x, hitZ - _xrHeadPos.z);
          if (distFromHead > 0.18 && distFromHead < 9.5 && nav.isInsideApartment(hitX, hitZ)) {
            const safe = nav.resolveWalkCollision(hitX, hitZ);
            const shift = Math.hypot(safe.x - hitX, safe.z - hitZ);
            if (shift < 0.34 && nav.isInsideApartment(safe.x, safe.z)) {
              xrTeleportValid = true;
              xrTeleportX = safe.x;
              xrTeleportZ = safe.z;
            }
          }
        }

        // Release right thumbstick after pushing UP -> execute teleport immediately!
        if (xrTeleportArmed && rightY > -0.24) {
          xrTeleportArmed = false;
          if (xrTeleportValid) {
            teleportXrHeadTo(xrTeleportX, xrTeleportZ);
          }
        }

        // Visual feedback: full bright parabolic arc & floor ring when pushing right stick up;
        // subtle aiming dot when pointing at valid floor while browsing
        const showFullTeleportUi = xrTeleportArmed || previewingTeleport;
        if (showFullTeleportUi) {
          vrTeleportArcGeo.setDrawRange(0, arcEndIdx + 1);
          vrArcPosAttr.needsUpdate = true;
          const colorHex = xrTeleportValid ? VR_COLOR_VALID : VR_COLOR_INVALID;
          vrTeleportArcMat.color.setHex(colorHex);
          vrTeleportArcMat.opacity = xrTeleportValid ? 0.92 : 0.65;
          vrTeleportArc.visible = true;

          vrTeleportMat.color.setHex(colorHex);
          vrTeleportMat.opacity = xrTeleportValid ? 0.92 : 0.58;
          vrTeleportDotMat.color.setHex(colorHex);
          vrTeleportDotMat.opacity = xrTeleportValid ? 0.55 : 0.32;
          vrTeleportRing.visible = true;
          vrTeleportMarker.visible = hitSomething;
          if (xrTeleportValid) {
            vrTeleportMarker.position.set(xrTeleportX, 0, xrTeleportZ);
          } else if (hitSomething) {
            vrTeleportMarker.position.set(hitX, 0, hitZ);
          }
        } else {
          vrTeleportArc.visible = false;
          if (xrTeleportValid) {
            vrTeleportDotMat.color.setHex(VR_COLOR_VALID);
            vrTeleportDotMat.opacity = 0.35;
            vrTeleportRing.visible = false;
            vrTeleportMarker.position.set(xrTeleportX, 0, xrTeleportZ);
            vrTeleportMarker.visible = true;
          } else {
            vrTeleportMarker.visible = false;
          }
        }
      } else {
        vrTeleportArc.visible = false;
        vrTeleportMarker.visible = false;
      }

      // 6. Animate stylized VR hands (finger curl on trigger/grip, pointer when aiming teleport)
      const activeRoomName = xrLastRoom || nav.getRoomNameAt(_xrHeadPos.x, _xrHeadPos.z);
      for (let c = 0; c < 2; c++) {
        const hand = xrCtrlHandedness[c];
        const isConnected = hand !== null;
        xrHands[c].group.visible = isConnected;
        if (!isConnected) continue;
        const isLeft = hand === 'left';
        const isAimHand =
          (xrTeleportArmed || previewingTeleport) &&
          (hand === 'right' || (xrCtrlHandedness[0] !== 'right' && xrCtrlHandedness[1] !== 'right' && c === xrActiveAimCtrl));
        xrHands[c].setPose(
          isLeft ? leftTrigger : rightTrigger,
          isLeft ? leftGrip : rightGrip,
          isAimHand,
          dt
        );
        if (isLeft) {
          xrHands[c].setWristInfo(activeRoomName, getAvatarHeight());
        } else {
          xrHands[c].setWristFps(getDisplayedFps(), activeXrSession?.frameRate ?? 0);
        }
      }
    }

    // 7. Keep personal VR floor clearance ring aligned directly under headset gaze
    vrFootprint.group.visible = true;
    vrFootprint.group.position.set(_xrHeadPos.x, 0, _xrHeadPos.z);
    _xrForward.set(0, 0, -1).applyQuaternion(_xrHeadQuat);
    if (Math.hypot(_xrForward.x, _xrForward.z) > 1e-4) {
      vrFootprint.group.rotation.y = Math.atan2(-_xrForward.x, -_xrForward.z);
    }

    const doorMoved = bathroom.updateBalconyDoor(true, _xrHeadPos, dt, false);
    const cutawayChanged = bathroom.updateCutaway('interior', _xrHeadPos, getPreset());
    if ((cutawayChanged || doorMoved || shadowDirtyRef.current) && renderer.shadowMap.enabled) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirtyRef.current = false;
    }

    const xrDrawStart = performance.now();
    renderer.render(bathroom.scene, camera);
    recordFrameFps(now, xrDrawStart);
    if (xrStats && now - lastXrStatsMs >= 1000) {
      lastXrStatsMs = now;
      const { calls, triangles } = renderer.info.render;
      console.info('[WebXR]', {
        room: nav.getRoomNameAt(_xrHeadPos.x, _xrHeadPos.z),
        hz: activeXrSession?.frameRate, fps: getDisplayedFps(), calls, triangles,
        framebufferScale: xrScale, pointLights: xrPointLights, doorMoved,
      });
    }
  };

  const enterWebXR = async (): Promise<boolean> => {
    try {
      const xrNav = navigator as Navigator & {
        xr?: {
          requestSession: (
            mode: string,
            opts?: { optionalFeatures?: string[] }
          ) => Promise<XRSession>;
        };
      };
      if (!xrNav.xr) return false;
      if (activeXrSession) return true;

      let useFloorSpace = true;
      let session: RateAwareSession;
      try {
        session = await xrNav.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
        });
      } catch {
        useFloorSpace = false;
        session = await xrNav.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local'],
        });
      }

      activeXrSession = session;
      xrPresenting = true;
      xrHasLocalHeadPose = false;
      xrNeedsInitialAlign = true;
      xrTeleportValid = false;
      xrTeleportArmed = false;
      xrWalkVx = 0;
      xrWalkVz = 0;
      xrSnapReady = true;
      xrLastRoom = '';
      xrLastTime = performance.now();
      gyroController.stop();
      controls.enabled = false;
      bathroom.wallHover.clearHover();

      renderer.xr.enabled = true;
      renderer.xr.setFramebufferScaleFactor(xrScale);
      renderer.xr.setReferenceSpaceType(useFloorSpace ? 'local-floor' : 'local');

      const safe = nav.resolveWalkCollision(panoState.x, panoState.z);
      panoState.x = safe.x;
      panoState.z = safe.z;
      vrRig.position.set(safe.x, useFloorSpace ? 0 : getEyeHeight(), safe.z);
      vrRig.rotation.set(0, panoState.yaw, 0);
      vrRig.add(camera);
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, 0, 0);
      vrRig.updateMatrixWorld(true);
      vrFootprint.group.visible = true;
      xrHands[0].group.visible = xrCtrlHandedness[0] !== null;
      xrHands[1].group.visible = xrCtrlHandedness[1] !== null;

      session.addEventListener('end', () => {
        xrPresenting = false;
        resetFrameFps();
        bathroom.setPointLightsEnabled(true);
        activeXrSession = null;
        xrHasLocalHeadPose = false;
        xrNeedsInitialAlign = false;
        xrTeleportValid = false;
        xrTeleportArmed = false;
        xrWalkVx = 0;
        xrWalkVz = 0;
        vrTeleportArc.visible = false;
        vrTeleportMarker.visible = false;
        vrFootprint.group.visible = false;
        xrControllerLines[0].visible = false;
        xrControllerLines[1].visible = false;
        xrHands[0].group.visible = false;
        xrHands[1].group.visible = false;
        renderer.setAnimationLoop(null);
        renderer.xr.enabled = false;

        // Restore camera back into root scene at final VR world position
        bathroom.scene.add(camera);
        const finalPos = nav.resolveWalkCollision(panoState.x, panoState.z);
        camera.position.set(finalPos.x, getEyeHeight(), finalPos.z);
        camera.aspect =
          (container.clientWidth || window.innerWidth) /
          (container.clientHeight || window.innerHeight);
        camera.fov = isPanorama() ? 72 : Math.max(35, Math.min(65, panoState.prevOrbitFov || 48));
        camera.updateProjectionMatrix();

        onSessionChange(false);
        if (isPanorama()) {
          void gyroController.start(panoState.yaw);
        } else if (!isWalking()) {
          controls.enabled = true;
          controls.update();
        }
        shadowDirtyRef.current = true;
        requestRender();
      });

      await renderer.xr.setSession(session);
      if (activeXrSession !== session) return false;
      resetFrameFps();
      bathroom.setPointLightsEnabled(xrPointLights);
      if (session.supportedFrameRates?.includes(90) && session.updateTargetFrameRate) {
        void session.updateTargetFrameRate(90).catch((err) => {
          console.warn('XR refresh rate request failed:', err);
        });
      }
      onSessionChange(true);
      renderer.setAnimationLoop(xrRenderFrame);
      return true;
    } catch (err) {
      console.warn('WebXR session failed to start:', err);
      xrPresenting = false;
      activeXrSession = null;
      renderer.xr.enabled = false;
      return false;
    }
  };

  const exitWebXR = async (): Promise<void> => {
    if (activeXrSession) {
      await activeXrSession.end().catch(() => {});
    }
  };

  function dispose() {
    disposed = true;
    if (activeXrSession) {
      void activeXrSession.end().catch(() => {});
    }
    renderer.setAnimationLoop(null);
    xrControllers[0].removeEventListener('connected', xrConnectedHandlers[0]);
    xrControllers[1].removeEventListener('connected', xrConnectedHandlers[1]);
    xrControllers[0].removeEventListener('disconnected', xrDisconnectedHandlers[0]);
    xrControllers[1].removeEventListener('disconnected', xrDisconnectedHandlers[1]);
    xrControllers[0].removeEventListener('selectstart', xrSelectHandlers[0]);
    xrControllers[1].removeEventListener('selectstart', xrSelectHandlers[1]);
    rig.dispose();
  }

  return {
    get presenting() { return xrPresenting; },
    get headPosition() { return _xrHeadPos; },
    teleport: teleportXrHeadTo,
    enterWebXR,
    exitWebXR,
    dispose,
  };
}
