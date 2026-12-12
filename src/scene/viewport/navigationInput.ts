import * as THREE from 'three';
import type { SceneNavigationAdapter } from '../apartmentPlan';
import type { GyroPanoramaController } from '../vrPanorama';
import type { CameraMotion } from './cameraMotion';

interface NavigationInputOptions {
  domEl: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  nav: SceneNavigationAdapter;
  motion: CameraMotion;
  gyroController: GyroPanoramaController;
  walkMarker: THREE.Object3D;
  isVrBrowser: boolean;
  isBlocked: () => boolean;
  isPanorama: () => boolean;
  isWalking: () => boolean;
  isMovingObject: () => boolean;
  tapState: { suppressWalkEvent: PointerEvent | null; lastSelectActionTime: number };
  requestRender: () => void;
}

/** Camera gestures run after the editor has handled object dragging and taps. */
export function createNavigationInput({
  domEl, camera, nav, motion, gyroController, walkMarker, isVrBrowser, isBlocked,
  isPanorama, isWalking, isMovingObject, tapState, requestRender,
}: NavigationInputOptions) {
  const { walkState, panoState } = motion;
  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const _floorHit = new THREE.Vector3();

  const onPointerDown = (e: PointerEvent) => {
    if (isBlocked()) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    if (isPanorama()) {
      panoState.isDragging = true;
      panoState.lastX = e.clientX;
      panoState.lastY = e.clientY;
      panoState.pointerId = e.pointerId;
      domEl.setPointerCapture?.(e.pointerId);
      return;
    }

    if (!isWalking()) return;
    walkState.isDragging = true;
    walkState.dragMoved = false;
    walkState.downX = e.clientX;
    walkState.downY = e.clientY;
    walkState.lastX = e.clientX;
    walkState.lastY = e.clientY;
    walkState.pointerId = e.pointerId;
    domEl.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (isPanorama() && panoState.isDragging) {
      if (panoState.pointerId !== null && e.pointerId !== panoState.pointerId) return;
      const dx = e.clientX - panoState.lastX;
      const dy = e.clientY - panoState.lastY;
      panoState.lastX = e.clientX;
      panoState.lastY = e.clientY;
      const dir = e.pointerType === 'touch' ? 1 : -1;
      gyroController.addLookDelta(dir * dx * 0.0038, dir * dy * 0.0032);
      requestRender();
      return;
    }

    if (!isWalking() || !walkState.isDragging) return;
    if (walkState.pointerId !== null && e.pointerId !== walkState.pointerId) return;

    const dx = e.clientX - walkState.lastX;
    const dy = e.clientY - walkState.lastY;
    walkState.lastX = e.clientX;
    walkState.lastY = e.clientY;

    const walkDragThreshold = isVrBrowser ? 18 : 6;
    if (
      !walkState.dragMoved &&
      Math.hypot(e.clientX - walkState.downX, e.clientY - walkState.downY) > walkDragThreshold
    ) {
      walkState.dragMoved = true;
    }

    const yawSensitivity = 0.0034;
    const pitchSensitivity = 0.0028;
    // Touch screens use drag-the-scene direction (+dx/+dy), while mouse uses direct look (-dx/-dy)
    const dir = e.pointerType === 'touch' ? 1 : -1;
    walkState.targetYaw += dir * dx * yawSensitivity;
    walkState.targetPitch = THREE.MathUtils.clamp(
      walkState.targetPitch + dir * dy * pitchSensitivity,
      -1.26,
      1.26
    );
    requestRender();
  };

  const finishPointer = (e: PointerEvent, allowClickWalk: boolean) => {
    if (panoState.isDragging && (panoState.pointerId === null || e.pointerId === panoState.pointerId)) {
      panoState.isDragging = false;
      panoState.pointerId = null;
      domEl.releasePointerCapture?.(e.pointerId);
      return;
    }
    if (!walkState.isDragging) return;
    if (walkState.pointerId !== null && e.pointerId !== walkState.pointerId) return;
    walkState.isDragging = false;
    walkState.pointerId = null;
    domEl.releasePointerCapture?.(e.pointerId);

    // Quick tap / click on empty floor -> walk smoothly to that spot
    // Suppress when clicking/double-clicking an editable 3D object so opening the object menu never moves the camera
    const suppressClickWalk =
      tapState.suppressWalkEvent === e ||
      performance.now() - tapState.lastSelectActionTime < 260;
    if (tapState.suppressWalkEvent === e) {
      tapState.suppressWalkEvent = null;
    }
    if (
      allowClickWalk &&
      !suppressClickWalk &&
      isWalking() &&
      !walkState.dragMoved &&
      !isMovingObject()
    ) {
      const rect = domEl.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_ndc, camera);
      if (_raycaster.ray.intersectPlane(_floorPlane, _floorHit)) {
        const dist = Math.hypot(_floorHit.x - walkState.x, _floorHit.z - walkState.z);
        if (dist > 0.2 && dist < 16 && nav.isInsideApartment(_floorHit.x, _floorHit.z)) {
          const safe = nav.resolveWalkCollision(_floorHit.x, _floorHit.z);
          walkState.clickTarget = { x: safe.x, z: safe.z };
          walkState.stuckTime = 0;
          walkMarker.position.set(safe.x, 0.012, safe.z);
          walkMarker.visible = true;
          requestRender();
        }
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => finishPointer(e, true);
  const onPointerCancel = (e: PointerEvent) => finishPointer(e, false);

  // Mouse wheel in Walk Mode gently steps forward/backward along horizontal gaze
  const onWheel = (e: WheelEvent) => {
    if (!isWalking()) return;
    e.preventDefault();
    walkState.clickTarget = null;
    walkMarker.visible = false;
    const dir = e.deltaY < 0 ? 1 : -1;
    const impulse = 1.95 * dir;
    walkState.vx += -Math.sin(walkState.yaw) * impulse;
    walkState.vz += -Math.cos(walkState.yaw) * impulse;
    requestRender();
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onWheel };
}
