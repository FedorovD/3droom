import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { SceneNavigationAdapter } from '../apartmentPlan';
import type { PersistedCameraState } from '../../state/storage';
import type { GyroPanoramaController } from '../vrPanorama';

export interface CameraTransition {
  active: boolean;
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

interface CameraMotionOptions {
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  nav: SceneNavigationAdapter;
  savedCam: PersistedCameraState;
  startFov: number;
  walkMarker: THREE.Object3D;
  getEyeHeight: () => number;
  onRoomChange: (room: string) => void;
  isSoftwareGl: boolean;
}

export function createCameraMotion({
  camera, controls, nav, savedCam, startFov, walkMarker, getEyeHeight, onRoomChange, isSoftwareGl,
}: CameraMotionOptions) {
  const _goalPos = new THREE.Vector3();
  const _goalTarget = new THREE.Vector3();
  const _walkForward = new THREE.Vector3();
  const _walkRight = new THREE.Vector3();

  const savedWalkSafe = savedCam.walk
    ? nav.resolveWalkCollision(savedCam.walk.x, savedCam.walk.z)
    : null;
  const defaultWalkVp = nav.vrViewpoints[0];

  // First-person walkthrough state
  const walkState = {
    x: savedWalkSafe ? savedWalkSafe.x : defaultWalkVp.x,
    z: savedWalkSafe ? savedWalkSafe.z : defaultWalkVp.z,
    eyeY: getEyeHeight(),
    yaw: savedCam.walk?.yaw ?? defaultWalkVp.initialYaw,
    pitch: savedCam.walk?.pitch ?? 0,
    targetYaw: savedCam.walk?.yaw ?? defaultWalkVp.initialYaw,
    targetPitch: savedCam.walk?.pitch ?? 0,
    vx: 0,
    vz: 0,
    bobPhase: 0,
    clickTarget: null as { x: number; z: number } | null,
    stuckTime: 0,
    keys: new Set<string>(),
    isDragging: false,
    dragMoved: false,
    downX: 0,
    downY: 0,
    lastX: 0,
    lastY: 0,
    pointerId: null as number | null,
    lastRoom: '',
  };

  // Shared by the panoramic camera and the WebXR rig.
  const panoState = {
    x: defaultWalkVp.x,
    z: defaultWalkVp.z,
    yaw: defaultWalkVp.initialYaw,
    prevOrbitFov: startFov,
    isDragging: false,
    lastX: 0,
    lastY: 0,
    pointerId: null as number | null,
  };

  function setWalkMode(enabled: boolean, transition: CameraTransition, activePreset: string) {
    walkState.keys.clear();
    walkState.isDragging = false;
    walkState.pointerId = null;
    walkState.clickTarget = null;
    walkState.vx = 0;
    walkState.vz = 0;
    walkState.stuckTime = 0;
    walkMarker.visible = false;

    if (enabled) {
      transition.active = false;
      controls.enabled = false;
      const pose = nav.getInitialWalkPose(
        camera.position,
        controls.target,
        activePreset
      );
      walkState.x = pose.x;
      walkState.z = pose.z;
      walkState.eyeY = getEyeHeight();
      walkState.yaw = pose.yaw;
      walkState.targetYaw = pose.yaw;
      walkState.pitch = pose.pitch;
      walkState.targetPitch = pose.pitch;
      walkState.bobPhase = 0;

      camera.rotation.order = 'YXZ';
      camera.position.set(walkState.x, walkState.eyeY, walkState.z);
      camera.rotation.set(walkState.pitch, walkState.yaw, 0, 'YXZ');
      camera.fov = 60;
      camera.updateProjectionMatrix();

      const room = nav.getRoomNameAt(walkState.x, walkState.z);
      walkState.lastRoom = room;
      onRoomChange(room);
    } else {
      // Place OrbitControls target directly ahead of current walk look direction
      _walkForward.set(
        -Math.sin(walkState.yaw) * Math.cos(walkState.pitch),
        Math.sin(walkState.pitch),
        -Math.cos(walkState.yaw) * Math.cos(walkState.pitch)
      );
      controls.target.copy(camera.position).addScaledVector(_walkForward, 1.6);
      controls.enabled = true;
      controls.update();
    }
  }

  function updateWalk(dt: number): boolean {
    let needsMoreFrames = false;
    const keys = walkState.keys;
    const fwd =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const str =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const turn = (keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0);

    if (turn !== 0) {
      walkState.targetYaw += turn * 1.65 * dt;
      needsMoreFrames = true;
    }

    // Smooth look damping
    if (isSoftwareGl) {
      walkState.yaw = walkState.targetYaw;
      walkState.pitch = walkState.targetPitch;
    } else {
      const lookLambda = 18;
      walkState.yaw = THREE.MathUtils.damp(
        walkState.yaw,
        walkState.targetYaw,
        lookLambda,
        dt
      );
      walkState.pitch = THREE.MathUtils.damp(
        walkState.pitch,
        walkState.targetPitch,
        lookLambda,
        dt
      );
      if (
        Math.abs(walkState.targetYaw - walkState.yaw) > 0.0006 ||
        Math.abs(walkState.targetPitch - walkState.pitch) > 0.0006
      ) {
        needsMoreFrames = true;
      }
    }

    // Compute desired walk velocity
    let desVx = 0;
    let desVz = 0;
    const moveSpeed =
      keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.65 : 1.65;

    if (fwd !== 0 || str !== 0) {
      // Manual keyboard movement cancels floor click-to-walk target
      if (walkState.clickTarget) {
        walkState.clickTarget = null;
        walkMarker.visible = false;
      }
      _walkForward.set(-Math.sin(walkState.yaw), 0, -Math.cos(walkState.yaw));
      _walkRight.set(Math.cos(walkState.yaw), 0, -Math.sin(walkState.yaw));
      desVx = _walkForward.x * fwd + _walkRight.x * str;
      desVz = _walkForward.z * fwd + _walkRight.z * str;
      const len = Math.hypot(desVx, desVz) || 1;
      desVx = (desVx / len) * moveSpeed;
      desVz = (desVz / len) * moveSpeed;
      needsMoreFrames = true;
    } else if (walkState.clickTarget) {
      const tx = walkState.clickTarget.x - walkState.x;
      const tz = walkState.clickTarget.z - walkState.z;
      const dist = Math.hypot(tx, tz);
      if (dist < 0.14) {
        walkState.clickTarget = null;
        walkMarker.visible = false;
      } else {
        const approachSpeed = Math.min(1.9, Math.max(0.55, dist * 2.4));
        desVx = (tx / dist) * approachSpeed;
        desVz = (tz / dist) * approachSpeed;
        needsMoreFrames = true;
      }
    }

    // Smooth velocity damping
    if (isSoftwareGl) {
      walkState.vx = desVx;
      walkState.vz = desVz;
    } else {
      const velLambda = fwd !== 0 || str !== 0 || walkState.clickTarget ? 11 : 10;
      walkState.vx = THREE.MathUtils.damp(walkState.vx, desVx, velLambda, dt);
      walkState.vz = THREE.MathUtils.damp(walkState.vz, desVz, velLambda, dt);
    }

    const prevX = walkState.x;
    const prevZ = walkState.z;
    const stepX = walkState.x + walkState.vx * dt;
    const stepZ = walkState.z + walkState.vz * dt;
    const resolved = nav.resolveWalkCollision(stepX, stepZ);
    walkState.x = resolved.x;
    walkState.z = resolved.z;

    const movedDist = Math.hypot(walkState.x - prevX, walkState.z - prevZ);
    const actualSpeed = dt > 1e-4 ? movedDist / dt : 0;

    // Cancel click-to-walk if blocked by a wall
    if (walkState.clickTarget) {
      if (actualSpeed < 0.12) {
        walkState.stuckTime += dt;
        if (walkState.stuckTime > 0.3) {
          walkState.clickTarget = null;
          walkMarker.visible = false;
        }
      } else {
        walkState.stuckTime = 0;
      }
    }

    // Subtle natural eye-level walking cadence (only when moving on real GPU)
    const walkBaseEyeY = getEyeHeight();
    if (!isSoftwareGl && actualSpeed > 0.18) {
      walkState.bobPhase += dt * Math.min(actualSpeed * 4.5, 11);
      const targetEyeY = walkBaseEyeY + Math.sin(walkState.bobPhase) * 0.015;
      walkState.eyeY = THREE.MathUtils.damp(walkState.eyeY, targetEyeY, 12, dt);
    } else {
      walkState.eyeY = THREE.MathUtils.damp(
        walkState.eyeY,
        walkBaseEyeY,
        10,
        dt
      );
    }

    const velMag = Math.hypot(walkState.vx, walkState.vz);
    if (
      velMag > 0.015 ||
      Math.abs(walkState.eyeY - walkBaseEyeY) > 0.001
    ) {
      needsMoreFrames = true;
    }

    camera.position.set(walkState.x, walkState.eyeY, walkState.z);
    camera.rotation.set(walkState.pitch, walkState.yaw, 0, 'YXZ');

    const room = nav.getRoomNameAt(walkState.x, walkState.z);
    if (room !== walkState.lastRoom) {
      walkState.lastRoom = room;
      onRoomChange(room);
    }
    return needsMoreFrames;
  }

  function updateOrbit(dt: number, tr: CameraTransition): boolean {
    let needsMoreFrames = false;
    if (tr.active) {
      _goalPos.set(tr.pos[0], tr.pos[1], tr.pos[2]);
      _goalTarget.set(tr.target[0], tr.target[1], tr.target[2]);

      if (isSoftwareGl) {
        camera.position.copy(_goalPos);
        controls.target.copy(_goalTarget);
        camera.fov = tr.fov;
        camera.updateProjectionMatrix();
        tr.active = false;
      } else {
        const lambda = 7.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _goalPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _goalPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _goalPos.z, lambda, dt);

        controls.target.x = THREE.MathUtils.damp(controls.target.x, _goalTarget.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _goalTarget.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _goalTarget.z, lambda, dt);

        const nextFov = THREE.MathUtils.damp(camera.fov, tr.fov, lambda, dt);
        if (Math.abs(nextFov - camera.fov) > 0.01) {
          camera.fov = nextFov;
          camera.updateProjectionMatrix();
        }

        const posDist = camera.position.distanceTo(_goalPos);
        const tgtDist = controls.target.distanceTo(_goalTarget);
        if (
          posDist < 0.008 &&
          tgtDist < 0.008 &&
          Math.abs(camera.fov - tr.fov) < 0.08
        ) {
          camera.position.copy(_goalPos);
          controls.target.copy(_goalTarget);
          camera.fov = tr.fov;
          camera.updateProjectionMatrix();
          tr.active = false;
        } else {
          needsMoreFrames = true;
        }
      }
    }

    const didControlMove = controls.update();
    if (didControlMove && !isSoftwareGl) {
      needsMoreFrames = true;
    }
    return needsMoreFrames;
  }

  function updatePanorama(dt: number, gyro: GyroPanoramaController): boolean {
    camera.position.set(panoState.x, getEyeHeight(), panoState.z);
    return gyro.updateCamera(camera, dt, isSoftwareGl);
  }

  return {
    walkState, panoState, savedWalkSafe, setWalkMode, updateWalk, updateOrbit, updatePanorama,
  };
}

export type CameraMotion = ReturnType<typeof createCameraMotion>;
