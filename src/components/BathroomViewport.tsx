import { MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Box,
  Check,
  Move,
  PaintRoller,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBathroomScene, BathroomSceneController } from '../scene/buildBathroom';
import { buildCustomApartmentScene } from '../scene/buildCustomApartment';
import {
  CustomApartmentProject,
  findNearestVrViewpointInList,
  findVrViewpointInList,
} from '../scene/apartmentPlan';
import { DesignConfig } from '../scene/designCatalog';
import {
  CAMERA_PRESETS,
  DimensionMode,
  FloorFinishId,
  LightingMode,
  ViewMode,
} from '../scene/dimensions';
import {
  applyEditableObjectTransform,
  EditableMeta,
  findEditableAncestor,
  getEditableMeta,
  isEffectivelyVisible,
  isPlacedObjectId,
  normalizeRotationDeg,
  ObjectEditsMap,
} from '../scene/editableObjects';
import {
  EditableObjectType,
  getVariantById,
  getVariantsForType,
  getVariantThumbnail,
  VariantShapeSpec,
} from '../scene/objectCatalog';
import {
  loadPersistedCameraState,
  PersistedCameraState,
  savePersistedCameraState,
} from '../state/storage';
import {
  checkImmersiveVrSupport,
  GyroPanoramaController,
  GyroStatus,
} from '../scene/vrPanorama';
import {
  AvatarHeightCm,
  createScaleHumanAvatar,
  createVrFootprintIndicator,
  createVrHandController,
  getAvatarEyeHeightM,
} from '../scene/vrAvatar';
import {
  WALL_PAINT_TEXTURES,
  WallPaintSpec,
  WallPaintTextureId,
} from '../scene/wallPaintSystem';
import {
  createElectricalItemId,
  ELECTRICAL_CATALOG_MAP,
  ELECTRICAL_COLORS,
  ElectricalKind,
  ElectricalOrientation,
  ElectricalRulerInfo,
  ElectricalWallPlacementHit,
  normalizeElectricalColor,
  PlacedElectricalItem,
  resolveElectricalOrientation,
  supportsVerticalOrientation,
} from '../scene/electricalSystem';
import {
  createMeasureRuler,
  formatMeasureDistancePrimary,
  isTopDownCameraView,
  MeasureProjectionMode,
  MeasureRulerHandle,
  MeasureSummary,
} from '../scene/measureRuler';

export interface ElectricalDragSession {
  kind: ElectricalKind;
  color: string;
  orientation?: ElectricalOrientation;
  startX: number;
  startY: number;
  repositionItemId?: string;
}

interface ActivePaintedWallState {
  wallId: string;
  roomName: string;
  wallName: string;
  prevPaint: WallPaintSpec | null;
  appliedPaint: WallPaintSpec;
  anchorWorld: [number, number, number];
}

const SCALE_AVATAR_ID = 'vr_scale_avatar';

export interface VrViewportActions {
  startGyroFromGesture: (viewpointId?: string) => Promise<void>;
  stopGyro: () => void;
  enterWebXR: () => Promise<boolean>;
  exitWebXR: () => Promise<void>;
  toggleFullscreen: () => Promise<boolean>;
}

export interface SpawnPose {
  position: [number, number, number];
  rotY: number;
}

interface BathroomViewportProps {
  customApartment?: CustomApartmentProject | null;
  activePreset: string;
  presetTrigger: number;
  viewMode: ViewMode;
  lightingMode: LightingMode;
  floorFinish: FloorFinishId;
  designConfig: DesignConfig;
  dimensionMode: DimensionMode;
  walkMode: boolean;
  onCurrentRoomChange: (room: string) => void;
  objectEdits: ObjectEditsMap;
  catalogVersion: number;
  onOpenCatalogModal: (
    initialType?: EditableObjectType,
    targetObj?: { id: string; label: string; type: EditableObjectType } | null
  ) => void;
  onMoveObject: (id: string, offset: [number, number, number]) => void;
  onRotateObject: (id: string, rotYDeg: number) => void;
  onReplaceObject: (id: string, variantId: string | null) => void;
  onDeleteObject: (id: string) => void;
  onResetObject: (id: string) => void;
  captureCameraRef?: MutableRefObject<(() => PersistedCameraState) | null>;
  applyCameraRef?: MutableRefObject<
    ((cam: PersistedCameraState, targetWalkMode: boolean) => void) | null
  >;
  restoreCameraOnceRef?: MutableRefObject<PersistedCameraState | null>;
  getSpawnPoseRef?: MutableRefObject<
    ((type: EditableObjectType, shape?: VariantShapeSpec) => SpawnPose) | null
  >;
  focusPlacedObjectRef?: MutableRefObject<((objectId: string) => void) | null>;
  vrPanoMode: boolean;
  vrViewpoint: string;
  vrRecenterTrigger: number;
  onVrGyroStatusChange: (status: GyroStatus) => void;
  onXrSupportChange: (supported: boolean) => void;
  onXrSessionChange: (active: boolean) => void;
  onVrViewpointChange: (id: string) => void;
  vrActionsRef?: MutableRefObject<VrViewportActions | null>;
  avatarVisible: boolean;
  avatarHeightCm: AvatarHeightCm;
  placeAvatarTrigger: number;
  onHideAvatar: () => void;
  paintToolActive: boolean;
  paintToolTexture: WallPaintTextureId;
  paintToolColor: string;
  onSetWallPaint: (wallId: string, spec: WallPaintSpec | null) => void;
  onExitPaintTool: () => void;
  electricalDragSession: ElectricalDragSession | null;
  electricalPlaceKind: ElectricalKind | null;
  electricalDefaultColor: string;
  electricalOrientation: ElectricalOrientation;
  onChangeElectricalOrientation: (orientation: ElectricalOrientation) => void;
  onEndElectricalDrag: (fallbackClickKind: ElectricalKind | null) => void;
  onCancelElectricalPlace: () => void;
  onAddElectricalItem: (item: PlacedElectricalItem) => void;
  onUpdateElectricalItem: (
    id: string,
    patch: Partial<Omit<PlacedElectricalItem, 'id'>>
  ) => void;
  onDeleteElectricalItem: (id: string) => void;
  measureToolActive: boolean;
  onExitMeasureTool: () => void;
}

// Module-scope reusable math helpers (zero GC inside render loop)
const _goalPos = new THREE.Vector3();
const _goalTarget = new THREE.Vector3();
const _walkForward = new THREE.Vector3();
const _walkRight = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _floorHit = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _dragPlane = new THREE.Plane();
const _dragHit = new THREE.Vector3();
const _worldDelta = new THREE.Vector3();
const _localDelta = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _anchorWorld = new THREE.Vector3();
const _anchorNdc = new THREE.Vector3();
const _boxCenter = new THREE.Vector3();
const _expandedHitBox = new THREE.Box3();
const _boxHit = new THREE.Vector3();
const _invParentQuat = new THREE.Quaternion();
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
const VR_ARC_SEGMENTS = 24;
const VR_COLOR_VALID = 0x9cb8a4;
const VR_COLOR_INVALID = 0xd47a7a;

function isMeshTransparent(obj: THREE.Object3D): boolean {
  const mat = (obj as THREE.Mesh).material;
  if (!mat) return false;
  if (Array.isArray(mat)) {
    return mat.length > 0 && mat.every((m) => m.transparent && m.opacity < 0.72);
  }
  return Boolean(mat.transparent && mat.opacity < 0.72);
}

function hasIgnoredAncestor(obj: THREE.Object3D | null): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.userData?.ignoreRaycast) return true;
    cur = cur.parent;
  }
  return false;
}

const WALK_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyE',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
]);

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function getTargetPixelRatio(isSoftwareGl: boolean): number {
  if (isSoftwareGl) return 1;
  const dpr = window.devicePixelRatio || 1;
  return Math.min(dpr, window.innerWidth < 768 ? 1.5 : 1.75);
}

export function BathroomViewport({
  customApartment = null,
  activePreset,
  presetTrigger,
  viewMode,
  lightingMode,
  floorFinish,
  designConfig,
  dimensionMode,
  walkMode,
  onCurrentRoomChange,
  objectEdits,
  catalogVersion,
  onOpenCatalogModal,
  onMoveObject,
  onRotateObject,
  onReplaceObject,
  onDeleteObject,
  onResetObject,
  captureCameraRef,
  applyCameraRef,
  restoreCameraOnceRef,
  getSpawnPoseRef,
  focusPlacedObjectRef,
  vrPanoMode,
  vrViewpoint,
  vrRecenterTrigger,
  onVrGyroStatusChange,
  onXrSupportChange,
  onXrSessionChange,
  onVrViewpointChange,
  vrActionsRef,
  avatarVisible,
  avatarHeightCm,
  placeAvatarTrigger,
  onHideAvatar,
  paintToolActive,
  paintToolTexture,
  paintToolColor,
  onSetWallPaint,
  onExitPaintTool,
  electricalDragSession,
  electricalPlaceKind,
  electricalDefaultColor,
  electricalOrientation,
  onChangeElectricalOrientation,
  onEndElectricalDrag,
  onCancelElectricalPlace,
  onAddElectricalItem,
  onUpdateElectricalItem,
  onDeleteElectricalItem,
  measureToolActive,
  onExitMeasureTool,
}: BathroomViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const paintOverlayRef = useRef<HTMLDivElement | null>(null);
  const electricalOverlayRef = useRef<HTMLDivElement | null>(null);
  const fpsTextRef = useRef<HTMLSpanElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [activePaintedWall, setActivePaintedWall] = useState<ActivePaintedWallState | null>(null);
  const [hoveredPaintWall, setHoveredPaintWall] = useState<{
    wallId: string;
    roomName: string;
    wallName: string;
    blockedReason?: string;
  } | null>(null);

  // Electrical sockets & switches selection, repositioning & live ruler HUD
  const [selectedElectricalId, setSelectedElectricalId] = useState<string | null>(null);
  const [repositionElectricalSession, setRepositionElectricalSession] =
    useState<ElectricalDragSession | null>(null);
  const [activeElectricalRuler, setActiveElectricalRuler] =
    useState<ElectricalRulerInfo | null>(null);
  const [electricalDragChip, setElectricalDragChip] = useState<{
    x: number;
    y: number;
    onWall: boolean;
    label: string;
    color: string;
  } | null>(null);

  // Interactive 3D straight-line tape measure ("Рулетка") HUD state
  const [measureSummary, setMeasureSummary] = useState<MeasureSummary>({
    count: 0,
    hasStartPoint: false,
    active: null,
  });
  const [resolvedMeasureMode, setResolvedMeasureMode] = useState<MeasureProjectionMode>('3d');

  // Double-click selected object state, move mode & replace picker
  const [selectedObj, setSelectedObj] = useState<EditableMeta | null>(null);
  const [moveMode, setMoveMode] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [moveAxis, setMoveAxis] = useState<'xz' | 'y'>('xz');
  const [isDraggingObj, setIsDraggingObj] = useState(false);
  const [rotInputValue, setRotInputValue] = useState('0');
  const [isEditingRot, setIsEditingRot] = useState(false);
  const [avatarRotY, setAvatarRotY] = useState(0);
  const [glbLoadError, setGlbLoadError] = useState('');
  const skipRotBlurCommitRef = useRef(false);

  // Mutable refs so React state updates never recreate the WebGL context
  const controllerRef = useRef<BathroomSceneController | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const domElRef = useRef<HTMLCanvasElement | null>(null);
  const viewModeRef = useRef<ViewMode>(viewMode);
  const dimensionModeRef = useRef<DimensionMode>(dimensionMode);
  const activePresetRef = useRef<string>(activePreset);
  const walkModeRef = useRef<boolean>(walkMode);
  const onRoomChangeRef = useRef(onCurrentRoomChange);
  const objectEditsRef = useRef<ObjectEditsMap>(objectEdits);
  const onMoveObjectRef = useRef(onMoveObject);
  const onRotateObjectRef = useRef(onRotateObject);
  const onReplaceObjectRef = useRef(onReplaceObject);
  const onDeleteObjectRef = useRef(onDeleteObject);
  const onResetObjectRef = useRef(onResetObject);
  const selectedIdRef = useRef<string | null>(null);
  const moveModeRef = useRef<boolean>(false);
  const moveAxisRef = useRef<'xz' | 'y'>('xz');
  const requestRenderRef = useRef<(() => void) | null>(null);
  const syncWalkModeRef = useRef<((enabled: boolean) => void) | null>(null);
  const nudgeSelectedRef = useRef<
    ((worldDx: number, worldDy: number, worldDz: number) => void) | null
  >(null);
  const rotateSelectedRef = useRef<((deltaDeg: number) => void) | null>(null);
  const setSelectedRotationRef = useRef<((targetDeg: number) => void) | null>(null);
  const syncSelectionHighlightRef = useRef<(() => void) | null>(null);
  const shadowDirtyRef = useRef<boolean>(false);
  const vrPanoModeRef = useRef<boolean>(vrPanoMode);
  const vrViewpointRef = useRef<string>(vrViewpoint);
  const onVrGyroStatusRef = useRef(onVrGyroStatusChange);
  const onXrSupportRef = useRef(onXrSupportChange);
  const onXrSessionRef = useRef(onXrSessionChange);
  const onVrViewpointChangeRef = useRef(onVrViewpointChange);
  const syncVrPanoModeRef = useRef<((enabled: boolean) => void) | null>(null);
  const moveVrViewpointRef = useRef<((id: string) => void) | null>(null);
  const recenterVrRef = useRef<(() => void) | null>(null);
  const avatarVisibleRef = useRef<boolean>(avatarVisible);
  const avatarHeightCmRef = useRef<AvatarHeightCm>(avatarHeightCm);
  const onHideAvatarRef = useRef(onHideAvatar);
  const avatarPoseRef = useRef<{ x: number; z: number; rotY: number; placed: boolean }>({
    x: 5.35,
    z: 3.85,
    rotY: 0,
    placed: false,
  });
  const syncAvatarStateRef = useRef<(() => void) | null>(null);
  const placeAvatarBeforeViewRef = useRef<(() => void) | null>(null);
  const paintToolActiveRef = useRef<boolean>(paintToolActive);
  const paintToolSpecRef = useRef<WallPaintSpec>({
    texture: paintToolTexture,
    color: paintToolColor,
  });
  const onSetWallPaintRef = useRef(onSetWallPaint);
  const onExitPaintToolRef = useRef(onExitPaintTool);
  const designConfigRef = useRef<DesignConfig>(designConfig);
  const activePaintedWallRef = useRef<ActivePaintedWallState | null>(null);
  const hoveredPaintWallIdRef = useRef<string | null>(null);
  const electricalDragActiveRef = useRef<boolean>(false);
  const electricalPlaceKindRef = useRef<ElectricalKind | null>(electricalPlaceKind);
  const electricalDefaultColorRef = useRef<string>(electricalDefaultColor);
  const electricalOrientationRef = useRef<ElectricalOrientation>(electricalOrientation);
  const selectedElectricalIdRef = useRef<string | null>(null);
  const onChangeElectricalOrientationRef = useRef(onChangeElectricalOrientation);
  const onEndElectricalDragRef = useRef(onEndElectricalDrag);
  const onCancelElectricalPlaceRef = useRef(onCancelElectricalPlace);
  const onAddElectricalItemRef = useRef(onAddElectricalItem);
  const onUpdateElectricalItemRef = useRef(onUpdateElectricalItem);
  const onDeleteElectricalItemRef = useRef(onDeleteElectricalItem);
  const measureToolActiveRef = useRef<boolean>(measureToolActive);
  const onExitMeasureToolRef = useRef(onExitMeasureTool);
  const measureRulerRef = useRef<MeasureRulerHandle | null>(null);
  const measureModeOverrideRef = useRef<MeasureProjectionMode | null>(null);
  const refreshMeasureHoverRef = useRef<((shiftHeld?: boolean) => void) | null>(null);
  const lastMeasurePointerRef = useRef<{
    clientX: number;
    clientY: number;
    inside: boolean;
    shiftKey: boolean;
  }>({ clientX: 0, clientY: 0, inside: false, shiftKey: false });

  const transitionRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
    fov: number;
  }>({
    active: false,
    pos: CAMERA_PRESETS[0].position,
    target: CAMERA_PRESETS[0].target,
    fov: CAMERA_PRESETS[0].fov,
  });

  useEffect(() => {
    onRoomChangeRef.current = onCurrentRoomChange;
  }, [onCurrentRoomChange]);

  useEffect(() => {
    onMoveObjectRef.current = onMoveObject;
  }, [onMoveObject]);

  useEffect(() => {
    onRotateObjectRef.current = onRotateObject;
  }, [onRotateObject]);

  useEffect(() => {
    onReplaceObjectRef.current = onReplaceObject;
  }, [onReplaceObject]);

  useEffect(() => {
    onDeleteObjectRef.current = onDeleteObject;
  }, [onDeleteObject]);

  useEffect(() => {
    onResetObjectRef.current = onResetObject;
  }, [onResetObject]);

  useEffect(() => {
    onVrGyroStatusRef.current = onVrGyroStatusChange;
  }, [onVrGyroStatusChange]);

  useEffect(() => {
    onXrSupportRef.current = onXrSupportChange;
  }, [onXrSupportChange]);

  useEffect(() => {
    onXrSessionRef.current = onXrSessionChange;
  }, [onXrSessionChange]);

  useEffect(() => {
    onVrViewpointChangeRef.current = onVrViewpointChange;
  }, [onVrViewpointChange]);

  useEffect(() => {
    onHideAvatarRef.current = onHideAvatar;
  }, [onHideAvatar]);

  useEffect(() => {
    onSetWallPaintRef.current = onSetWallPaint;
  }, [onSetWallPaint]);

  useEffect(() => {
    onExitPaintToolRef.current = onExitPaintTool;
  }, [onExitPaintTool]);

  useEffect(() => {
    designConfigRef.current = designConfig;
  }, [designConfig]);

  useEffect(() => {
    onEndElectricalDragRef.current = onEndElectricalDrag;
  }, [onEndElectricalDrag]);

  useEffect(() => {
    onCancelElectricalPlaceRef.current = onCancelElectricalPlace;
  }, [onCancelElectricalPlace]);

  useEffect(() => {
    onAddElectricalItemRef.current = onAddElectricalItem;
  }, [onAddElectricalItem]);

  useEffect(() => {
    onUpdateElectricalItemRef.current = onUpdateElectricalItem;
  }, [onUpdateElectricalItem]);

  useEffect(() => {
    onDeleteElectricalItemRef.current = onDeleteElectricalItem;
  }, [onDeleteElectricalItem]);

  useEffect(() => {
    electricalDefaultColorRef.current = electricalDefaultColor;
  }, [electricalDefaultColor]);

  useEffect(() => {
    electricalOrientationRef.current = electricalOrientation;
  }, [electricalOrientation]);

  useEffect(() => {
    onChangeElectricalOrientationRef.current = onChangeElectricalOrientation;
  }, [onChangeElectricalOrientation]);

  useEffect(() => {
    electricalPlaceKindRef.current = electricalPlaceKind;
    if (electricalPlaceKind) {
      selectedIdRef.current = null;
      moveModeRef.current = false;
      setSelectedObj(null);
      setMoveMode(false);
      setReplaceOpen(false);
      syncSelectionHighlightRef.current?.();
      selectedElectricalIdRef.current = null;
      setSelectedElectricalId(null);
      controllerRef.current?.electrical.setSelectedItemId(null);
      controllerRef.current?.wallHover.clearHover();
    } else if (!electricalDragActiveRef.current) {
      controllerRef.current?.electrical.setPreview(null, null);
      if (selectedElectricalIdRef.current) {
        const ruler =
          controllerRef.current?.electrical.showRulerForItem(selectedElectricalIdRef.current) ??
          null;
        setActiveElectricalRuler(ruler);
      } else {
        setActiveElectricalRuler(null);
      }
    }
    requestRenderRef.current?.();
  }, [electricalPlaceKind]);

  useEffect(() => {
    onExitMeasureToolRef.current = onExitMeasureTool;
  }, [onExitMeasureTool]);

  useEffect(() => {
    measureToolActiveRef.current = measureToolActive;
    if (measureToolActive) {
      selectedIdRef.current = null;
      moveModeRef.current = false;
      setSelectedObj(null);
      setMoveMode(false);
      setReplaceOpen(false);
      syncSelectionHighlightRef.current?.();
      selectedElectricalIdRef.current = null;
      setSelectedElectricalId(null);
      controllerRef.current?.electrical.setSelectedItemId(null);
      controllerRef.current?.electrical.setPreview(null, null);
      controllerRef.current?.electrical.showRulerForItem(null);
      setActiveElectricalRuler(null);
      controllerRef.current?.wallHover.clearHover();
      measureModeOverrideRef.current = null;
      const autoMode: MeasureProjectionMode =
        !walkModeRef.current &&
        (activePresetRef.current === 'plan' ||
          (cameraRef.current ? isTopDownCameraView(cameraRef.current, false) : false))
          ? 'horizontal'
          : '3d';
      setResolvedMeasureMode(autoMode);
    } else {
      measureModeOverrideRef.current = null;
      lastMeasurePointerRef.current.inside = false;
      const cleared = measureRulerRef.current?.clearAll();
      setMeasureSummary(cleared ?? { count: 0, hasStartPoint: false, active: null });
    }
    requestRenderRef.current?.();
  }, [measureToolActive]);

  // Auto-adapt measurement projection when switching between Walk, 3/4, and Top-Down Plan views
  useEffect(() => {
    if (!measureToolActiveRef.current) return;
    measureModeOverrideRef.current = null;
    const autoMode: MeasureProjectionMode =
      !walkMode && activePreset === 'plan' ? 'horizontal' : '3d';
    setResolvedMeasureMode(autoMode);
    refreshMeasureHoverRef.current?.();
  }, [walkMode, activePreset]);

  useEffect(() => {
    paintToolActiveRef.current = paintToolActive;
    if (paintToolActive) {
      // Deselect furniture & electrical fixtures so painting walls has clean focus
      selectedIdRef.current = null;
      moveModeRef.current = false;
      setSelectedObj(null);
      setMoveMode(false);
      setReplaceOpen(false);
      syncSelectionHighlightRef.current?.();
      selectedElectricalIdRef.current = null;
      setSelectedElectricalId(null);
      controllerRef.current?.electrical.setSelectedItemId(null);
      controllerRef.current?.electrical.setPreview(null, null);
      controllerRef.current?.electrical.showRulerForItem(null);
      setActiveElectricalRuler(null);
      controllerRef.current?.wallHover.clearHover();
    } else {
      activePaintedWallRef.current = null;
      hoveredPaintWallIdRef.current = null;
      setActivePaintedWall(null);
      setHoveredPaintWall(null);
      controllerRef.current?.wallPaint.setPreview(null, null);
    }
    requestRenderRef.current?.();
  }, [paintToolActive]);

  // Sync selected electrical fixture 3D highlight & live center-to-edge ruler
  useEffect(() => {
    selectedElectricalIdRef.current = selectedElectricalId;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (selectedElectricalId) {
      selectedIdRef.current = null;
      moveModeRef.current = false;
      setSelectedObj(null);
      setMoveMode(false);
      setReplaceOpen(false);
      syncSelectionHighlightRef.current?.();
      ctrl.electrical.setSelectedItemId(selectedElectricalId);
      if (!electricalDragActiveRef.current) {
        const ruler = ctrl.electrical.showRulerForItem(selectedElectricalId);
        setActiveElectricalRuler(ruler);
      }
    } else {
      ctrl.electrical.setSelectedItemId(null);
      if (!electricalDragActiveRef.current && !electricalPlaceKindRef.current) {
        ctrl.electrical.showRulerForItem(null);
        setActiveElectricalRuler(null);
      }
    }
    requestRenderRef.current?.();
    const raf = requestAnimationFrame(() => requestRenderRef.current?.());
    return () => cancelAnimationFrame(raf);
  }, [selectedElectricalId]);

  // Drag-to-wall session (both new fixtures from ControlDock and repositioning existing ones)
  const activeElectricalDrag = repositionElectricalSession ?? electricalDragSession;
  useEffect(() => {
    electricalDragActiveRef.current = Boolean(activeElectricalDrag);
    if (!activeElectricalDrag) {
      setElectricalDragChip(null);
      return;
    }

    const ctrl = controllerRef.current;
    const cam = cameraRef.current;
    const canvas = domElRef.current;
    if (!ctrl || !cam || !canvas) return;

    const meta = ELECTRICAL_CATALOG_MAP[activeElectricalDrag.kind];
    const canRotate = supportsVerticalOrientation(activeElectricalDrag.kind);
    let dragOrientation: ElectricalOrientation = resolveElectricalOrientation(
      activeElectricalDrag.kind,
      activeElectricalDrag.orientation
    );
    const dragNdc = new THREE.Vector2();
    let maxTravel = 0;
    let lastClientX = activeElectricalDrag.startX;
    let lastClientY = activeElectricalDrag.startY;
    let lastSnapHeights = true;
    let lastHit: ElectricalWallPlacementHit | null = null;
    let finished = false;

    ctrl.wallHover.clearHover();

    const updateAtPointer = (clientX: number, clientY: number, snapHeights: boolean) => {
      lastClientX = clientX;
      lastClientY = clientY;
      lastSnapHeights = snapHeights;
      const dist = Math.hypot(
        clientX - activeElectricalDrag.startX,
        clientY - activeElectricalDrag.startY
      );
      if (dist > maxTravel) maxTravel = dist;

      const rect = canvas.getBoundingClientRect();
      const insideCanvas =
        rect.width > 0 &&
        rect.height > 0 &&
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom;

      if (insideCanvas) {
        dragNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        dragNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        const hit = ctrl.electrical.pickWallPlacementFromNdc(
          dragNdc,
          cam,
          activeElectricalDrag.kind,
          ctrl.scene,
          snapHeights,
          dragOrientation
        );
        if (hit) {
          lastHit = hit;
          ctrl.electrical.setPreview(
            {
              kind: activeElectricalDrag.kind,
              color: activeElectricalDrag.color,
              wallId: hit.wallId,
              u: hit.u,
              y: hit.y,
              orientation: dragOrientation,
            },
            activeElectricalDrag.repositionItemId ?? null
          );
          ctrl.electrical.updateRulerScales(cam);
          setActiveElectricalRuler(hit.ruler);
          setElectricalDragChip({
            x: clientX,
            y: clientY,
            onWall: true,
            label: meta.shortLabel,
            color: activeElectricalDrag.color,
          });
          requestRenderRef.current?.();
          return;
        }
      }

      lastHit = null;
      ctrl.electrical.setPreview(null, activeElectricalDrag.repositionItemId ?? null);
      setActiveElectricalRuler(null);
      setElectricalDragChip({
        x: clientX,
        y: clientY,
        onWall: false,
        label: meta.shortLabel,
        color: activeElectricalDrag.color,
      });
      requestRenderRef.current?.();
    };

    // Initialize chip immediately (if repositioning, preview starts at pointer too)
    if (activeElectricalDrag.repositionItemId) {
      updateAtPointer(activeElectricalDrag.startX, activeElectricalDrag.startY, true);
    } else {
      setElectricalDragChip({
        x: activeElectricalDrag.startX,
        y: activeElectricalDrag.startY,
        onWall: false,
        label: meta.shortLabel,
        color: activeElectricalDrag.color,
      });
    }

    const onMove = (e: PointerEvent) => {
      updateAtPointer(e.clientX, e.clientY, !e.altKey);
    };

    const finishDrag = (commit: boolean) => {
      if (finished) return;
      finished = true;
      electricalDragActiveRef.current = false;
      ctrl.electrical.setPreview(null, null);
      setElectricalDragChip(null);

      if (activeElectricalDrag.repositionItemId) {
        const itemId = activeElectricalDrag.repositionItemId;
        if (commit && lastHit) {
          onUpdateElectricalItemRef.current(itemId, {
            wallId: lastHit.wallId,
            u: Number(lastHit.u.toFixed(4)),
            y: Number(lastHit.y.toFixed(4)),
            ...(canRotate ? { orientation: dragOrientation } : {}),
          });
        }
        setRepositionElectricalSession(null);
        requestAnimationFrame(() => {
          const ruler = ctrl.electrical.showRulerForItem(itemId);
          setActiveElectricalRuler(ruler);
          requestRenderRef.current?.();
        });
      } else {
        if (commit && maxTravel > 8 && lastHit) {
          const newId = createElectricalItemId();
          onAddElectricalItemRef.current({
            id: newId,
            kind: activeElectricalDrag.kind,
            wallId: lastHit.wallId,
            u: Number(lastHit.u.toFixed(4)),
            y: Number(lastHit.y.toFixed(4)),
            color: normalizeElectricalColor(activeElectricalDrag.color),
            ...(dragOrientation === 'vertical' ? { orientation: 'vertical' } : {}),
          });
          setActiveElectricalRuler(null);
          onEndElectricalDragRef.current(null);
        } else {
          setActiveElectricalRuler(null);
          onEndElectricalDragRef.current(commit && maxTravel <= 8 ? activeElectricalDrag.kind : null);
        }
      }
      requestRenderRef.current?.();
    };

    const onUp = (e: PointerEvent) => {
      updateAtPointer(e.clientX, e.clientY, !e.altKey);
      finishDrag(true);
    };
    const onCancel = () => finishDrag(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishDrag(false);
      } else if (e.code === 'KeyR' && canRotate) {
        e.preventDefault();
        dragOrientation = dragOrientation === 'vertical' ? 'horizontal' : 'vertical';
        if (!activeElectricalDrag.repositionItemId) {
          onChangeElectricalOrientationRef.current(dragOrientation);
        }
        updateAtPointer(lastClientX, lastClientY, lastSnapHeights);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKeyDown, { capture: true });

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      if (!finished) {
        electricalDragActiveRef.current = false;
        ctrl.electrical.setPreview(null, null);
        setElectricalDragChip(null);
        requestRenderRef.current?.();
      }
    };
  }, [activeElectricalDrag]);

  useEffect(() => {
    const nextSpec: WallPaintSpec = { texture: paintToolTexture, color: paintToolColor };
    paintToolSpecRef.current = nextSpec;
    if (!paintToolActiveRef.current) return;

    const active = activePaintedWallRef.current;
    if (active) {
      // Live-update the currently clicked wall when user switches color or texture in the palette
      const updated: ActivePaintedWallState = { ...active, appliedPaint: nextSpec };
      activePaintedWallRef.current = updated;
      setActivePaintedWall(updated);
      onSetWallPaintRef.current(active.wallId, nextSpec);
      controllerRef.current?.wallPaint.setPreview(active.wallId, nextSpec, 'selected');
      requestRenderRef.current?.();
    } else if (
      hoveredPaintWallIdRef.current &&
      !hoveredPaintWallIdRef.current.startsWith('blocked:')
    ) {
      controllerRef.current?.wallPaint.setPreview(
        hoveredPaintWallIdRef.current,
        nextSpec,
        'hover'
      );
      requestRenderRef.current?.();
    }
  }, [paintToolTexture, paintToolColor]);

  useEffect(() => {
    const prevVisible = avatarVisibleRef.current;
    avatarVisibleRef.current = avatarVisible;
    avatarHeightCmRef.current = avatarHeightCm;
    if (avatarVisible && !prevVisible && !avatarPoseRef.current.placed) {
      placeAvatarBeforeViewRef.current?.();
    } else {
      syncAvatarStateRef.current?.();
    }
  }, [avatarVisible, avatarHeightCm]);

  useEffect(() => {
    if (placeAvatarTrigger > 0) {
      placeAvatarBeforeViewRef.current?.();
    }
  }, [placeAvatarTrigger]);

  useEffect(() => {
    selectedIdRef.current = selectedObj?.id ?? null;
    setReplaceOpen(false);
    syncSelectionHighlightRef.current?.();
    const raf = requestAnimationFrame(() => requestRenderRef.current?.());
    return () => cancelAnimationFrame(raf);
  }, [selectedObj]);

  useEffect(() => {
    moveModeRef.current = moveMode;
    syncSelectionHighlightRef.current?.();
    const raf = requestAnimationFrame(() => requestRenderRef.current?.());
    return () => cancelAnimationFrame(raf);
  }, [moveMode]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => requestRenderRef.current?.());
    return () => cancelAnimationFrame(raf);
  }, [replaceOpen]);

  useEffect(() => {
    moveAxisRef.current = moveAxis;
  }, [moveAxis]);

  // Sync viewMode ref & re-evaluate cutaway immediately
  useEffect(() => {
    viewModeRef.current = viewMode;
    requestRenderRef.current?.();
  }, [viewMode]);

  // Sync lighting mood
  useEffect(() => {
    controllerRef.current?.setLightingMode(lightingMode);
    requestRenderRef.current?.();
  }, [lightingMode]);

  // Sync apartment floor finish
  useEffect(() => {
    controllerRef.current?.setFloorFinish(floorFinish);
    requestRenderRef.current?.();
  }, [floorFinish]);

  const glbEditCallbacksRef = useRef({
    onAsyncModelApplied: () => {
      setGlbLoadError('');
      syncSelectionHighlightRef.current?.();
      shadowDirtyRef.current = true;
      requestRenderRef.current?.();
      requestAnimationFrame(() => requestRenderRef.current?.());
    },
    onAsyncModelError: (_objectId: string, label: string, message: string) => {
      setGlbLoadError(`Не удалось загрузить GLB «${label}»: ${message}`);
    },
  });

  // Sync apartment wall finish, stretch ceiling & furniture design config
  useEffect(() => {
    objectEditsRef.current = objectEdits;
    controllerRef.current?.setDesignConfig(designConfig);
    controllerRef.current?.setObjectEdits(objectEdits, glbEditCallbacksRef.current);
    // Deselect if the selected object's furniture category was turned off
    if (selectedIdRef.current && controllerRef.current) {
      const candidates = controllerRef.current.getEditableObjects(selectedIdRef.current);
      if (!candidates.some((obj) => isEffectivelyVisible(obj))) {
        setSelectedObj(null);
        setMoveMode(false);
      }
    }
    // Keep selected electrical item & its 3D ruler synchronized with designConfig
    if (selectedElectricalIdRef.current && controllerRef.current) {
      const stillExists = (designConfig.electricalItems ?? []).some(
        (it) => it.id === selectedElectricalIdRef.current
      );
      if (!stillExists) {
        selectedElectricalIdRef.current = null;
        setSelectedElectricalId(null);
        controllerRef.current.electrical.setSelectedItemId(null);
        controllerRef.current.electrical.showRulerForItem(null);
        setActiveElectricalRuler(null);
      } else if (!electricalDragActiveRef.current) {
        controllerRef.current.electrical.setSelectedItemId(selectedElectricalIdRef.current);
        const ruler = controllerRef.current.electrical.showRulerForItem(
          selectedElectricalIdRef.current
        );
        setActiveElectricalRuler(ruler);
      }
    }
    syncSelectionHighlightRef.current?.();
    shadowDirtyRef.current = true;
    requestRenderRef.current?.();
  }, [designConfig]);

  // Sync saved/edited object positions, replacements & deletions (and refresh whenever custom catalog syncs)
  useEffect(() => {
    objectEditsRef.current = objectEdits;
    controllerRef.current?.setObjectEdits(objectEdits, glbEditCallbacksRef.current);
    if (
      selectedIdRef.current &&
      (objectEdits[selectedIdRef.current]?.deleted ||
        (isPlacedObjectId(selectedIdRef.current) && !objectEdits[selectedIdRef.current]))
    ) {
      setSelectedObj(null);
      setMoveMode(false);
    } else if (selectedIdRef.current && isPlacedObjectId(selectedIdRef.current)) {
      const placedObj = controllerRef.current?.getEditableObjects(selectedIdRef.current)?.[0];
      if (placedObj) {
        const meta = getEditableMeta(placedObj);
        if (meta) setSelectedObj((prev) => (prev && prev.id === meta.id && prev.label !== meta.label ? meta : prev));
      }
    }
    syncSelectionHighlightRef.current?.();
    shadowDirtyRef.current = true;
    requestRenderRef.current?.();
    const raf = requestAnimationFrame(() => requestRenderRef.current?.());
    return () => cancelAnimationFrame(raf);
  }, [objectEdits, catalogVersion]);

  // Sync 3D dimensions overlay & interactive wall hover (off / on)
  useEffect(() => {
    dimensionModeRef.current = dimensionMode;
    controllerRef.current?.setDimensionMode(dimensionMode);
    if (dimensionMode === 'off') {
      controllerRef.current?.wallHover.clearHover();
    }
    requestRenderRef.current?.();
  }, [dimensionMode]);

  // Sync walkMode transitions (skip initial mount & external shared-scene camera restoration)
  const didMountWalkRef = useRef(false);
  const suppressWalkSyncRef = useRef(false);
  useEffect(() => {
    walkModeRef.current = walkMode;
    if (!didMountWalkRef.current) {
      didMountWalkRef.current = true;
      return;
    }
    if (suppressWalkSyncRef.current) {
      suppressWalkSyncRef.current = false;
      return;
    }
    syncWalkModeRef.current?.(walkMode);
  }, [walkMode]);

  // Keep activePresetRef in sync without triggering camera animation on shared-scene hydration
  useEffect(() => {
    activePresetRef.current = activePreset;
  }, [activePreset]);

  // Trigger smooth damped camera preset transition ONLY when user explicitly selects a preset
  useEffect(() => {
    if (presetTrigger === 0) return;
    if (walkModeRef.current || vrPanoModeRef.current) return;
    const presets = controllerRef.current?.navigation.cameraPresets ?? CAMERA_PRESETS;
    const preset =
      presets.find((p) => p.id === activePresetRef.current) ?? presets[0];
    if (!preset) return;
    transitionRef.current = {
      active: true,
      pos: preset.position,
      target: preset.target,
      fov: preset.fov,
    };
    requestRenderRef.current?.();
  }, [presetTrigger]);

  // Sync VR 360° panoramic mode entry/exit
  const didMountVrRef = useRef(false);
  useEffect(() => {
    vrPanoModeRef.current = vrPanoMode;
    if (!didMountVrRef.current) {
      didMountVrRef.current = true;
      return;
    }
    syncVrPanoModeRef.current?.(vrPanoMode);
  }, [vrPanoMode]);

  // Move to selected panoramic room viewpoint
  useEffect(() => {
    vrViewpointRef.current = vrViewpoint;
    if (!vrPanoModeRef.current) return;
    moveVrViewpointRef.current?.(vrViewpoint);
  }, [vrViewpoint]);

  // Recenter gyroscope / panoramic heading on demand
  useEffect(() => {
    if (vrRecenterTrigger === 0) return;
    recenterVrRef.current?.();
  }, [vrRecenterTrigger]);

  // Mount Three.js WebGL scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.setPixelRatio(getTargetPixelRatio(isSoftwareGl));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Render shadow map on-demand only when static visibility changes (0.00 ms steady-state shadow cost!)
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );

    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const bathroom = customApartment
      ? buildCustomApartmentScene(customApartment, maxAnisotropy, isSoftwareGl, () => {
          requestRenderRef.current?.();
        })
      : buildBathroomScene(maxAnisotropy, isSoftwareGl, () => {
          requestRenderRef.current?.();
        });
    controllerRef.current = bathroom;

    const nav = bathroom.navigation;
    const navBounds = nav.bounds;
    const navColliders = nav.colliders;
    const getPresetById = (id: string) =>
      nav.cameraPresets.find((p) => p.id === id) ?? nav.cameraPresets[0];
    const getActiveVrVp = (id: string) => findVrViewpointInList(nav.vrViewpoints, id);
    const getNearestVrVp = (x: number, z: number) =>
      findNearestVrViewpointInList(nav.vrViewpoints, x, z);

    if (!avatarPoseRef.current.placed) {
      avatarPoseRef.current.x = navBounds.centerX;
      avatarPoseRef.current.z = navBounds.centerZ;
    }

    // Subtle floor destination ring shown briefly when clicking the floor in Walk Mode
    const walkMarkerGeo = new THREE.RingGeometry(0.11, 0.145, 32);
    const walkMarkerMat = new THREE.MeshBasicMaterial({
      color: 0x9cb8a4,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const walkMarker = new THREE.Mesh(walkMarkerGeo, walkMarkerMat);
    walkMarker.rotation.x = -Math.PI / 2;
    walkMarker.position.y = 0.012;
    walkMarker.visible = false;
    walkMarker.userData.ignoreRaycast = true;
    bathroom.scene.add(walkMarker);

    // 3D wireframe bounding box highlight for double-click selected objects
    const selectionBox = new THREE.Box3();
    const selectionHelper = new THREE.Box3Helper(selectionBox, 0x9cb8a4);
    selectionHelper.visible = false;
    selectionHelper.userData.ignoreRaycast = true;
    const selectionMat = selectionHelper.material as THREE.LineBasicMaterial;
    selectionMat.depthTest = true;
    selectionMat.transparent = true;
    selectionMat.opacity = 0.92;
    bathroom.scene.add(selectionHelper);

    // Interactive 3D Straight-Line Tape Measure ("Рулетка")
    const measureRuler = createMeasureRuler(maxAnisotropy);
    bathroom.scene.add(measureRuler.group);
    measureRulerRef.current = measureRuler;

    // VR Rig + Oculus Quest 2 parabolic teleport arc, floor reticle & subtle controller pointers
    const vrRig = new THREE.Group();
    vrRig.name = 'VRRig';
    vrRig.userData.ignoreRaycast = true;
    bathroom.scene.add(vrRig);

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
    bathroom.scene.add(vrTeleportMarker);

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
    bathroom.scene.add(vrTeleportArc);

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
    bathroom.scene.add(vrFootprint.group);

    // Architectural Scale Human Avatar ("Гость / Масштабная фигура") toggleable in 3D & VR
    const scaleAvatar = createScaleHumanAvatar(avatarHeightCmRef.current);
    scaleAvatar.group.userData.editableId = SCALE_AVATAR_ID;
    scaleAvatar.group.userData.editableLabel = 'Аватар (масштаб)';
    scaleAvatar.group.userData.editableAxes = 'xz';
    scaleAvatar.group.userData.editableType = 'decor';
    scaleAvatar.group.position.set(avatarPoseRef.current.x, 0, avatarPoseRef.current.z);
    scaleAvatar.group.rotation.y = THREE.MathUtils.degToRad(avatarPoseRef.current.rotY);
    scaleAvatar.group.visible = avatarVisibleRef.current;
    bathroom.scene.add(scaleAvatar.group);

    const getEyeHeight = (): number => getAvatarEyeHeightM(avatarHeightCmRef.current);

    // Mandatory Studio PBR Environment Map via RoomEnvironment + PMREMGenerator
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    bathroom.scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const oneShotCam = restoreCameraOnceRef?.current ?? null;
    if (restoreCameraOnceRef) {
      restoreCameraOnceRef.current = null;
    }
    const savedCam: PersistedCameraState =
      oneShotCam ?? (customApartment ? {} : loadPersistedCameraState());
    const initialPreset = getPresetById(activePresetRef.current);
    const startFov = savedCam.orbit?.fov ?? initialPreset.fov;
    const startPos = savedCam.orbit?.position ?? initialPreset.position;
    const startTarget = savedCam.orbit?.target ?? initialPreset.target;

    const camera = new THREE.PerspectiveCamera(
      startFov,
      (container.clientWidth || window.innerWidth) /
        (container.clientHeight || window.innerHeight),
      0.08,
      65
    );
    camera.position.set(...startPos);
    cameraRef.current = camera;
    domElRef.current = renderer.domElement;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...startTarget);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.78;
    controls.minDistance = 0.45;
    controls.maxDistance = Math.max(24, Math.hypot(navBounds.width, navBounds.depth) * 2.4);
    controls.maxPolarAngle = Math.PI * 0.86;
    controls.minPolarAngle = 0.06;
    controls.update();

    if (!isSoftwareGl) {
      renderer.compile(bathroom.scene, camera);
    }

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

    const persistedCamCache: PersistedCameraState = { ...savedCam };
    let lastCamSaveTime = 0;

    // VR 360° panoramic state + WebXR (Oculus Quest 2) session state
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

    // Lightweight zero-GC FPS tracker (measures real active cadence in both desktop & WebXR loops)
    let fpsLastFrameMs = 0;
    let fpsAccumMs = 0;
    let fpsFrameCount = 0;
    let fpsHasRealCadence = false;
    let lastDisplayedFps = -1;
    const resetFrameFps = () => {
      fpsLastFrameMs = 0;
      fpsAccumMs = 0;
      fpsFrameCount = 0;
      fpsHasRealCadence = false;
      lastDisplayedFps = -1;
    };
    const recordFrameFps = (frameNow: number, drawStartMs: number) => {
      const el = fpsTextRef.current;
      const gap = fpsLastFrameMs > 0 ? frameNow - fpsLastFrameMs : 0;
      fpsLastFrameMs = frameNow;

      if (gap > 1 && (xrPresenting || gap < 250)) {
        fpsAccumMs += gap;
        fpsFrameCount += 1;
        if (fpsAccumMs >= 250) {
          const measured = Math.max(1, Math.min(240, Math.round((fpsFrameCount * 1000) / fpsAccumMs)));
          fpsAccumMs = 0;
          fpsFrameCount = 0;
          fpsHasRealCadence = true;
          if (measured !== lastDisplayedFps) {
            lastDisplayedFps = measured;
            if (el) el.textContent = `${measured} FPS`;
          }
        }
      } else {
        fpsAccumMs = 0;
        fpsFrameCount = 0;
        if (!xrPresenting && !fpsHasRealCadence) {
          const drawMs = Math.max(16.67, performance.now() - drawStartMs);
          const est = Math.max(1, Math.min(60, Math.round(1000 / drawMs)));
          if (est !== lastDisplayedFps) {
            lastDisplayedFps = est;
            if (el) el.textContent = `${est} FPS`;
          }
        }
      }
    };

    const gyroController = new GyroPanoramaController({
      onStatusChange: (status) => {
        onVrGyroStatusRef.current(status);
      },
      onSensorUpdate: () => {
        if (vrPanoModeRef.current && !xrPresenting) {
          requestRender();
        }
      },
    });

    // Detect Oculus Quest 2 / WebXR headset support once
    void checkImmersiveVrSupport().then((supported) => {
      if (!disposed) {
        onXrSupportRef.current(supported);
      }
    });

    const persistCurrentCamera = (force = false) => {
      if (vrPanoModeRef.current || xrPresenting) return;
      const now = performance.now();
      if (!force && now - lastCamSaveTime < 350) return;
      lastCamSaveTime = now;
      if (walkModeRef.current) {
        persistedCamCache.walk = {
          x: Number(walkState.x.toFixed(3)),
          z: Number(walkState.z.toFixed(3)),
          yaw: Number(walkState.yaw.toFixed(4)),
          pitch: Number(walkState.pitch.toFixed(4)),
        };
      } else {
        persistedCamCache.orbit = {
          position: [
            Number(camera.position.x.toFixed(3)),
            Number(camera.position.y.toFixed(3)),
            Number(camera.position.z.toFixed(3)),
          ],
          target: [
            Number(controls.target.x.toFixed(3)),
            Number(controls.target.y.toFixed(3)),
            Number(controls.target.z.toFixed(3)),
          ],
          fov: Number(camera.fov.toFixed(1)),
        };
      }
      if (!customApartment) {
        savePersistedCameraState(persistedCamCache);
      }
    };

    if (captureCameraRef) {
      captureCameraRef.current = () => {
        persistCurrentCamera(true);
        return {
          ...(persistedCamCache.orbit
            ? {
                orbit: {
                  position: [...persistedCamCache.orbit.position] as [number, number, number],
                  target: [...persistedCamCache.orbit.target] as [number, number, number],
                  fov: persistedCamCache.orbit.fov,
                },
              }
            : {}),
          ...(persistedCamCache.walk
            ? {
                walk: { ...persistedCamCache.walk },
              }
            : {}),
        };
      };
    }

    if (getSpawnPoseRef) {
      getSpawnPoseRef.current = (type: EditableObjectType, shape?: VariantShapeSpec): SpawnPose => {
        camera.updateMatrixWorld(true);
        const camPos = camera.position;
        camera.getWorldDirection(_camDir);

        const horizDir = new THREE.Vector3(_camDir.x, 0, _camDir.z);
        if (horizDir.lengthSq() < 1e-5) {
          horizDir.set(0, 0, -1);
        } else {
          horizDir.normalize();
        }
        _camRight.crossVectors(horizDir, _upAxis).normalize();

        let sx = navBounds.centerX;
        let sz = navBounds.centerZ;
        const clampMinX = navBounds.minX + 0.35;
        const clampMaxX = Math.max(clampMinX + 0.2, navBounds.maxX - 0.35);
        const clampMinZ = navBounds.minZ + 0.35;
        const clampMaxZ = Math.max(clampMinZ + 0.2, navBounds.maxZ - 0.35);

        if (walkModeRef.current || vrPanoModeRef.current) {
          sx = camPos.x + horizDir.x * 1.65;
          sz = camPos.z + horizDir.z * 1.65;
        } else {
          // Orbit view: prefer exact center-screen floor intersection if cleanly in front of camera
          let usedFloorHit = false;
          if (_camDir.y < -0.08 && camPos.y > 0.15) {
            const tFloor = -camPos.y / _camDir.y;
            if (tFloor >= 1.1 && tFloor <= 8.5) {
              const hx = camPos.x + _camDir.x * tFloor;
              const hz = camPos.z + _camDir.z * tFloor;
              if (hx >= navBounds.minX + 0.2 && hx <= navBounds.maxX - 0.2 && hz >= navBounds.minZ + 0.2 && hz <= navBounds.maxZ - 0.2) {
                sx = hx;
                sz = hz;
                usedFloorHit = true;
              }
            }
          }
          if (!usedFloorHit) {
            const distToTarget = Math.hypot(
              controls.target.x - camPos.x,
              controls.target.z - camPos.z
            );
            if (distToTarget >= 0.8 && distToTarget <= 6.5) {
              sx = controls.target.x;
              sz = controls.target.z;
            } else {
              sx = camPos.x + horizDir.x * 2.2;
              sz = camPos.z + horizDir.z * 2.2;
            }
          }
        }

        // Clamp cleanly inside the apartment interior floor area
        sx = THREE.MathUtils.clamp(sx, clampMinX, clampMaxX);
        sz = THREE.MathUtils.clamp(sz, clampMinZ, clampMaxZ);

        // Gently offset sideways if another placed item already occupies this exact spot
        for (let attempt = 0; attempt < 6; attempt++) {
          let crowded = false;
          for (const [id, edit] of Object.entries(objectEditsRef.current)) {
            if (!isPlacedObjectId(id) || edit.deleted || !edit.offset) continue;
            const dSq = (edit.offset[0] - sx) ** 2 + (edit.offset[2] - sz) ** 2;
            if (dSq < 0.36 * 0.36) {
              crowded = true;
              break;
            }
          }
          if (!crowded) break;
          const step = ((attempt % 2 === 0 ? 1 : -1) * (Math.floor(attempt / 2) + 1)) * 0.55;
          sx = THREE.MathUtils.clamp(sx + _camRight.x * step, clampMinX, clampMaxX);
          sz = THREE.MathUtils.clamp(sz + _camRight.z * step, clampMinZ, clampMaxZ);
        }

        let sy = 0;
        if (type === 'art' || type === 'mirror') {
          sy = 1.15;
        } else if (type === 'textile') {
          sy = 0.05;
        } else if (type === 'lighting') {
          if (shape?.silhouette === 'linear_pendant' || shape?.silhouette === 'globe_pendant') {
            sy = 2.05;
          } else if (shape?.silhouette === 'wall_sconce') {
            sy = 1.45;
          }
        } else if (type === 'storage' && shape?.legStyle === 'floating') {
          sy = 0.28;
        }

        // Face the spawned object's +Z front directly toward the camera, snapped to 5° increments
        const faceYawRad = Math.atan2(camPos.x - sx, camPos.z - sz);
        const rawDeg = (faceYawRad * 180) / Math.PI;
        const snappedDeg = Math.round(rawDeg / 5) * 5;
        const rotY = normalizeRotationDeg(snappedDeg === 0 ? 0 : snappedDeg);

        return {
          position: [Number(sx.toFixed(3)), Number(sy.toFixed(3)), Number(sz.toFixed(3))],
          rotY,
        };
      };
    }

    const syncAvatarState = () => {
      const visible = avatarVisibleRef.current;
      scaleAvatar.setHeightCm(avatarHeightCmRef.current);
      scaleAvatar.group.visible = visible;
      scaleAvatar.group.position.set(avatarPoseRef.current.x, 0, avatarPoseRef.current.z);
      scaleAvatar.group.rotation.y = THREE.MathUtils.degToRad(avatarPoseRef.current.rotY);
      scaleAvatar.group.updateMatrixWorld(true);

      const currentEyeY = getEyeHeight();
      const roomForWrist = nav.getRoomNameAt(panoState.x, panoState.z);
      xrHands[0].setWristInfo(roomForWrist, avatarHeightCmRef.current);
      xrHands[1].setWristInfo(roomForWrist, avatarHeightCmRef.current);

      if (vrPanoModeRef.current && !xrPresenting) {
        camera.position.y = currentEyeY;
      } else if (walkModeRef.current) {
        walkState.eyeY = currentEyeY;
        camera.position.y = currentEyeY;
      }

      if (!visible && selectedIdRef.current === SCALE_AVATAR_ID) {
        selectedIdRef.current = null;
        setSelectedObj(null);
        setMoveMode(false);
      }
      syncSelectionHighlightRef.current?.();
      shadowDirtyRef.current = true;
      requestRender();
    };
    syncAvatarStateRef.current = syncAvatarState;

    const placeAvatarBeforeView = () => {
      camera.updateMatrixWorld(true);
      const camPos = camera.position;
      camera.getWorldDirection(_camDir);
      let dirX = _camDir.x;
      let dirZ = _camDir.z;
      const dirLen = Math.hypot(dirX, dirZ);
      if (dirLen < 1e-4) {
        dirX = 0;
        dirZ = -1;
      } else {
        dirX /= dirLen;
        dirZ /= dirLen;
      }

      let sx = navBounds.centerX;
      let sz = navBounds.centerZ;
      if (walkModeRef.current || vrPanoModeRef.current || xrPresenting) {
        const originX = xrPresenting ? _xrHeadPos.x : camPos.x;
        const originZ = xrPresenting ? _xrHeadPos.z : camPos.z;
        sx = originX + dirX * 1.55;
        sz = originZ + dirZ * 1.55;
      } else {
        let usedFloorHit = false;
        if (_camDir.y < -0.08 && camPos.y > 0.15) {
          const tFloor = -camPos.y / _camDir.y;
          if (tFloor >= 1.1 && tFloor <= 8.5) {
            const hx = camPos.x + _camDir.x * tFloor;
            const hz = camPos.z + _camDir.z * tFloor;
            if (hx >= navBounds.minX + 0.2 && hx <= navBounds.maxX - 0.2 && hz >= navBounds.minZ + 0.2 && hz <= navBounds.maxZ - 0.2) {
              sx = hx;
              sz = hz;
              usedFloorHit = true;
            }
          }
        }
        if (!usedFloorHit) {
          const distToTarget = Math.hypot(
            controls.target.x - camPos.x,
            controls.target.z - camPos.z
          );
          if (distToTarget >= 0.8 && distToTarget <= 6.5) {
            sx = controls.target.x;
            sz = controls.target.z;
          } else {
            sx = camPos.x + dirX * 2.1;
            sz = camPos.z + dirZ * 2.1;
          }
        }
      }

      const avMinX = navBounds.minX + 0.35;
      const avMaxX = Math.max(avMinX + 0.2, navBounds.maxX - 0.35);
      const avMinZ = navBounds.minZ + 0.35;
      const avMaxZ = Math.max(avMinZ + 0.2, navBounds.maxZ - 0.35);
      const safe = nav.resolveWalkCollision(
        THREE.MathUtils.clamp(sx, avMinX, avMaxX),
        THREE.MathUtils.clamp(sz, avMinZ, avMaxZ)
      );
      const lookFromX = xrPresenting ? _xrHeadPos.x : camPos.x;
      const lookFromZ = xrPresenting ? _xrHeadPos.z : camPos.z;
      const faceYawRad = Math.atan2(lookFromX - safe.x, lookFromZ - safe.z);
      const snappedDeg = Math.round(((faceYawRad * 180) / Math.PI) / 5) * 5;
      const rotY = normalizeRotationDeg(snappedDeg === 0 ? 0 : snappedDeg);

      avatarPoseRef.current = {
        x: Number(safe.x.toFixed(3)),
        z: Number(safe.z.toFixed(3)),
        rotY,
        placed: true,
      };
      setAvatarRotY(rotY);
      syncAvatarState();
    };
    placeAvatarBeforeViewRef.current = placeAvatarBeforeView;

    if (focusPlacedObjectRef) {
      focusPlacedObjectRef.current = (objectId: string) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const target = controllerRef.current?.getEditableObjects(objectId)?.[0];
            if (!target) return;
            const meta = getEditableMeta(target);
            if (!meta) return;
            setSelectedObj(meta);
            setMoveMode(true);
            setMoveAxis('xz');
            setReplaceOpen(false);
            syncSelectionHighlightRef.current?.();
            requestRenderRef.current?.();
          });
        });
      };
    }

    if (applyCameraRef) {
      applyCameraRef.current = (cam: PersistedCameraState, targetWalkMode: boolean) => {
        transitionRef.current.active = false;
        walkState.keys.clear();
        walkState.isDragging = false;
        walkState.pointerId = null;
        walkState.clickTarget = null;
        walkState.vx = 0;
        walkState.vz = 0;
        walkState.stuckTime = 0;
        walkMarker.visible = false;

        if (cam.orbit) {
          persistedCamCache.orbit = {
            position: [...cam.orbit.position] as [number, number, number],
            target: [...cam.orbit.target] as [number, number, number],
            fov: cam.orbit.fov,
          };
        }

        if (cam.walk) {
          const safe = nav.resolveWalkCollision(cam.walk.x, cam.walk.z);
          walkState.x = safe.x;
          walkState.z = safe.z;
          walkState.eyeY = getEyeHeight();
          walkState.yaw = cam.walk.yaw;
          walkState.targetYaw = cam.walk.yaw;
          walkState.pitch = cam.walk.pitch;
          walkState.targetPitch = cam.walk.pitch;
          walkState.bobPhase = 0;
          persistedCamCache.walk = {
            x: Number(safe.x.toFixed(3)),
            z: Number(safe.z.toFixed(3)),
            yaw: Number(cam.walk.yaw.toFixed(4)),
            pitch: Number(cam.walk.pitch.toFixed(4)),
          };
        }

        const walkModeChanging = walkModeRef.current !== targetWalkMode;
        if (walkModeChanging) {
          suppressWalkSyncRef.current = true;
        }
        walkModeRef.current = targetWalkMode;

        if (targetWalkMode) {
          controls.enabled = false;
          if (!cam.walk) {
            const fallbackOrbitPos = cam.orbit?.position ?? [camera.position.x, camera.position.y, camera.position.z];
            const fallbackOrbitTgt = cam.orbit?.target ?? [controls.target.x, controls.target.y, controls.target.z];
            const pose = nav.getInitialWalkPose(
              new THREE.Vector3(...fallbackOrbitPos),
              new THREE.Vector3(...fallbackOrbitTgt),
              activePresetRef.current
            );
            walkState.x = pose.x;
            walkState.z = pose.z;
            walkState.yaw = pose.yaw;
            walkState.targetYaw = pose.yaw;
            walkState.pitch = pose.pitch;
            walkState.targetPitch = pose.pitch;
          }
          camera.rotation.order = 'YXZ';
          camera.position.set(walkState.x, walkState.eyeY, walkState.z);
          camera.rotation.set(walkState.pitch, walkState.yaw, 0, 'YXZ');
          camera.fov = 60;
          camera.updateProjectionMatrix();
          const room = nav.getRoomNameAt(walkState.x, walkState.z);
          walkState.lastRoom = room;
          onRoomChangeRef.current(room);
        } else {
          const presetFallback = getPresetById(activePresetRef.current);
          const orbitPos = cam.orbit?.position ?? presetFallback.position;
          const orbitTarget = cam.orbit?.target ?? presetFallback.target;
          const orbitFov = cam.orbit?.fov ?? presetFallback.fov;
          camera.rotation.order = 'XYZ';
          camera.position.set(orbitPos[0], orbitPos[1], orbitPos[2]);
          controls.target.set(orbitTarget[0], orbitTarget[1], orbitTarget[2]);
          camera.fov = orbitFov;
          camera.updateProjectionMatrix();
          controls.enabled = true;
          controls.update();
        }

        if (!customApartment) {
          savePersistedCameraState(persistedCamCache);
        }
        shadowDirtyRef.current = true;
        requestRender();
      };
    }

    const syncWalkMode = (enabled: boolean) => {
      walkState.keys.clear();
      walkState.isDragging = false;
      walkState.pointerId = null;
      walkState.clickTarget = null;
      walkState.vx = 0;
      walkState.vz = 0;
      walkState.stuckTime = 0;
      walkMarker.visible = false;

      if (enabled) {
        transitionRef.current.active = false;
        controls.enabled = false;
        const pose = nav.getInitialWalkPose(
          camera.position,
          controls.target,
          activePresetRef.current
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
        onRoomChangeRef.current(room);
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
      persistCurrentCamera(true);
      requestRender();
    };
    syncWalkModeRef.current = syncWalkMode;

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
        onRoomChangeRef.current(room);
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

    const placePanoAtViewpoint = (id: string) => {
      const vp = getActiveVrVp(id);
      const safe = nav.resolveWalkCollision(vp.x, vp.z);
      panoState.x = safe.x;
      panoState.z = safe.z;
      panoState.yaw = vp.initialYaw;

      if (xrPresenting) {
        teleportXrHeadTo(safe.x, safe.z, vp.initialYaw);
      } else if (vrPanoModeRef.current) {
        camera.position.set(safe.x, getEyeHeight(), safe.z);
        gyroController.recenter(vp.initialYaw);
        onRoomChangeRef.current(nav.getRoomNameAt(safe.x, safe.z));
      } else {
        onRoomChangeRef.current(nav.getRoomNameAt(safe.x, safe.z));
      }
      shadowDirtyRef.current = true;
      requestRender();
    };

    moveVrViewpointRef.current = placePanoAtViewpoint;

    recenterVrRef.current = () => {
      const vp = getActiveVrVp(vrViewpointRef.current);
      if (xrPresenting) {
        teleportXrHeadTo(panoState.x, panoState.z, vp.initialYaw);
      } else {
        gyroController.recenter(vp.initialYaw);
        requestRender();
      }
    };

    const syncVrPanoMode = (enabled: boolean) => {
      panoState.isDragging = false;
      panoState.pointerId = null;

      if (enabled) {
        transitionRef.current.active = false;
        setSelectedObj(null);
        setMoveMode(false);
        controls.enabled = false;
        panoState.prevOrbitFov = camera.fov;

        const vp = getActiveVrVp(vrViewpointRef.current);
        const safe = nav.resolveWalkCollision(vp.x, vp.z);
        panoState.x = safe.x;
        panoState.z = safe.z;
        panoState.yaw = vp.initialYaw;

        camera.position.set(safe.x, getEyeHeight(), safe.z);
        camera.fov = 72;
        camera.updateProjectionMatrix();

        onRoomChangeRef.current(nav.getRoomNameAt(safe.x, safe.z));
        shadowDirtyRef.current = true;
        requestRender();
      } else {
        gyroController.stop();
        if (activeXrSession) {
          void activeXrSession.end().catch(() => {});
        }
        // Exit cleanly back to Orbit Controls facing the current panoramic look direction
        if (!walkModeRef.current) {
          camera.getWorldDirection(_walkForward);
          controls.target.copy(camera.position).addScaledVector(_walkForward, 1.8);
          camera.fov = Math.max(35, Math.min(65, panoState.prevOrbitFov || 48));
          camera.updateProjectionMatrix();
          controls.enabled = true;
          controls.update();
        }
        shadowDirtyRef.current = true;
        requestRender();
      }
    };

    syncVrPanoModeRef.current = syncVrPanoMode;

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
            onRoomChangeRef.current(room);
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
          const idx = nav.vrViewpoints.findIndex((v) => v.id === vrViewpointRef.current);
          const nextVp = nav.vrViewpoints[(idx + 1) % nav.vrViewpoints.length];
          vrViewpointRef.current = nextVp.id;
          onVrViewpointChangeRef.current(nextVp.id);
          placePanoAtViewpoint(nextVp.id);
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
            xrHands[c].setWristInfo(activeRoomName, avatarHeightCmRef.current);
          } else {
            xrHands[c].setWristFps(lastDisplayedFps, activeXrSession?.frameRate ?? 0);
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
      const cutawayChanged = bathroom.updateCutaway('interior', _xrHeadPos, activePresetRef.current);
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
          hz: activeXrSession?.frameRate, fps: lastDisplayedFps, calls, triangles,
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
          camera.fov = vrPanoModeRef.current ? 72 : Math.max(35, Math.min(65, panoState.prevOrbitFov || 48));
          camera.updateProjectionMatrix();

          onXrSessionRef.current(false);
          if (vrPanoModeRef.current) {
            void gyroController.start(panoState.yaw);
          } else if (!walkModeRef.current) {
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
        onXrSessionRef.current(true);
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

    if (vrActionsRef) {
      vrActionsRef.current = {
        startGyroFromGesture: async (viewpointId?: string) => {
          const targetVp = viewpointId
            ? getActiveVrVp(viewpointId)
            : getNearestVrVp(camera.position.x, camera.position.z);
          vrViewpointRef.current = targetVp.id;
          onVrViewpointChangeRef.current(targetVp.id);
          await gyroController.start(targetVp.initialYaw);
          requestRender();
        },
        stopGyro: () => {
          gyroController.stop();
        },
        enterWebXR,
        exitWebXR,
        toggleFullscreen: async () => {
          try {
            if (!document.fullscreenElement) {
              await document.documentElement.requestFullscreen();
              return true;
            }
            await document.exitFullscreen();
            return false;
          } catch {
            return Boolean(document.fullscreenElement);
          }
        },
      };
    }

    // Cancel any scripted camera transition immediately when user interacts
    const onControlStart = () => {
      transitionRef.current.active = false;
      if (bathroom.wallHover.clearHover()) {
        requestRender();
      }
    };
    controls.addEventListener('start', onControlStart);

    // --- Walk Mode Keyboard, Pointer Drag Look, Click-to-Walk & Wheel Step ---
    const onKeyDown = (e: KeyboardEvent) => {
      if (!walkModeRef.current) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (WALK_KEYS.has(e.code)) {
        if (e.code.startsWith('Arrow')) e.preventDefault();
        walkState.keys.add(e.code);
        requestRender();
      }
    };

    const getEffectiveMeasureMode = (): MeasureProjectionMode => {
      if (measureModeOverrideRef.current) return measureModeOverrideRef.current;
      return isTopDownCameraView(camera, walkModeRef.current) ? 'horizontal' : '3d';
    };

    const refreshMeasureHover = (shiftOverride?: boolean) => {
      if (!measureToolActiveRef.current) return;
      const ptr = lastMeasurePointerRef.current;
      if (!ptr.inside) {
        requestRender();
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _ndc.x = ((ptr.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((ptr.clientY - rect.top) / rect.height) * 2 + 1;
      const mode = getEffectiveMeasureMode();
      setResolvedMeasureMode((prev) => (prev === mode ? prev : mode));
      const shiftHeld = shiftOverride ?? ptr.shiftKey;
      const hit = measureRuler.pickSurfaceFromNdc(_ndc, camera, bathroom.scene, navBounds);
      const summary = measureRuler.updateHover(hit, mode, shiftHeld, camera);
      setMeasureSummary(summary);
      requestRender();
    };
    refreshMeasureHoverRef.current = refreshMeasureHover;

    const onKeyUp = (e: KeyboardEvent) => {
      if (walkState.keys.delete(e.code) && walkModeRef.current) {
        requestRender();
      }
      if (
        measureToolActiveRef.current &&
        (e.code === 'ShiftLeft' || e.code === 'ShiftRight')
      ) {
        lastMeasurePointerRef.current.shiftKey = false;
        refreshMeasureHover(false);
      }
    };

    const domEl = renderer.domElement;

    // --- Interactive Double-Click Object Selection, Dragging & Screen-Space Popover ---
    const getActiveEditableObject = (id: string | null): THREE.Object3D | null => {
      if (!id) return null;
      if (id === SCALE_AVATAR_ID) {
        return scaleAvatar.group.visible ? scaleAvatar.group : null;
      }
      const list = bathroom.getEditableObjects(id);
      for (const obj of list) {
        if (isEffectivelyVisible(obj)) return obj;
      }
      return null;
    };

    const getObjectDimsForId = (id: string): [number, number, number] | undefined => {
      if (id === SCALE_AVATAR_ID) return undefined;
      const variantId = objectEditsRef.current[id]?.variant;
      if (!variantId) return undefined;
      return getVariantById(variantId)?.dimensionsM;
    };

    const getCurrentOffsetForId = (id: string): [number, number, number] => {
      if (id === SCALE_AVATAR_ID) {
        return [avatarPoseRef.current.x, 0, avatarPoseRef.current.z];
      }
      const off = objectEditsRef.current[id]?.offset;
      return off ? [off[0], off[1], off[2]] : [0, 0, 0];
    };

    const getCurrentRotYForId = (id: string): number => {
      if (id === SCALE_AVATAR_ID) {
        return avatarPoseRef.current.rotY;
      }
      return objectEditsRef.current[id]?.rotY ?? 0;
    };

    const applyLiveOffsetToId = (
      id: string,
      dx: number,
      dy: number,
      dz: number
    ): [number, number, number] => {
      if (id === SCALE_AVATAR_ID) {
        const ax = THREE.MathUtils.clamp(dx, navBounds.minX + 0.25, navBounds.maxX - 0.25);
        const az = THREE.MathUtils.clamp(dz, navBounds.minZ + 0.25, navBounds.maxZ - 0.25);
        avatarPoseRef.current.x = Number(ax.toFixed(3));
        avatarPoseRef.current.z = Number(az.toFixed(3));
        avatarPoseRef.current.placed = true;
        scaleAvatar.group.position.set(ax, 0, az);
        scaleAvatar.group.updateMatrixWorld(true);
        return [ax, 0, az];
      }
      const clamped: [number, number, number] = [
        THREE.MathUtils.clamp(dx, -12, 12),
        THREE.MathUtils.clamp(dy, -2.4, 2.4),
        THREE.MathUtils.clamp(dz, -12, 12),
      ];
      const rotY = getCurrentRotYForId(id);
      const dims = getObjectDimsForId(id);
      const list = bathroom.getEditableObjects(id);
      for (const obj of list) {
        applyEditableObjectTransform(obj, clamped[0], clamped[1], clamped[2], rotY, dims);
      }
      return clamped;
    };

    const applyLiveRotationToId = (id: string, nextRotYDeg: number): number => {
      const normalized = normalizeRotationDeg(nextRotYDeg);
      if (id === SCALE_AVATAR_ID) {
        avatarPoseRef.current.rotY = normalized;
        scaleAvatar.group.rotation.y = THREE.MathUtils.degToRad(normalized);
        scaleAvatar.group.updateMatrixWorld(true);
        setAvatarRotY(normalized);
        return normalized;
      }
      const offset =
        objDragState.active && objDragState.editableId === id
          ? objDragState.currentOffset
          : getCurrentOffsetForId(id);
      const dims = getObjectDimsForId(id);
      const list = bathroom.getEditableObjects(id);
      for (const obj of list) {
        applyEditableObjectTransform(
          obj,
          offset[0],
          offset[1],
          offset[2],
          normalized,
          dims
        );
      }
      objectEditsRef.current = {
        ...objectEditsRef.current,
        [id]: {
          ...objectEditsRef.current[id],
          rotY: normalized === 0 ? undefined : normalized,
        },
      };
      return normalized;
    };

    const getSelectionBoundsTarget = (obj: THREE.Object3D): THREE.Object3D =>
      (obj.userData?.variantModelGroup as THREE.Object3D | undefined) ??
      (obj.userData?.activeSubgroup as THREE.Object3D | undefined) ??
      obj;

    const syncSelectionHighlight = () => {
      const activeObj = getActiveEditableObject(selectedIdRef.current);
      if (!activeObj) {
        selectionHelper.visible = false;
        return;
      }
      selectionBox.setFromObject(getSelectionBoundsTarget(activeObj));
      if (selectionBox.isEmpty()) {
        selectionHelper.visible = false;
        return;
      }
      selectionBox.expandByScalar(0.01);
      selectionMat.color.setHex(moveModeRef.current ? 0xe4b468 : 0x9cb8a4);
      selectionHelper.visible = true;
      selectionHelper.updateMatrixWorld(true);
    };
    syncSelectionHighlightRef.current = syncSelectionHighlight;

    const updatePaintOverlayPosition = () => {
      const el = paintOverlayRef.current;
      if (!el) return;
      const active = activePaintedWallRef.current;
      if (!active || !paintToolActiveRef.current || vrPanoModeRef.current) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      _anchorWorld.set(active.anchorWorld[0], active.anchorWorld[1], active.anchorWorld[2]);
      camera.getWorldDirection(_camDir);
      const toDot = _worldDelta.copy(_anchorWorld).sub(camera.position).dot(_camDir);
      if (toDot <= 0.05) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      _anchorNdc.copy(_anchorWorld).project(camera);
      if (_anchorNdc.z > 1) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const px = (_anchorNdc.x * 0.5 + 0.5) * w;
      const py = (-_anchorNdc.y * 0.5 + 0.5) * h;

      const popW = el.offsetWidth || 236;
      const popH = el.offsetHeight || 82;
      const pad = 12;

      const clampedX = THREE.MathUtils.clamp(px - popW * 0.5, pad, Math.max(pad, w - popW - pad));
      const clampedY = THREE.MathUtils.clamp(py - popH * 0.5, pad, Math.max(pad, h - popH - pad));

      el.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0)`;
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
    };

    const updateElectricalOverlayPosition = () => {
      bathroom.electrical.updateRulerScales(camera);

      const el = electricalOverlayRef.current;
      if (!el) return;
      const selId = selectedElectricalIdRef.current;
      if (
        !selId ||
        electricalDragActiveRef.current ||
        paintToolActiveRef.current ||
        measureToolActiveRef.current ||
        vrPanoModeRef.current
      ) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      const anchor = bathroom.electrical.getItemAnchorWorld(selId);
      if (!anchor) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      _anchorWorld.copy(anchor);
      camera.getWorldDirection(_camDir);
      const toDot = _worldDelta.copy(_anchorWorld).sub(camera.position).dot(_camDir);
      if (toDot <= 0.05) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      _anchorNdc.copy(_anchorWorld).project(camera);
      if (_anchorNdc.z > 1) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const px = (_anchorNdc.x * 0.5 + 0.5) * w;
      const py = (-_anchorNdc.y * 0.5 + 0.5) * h;

      const popW = el.offsetWidth || 276;
      const popH = el.offsetHeight || 228;
      const pad = 12;

      // Prefer placing popover to the right of the fixture so the 3D ruler lines stay unobstructed
      const preferRightX = px + 26;
      const preferLeftX = px - popW - 26;
      const rawX = preferRightX + popW + pad <= w ? preferRightX : preferLeftX;
      const clampedX = THREE.MathUtils.clamp(rawX, pad, Math.max(pad, w - popW - pad));
      const clampedY = THREE.MathUtils.clamp(py - popH * 0.5, pad, Math.max(pad, h - popH - pad));

      el.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0)`;
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
    };

    const updateOverlayPosition = () => {
      updatePaintOverlayPosition();
      updateElectricalOverlayPosition();

      const el = overlayRef.current;
      if (!el) return;
      const activeObj = getActiveEditableObject(selectedIdRef.current);
      if (!activeObj) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }
      selectionBox.setFromObject(getSelectionBoundsTarget(activeObj));
      if (selectionBox.isEmpty()) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }
      selectionBox.getCenter(_boxCenter);
      _anchorWorld.set(_boxCenter.x, selectionBox.max.y + 0.08, _boxCenter.z);

      // Hide popover only when the selected object is completely behind the camera
      camera.getWorldDirection(_camDir);
      const toCenterDot = _worldDelta.copy(_boxCenter).sub(camera.position).dot(_camDir);
      if (toCenterDot <= 0.05) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      _anchorNdc.copy(_anchorWorld).project(camera);
      // If the top edge is behind/above frustum, anchor on the bounding center instead
      if (_anchorNdc.z > 1 || _anchorNdc.y > 0.98) {
        _anchorNdc.copy(_boxCenter).project(camera);
      }

      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const px = (_anchorNdc.x * 0.5 + 0.5) * w;
      const py = (-_anchorNdc.y * 0.5 + 0.5) * h;

      const popW = el.offsetWidth || 236;
      const popH = el.offsetHeight || 76;
      const pad = 12;

      const desiredX = px - popW * 0.5;
      const desiredY = py - popH - 16;
      const clampedX = THREE.MathUtils.clamp(desiredX, pad, Math.max(pad, w - popW - pad));
      const clampedY = THREE.MathUtils.clamp(
        desiredY < pad ? py + 18 : desiredY,
        pad,
        Math.max(pad, h - popH - pad)
      );

      el.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0)`;
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
    };

    const objDragState = {
      active: false,
      pointerId: null as number | null,
      editableId: '' as string,
      vertical: false,
      startWorldHit: new THREE.Vector3(),
      startOffset: [0, 0, 0] as [number, number, number],
      invParentQuat: new THREE.Quaternion(),
      currentOffset: [0, 0, 0] as [number, number, number],
    };

    nudgeSelectedRef.current = (worldDx: number, worldDy: number, worldDz: number) => {
      const id = selectedIdRef.current;
      const activeObj = getActiveEditableObject(id);
      if (!id || !activeObj) return;
      if (activeObj.parent) {
        activeObj.parent.getWorldQuaternion(_invParentQuat).invert();
      } else {
        _invParentQuat.identity();
      }
      _localDelta.set(worldDx, worldDy, worldDz).applyQuaternion(_invParentQuat);
      const curOffset = getCurrentOffsetForId(id);
      const nextOffset = applyLiveOffsetToId(
        id,
        curOffset[0] + _localDelta.x,
        curOffset[1] + _localDelta.y,
        curOffset[2] + _localDelta.z
      );
      syncSelectionHighlight();
      shadowDirtyRef.current = true;
      if (id !== SCALE_AVATAR_ID) {
        onMoveObjectRef.current(id, nextOffset);
      }
      requestRender();
    };

    rotateSelectedRef.current = (deltaDeg: number) => {
      const id = selectedIdRef.current;
      const activeObj = getActiveEditableObject(id);
      if (!id || !activeObj) return;
      const nextRot = applyLiveRotationToId(id, getCurrentRotYForId(id) + deltaDeg);
      syncSelectionHighlight();
      shadowDirtyRef.current = true;
      if (id !== SCALE_AVATAR_ID) {
        onRotateObjectRef.current(id, nextRot);
      }
      requestRender();
    };

    setSelectedRotationRef.current = (targetDeg: number) => {
      const id = selectedIdRef.current;
      const activeObj = getActiveEditableObject(id);
      if (!id || !activeObj || !Number.isFinite(targetDeg)) return;
      const nextRot = applyLiveRotationToId(id, targetDeg);
      syncSelectionHighlight();
      shadowDirtyRef.current = true;
      if (id !== SCALE_AVATAR_ID) {
        onRotateObjectRef.current(id, nextRot);
      }
      requestRender();
    };

    const isVrBrowser =
      typeof navigator !== 'undefined' && /OculusBrowser|Quest|Meta/i.test(navigator.userAgent);

    const pickEditableAtClientPoint = (clientX: number, clientY: number): THREE.Object3D | null => {
      const rect = domEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_ndc, camera);

      const hits = _raycaster.intersectObjects(bathroom.scene.children, true);
      for (const hit of hits) {
        const obj = hit.object;
        if (
          obj instanceof THREE.Sprite ||
          obj instanceof THREE.Line ||
          obj instanceof THREE.LineSegments ||
          hasIgnoredAncestor(obj) ||
          !isEffectivelyVisible(obj)
        ) {
          continue;
        }
        const editable = findEditableAncestor(obj);
        if (editable && isEffectivelyVisible(editable)) {
          return editable;
        }
        // Stop at the first opaque non-editable architectural surface (wall/floor)
        if (!isMeshTransparent(obj)) {
          break;
        }
      }
      return null;
    };

    const applyPickedEditable = (picked: THREE.Object3D | null) => {
      // Cancel any pending Walk Mode click-to-walk target & momentum triggered by double-click/double-tap
      walkState.clickTarget = null;
      walkState.vx = 0;
      walkState.vz = 0;
      walkMarker.visible = false;

      if (picked) {
        const meta = getEditableMeta(picked);
        if (meta) {
          selectedIdRef.current = meta.id;
          moveModeRef.current = false;
          moveAxisRef.current = 'xz';
          setSelectedObj(meta);
          setMoveMode(false);
          setMoveAxis('xz');
          syncSelectionHighlight();
          requestRender();
          return;
        }
      }

      if (selectedIdRef.current) {
        selectedIdRef.current = null;
        moveModeRef.current = false;
        setSelectedObj(null);
        setMoveMode(false);
        syncSelectionHighlight();
        requestRender();
      }
    };

    const pickElectricalAtClientPoint = (clientX: number, clientY: number) => {
      const rect = domEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      return bathroom.electrical.pickPlacedItemFromNdc(_ndc, camera);
    };

    // Jitter-tolerant double-tap recognizer for Oculus Quest 2 Theater Mode, touchscreens & mouse:
    // tolerates hand/controller wobble during trigger press and matches any two taps on the same 3D object.
    const tapState = {
      pointerId: null as number | null,
      pointerType: 'mouse' as string,
      downX: 0,
      downY: 0,
      downTime: 0,
      downPicked: null as THREE.Object3D | null,
      downElectricalId: null as string | null,
      maxDrift: 0,
      lastTapTime: 0,
      lastTapX: 0,
      lastTapY: 0,
      lastTapObjId: null as string | null,
      lastTapElectricalId: null as string | null,
      lastSelectActionTime: 0,
      suppressWalkEvent: null as PointerEvent | null,
    };

    const onTapPointerDown = (e: PointerEvent) => {
      if (vrPanoModeRef.current || xrPresenting || objDragState.active) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (tapState.pointerId !== null) {
        // Multi-touch (pinch-zoom) cancels tap tracking
        tapState.pointerId = null;
        tapState.downPicked = null;
        tapState.downElectricalId = null;
        return;
      }
      tapState.pointerId = e.pointerId;
      tapState.pointerType = e.pointerType || 'mouse';
      tapState.downX = e.clientX;
      tapState.downY = e.clientY;
      tapState.downTime = performance.now();
      tapState.maxDrift = 0;
      const skipObjectPick =
        measureToolActiveRef.current ||
        paintToolActiveRef.current ||
        Boolean(electricalPlaceKindRef.current);
      tapState.downElectricalId = skipObjectPick
        ? null
        : (pickElectricalAtClientPoint(e.clientX, e.clientY)?.itemId ?? null);
      tapState.downPicked =
        skipObjectPick || tapState.downElectricalId
          ? null
          : pickEditableAtClientPoint(e.clientX, e.clientY);
    };

    const onTapPointerMove = (e: PointerEvent) => {
      if (tapState.pointerId !== e.pointerId) return;
      const dist = Math.hypot(e.clientX - tapState.downX, e.clientY - tapState.downY);
      if (dist > tapState.maxDrift) {
        tapState.maxDrift = dist;
      }
    };

    const onTapPointerCancel = (e: PointerEvent) => {
      if (tapState.pointerId === e.pointerId) {
        tapState.pointerId = null;
        tapState.downPicked = null;
      }
    };

    const onTapPointerUp = (e: PointerEvent) => {
      if (tapState.pointerId !== e.pointerId) return;
      const downX = tapState.downX;
      const downY = tapState.downY;
      const downTime = tapState.downTime;
      const downPicked = tapState.downPicked;
      const downElectricalId = tapState.downElectricalId;
      const maxDrift = Math.max(
        tapState.maxDrift,
        Math.hypot(e.clientX - downX, e.clientY - downY)
      );
      const pointerType = tapState.pointerType;
      tapState.pointerId = null;
      tapState.downPicked = null;
      tapState.downElectricalId = null;

      if (
        vrPanoModeRef.current ||
        xrPresenting ||
        objDragState.active ||
        electricalDragActiveRef.current
      ) {
        return;
      }

      const now = performance.now();
      const pressMs = now - downTime;
      const relaxed = isVrBrowser || pointerType === 'touch' || pointerType === 'pen';
      const maxDriftPx = relaxed ? 44 : 26;
      const maxPressMs = relaxed ? 560 : 420;

      if (maxDrift > maxDriftPx || pressMs > maxPressMs) {
        // Real camera drag / orbit gesture — not a tap
        tapState.lastTapTime = 0;
        tapState.lastTapObjId = null;
        tapState.lastTapElectricalId = null;
        return;
      }

      // Click-to-place Electrical Mode: single click on a wall installs the socket/switch
      if (electricalPlaceKindRef.current) {
        tapState.suppressWalkEvent = e;
        tapState.lastTapTime = 0;
        tapState.lastTapObjId = null;
        tapState.lastTapElectricalId = null;

        const rect = domEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          const placeOrientation = resolveElectricalOrientation(
            electricalPlaceKindRef.current,
            electricalOrientationRef.current
          );
          const hit = bathroom.electrical.pickWallPlacementFromNdc(
            _ndc,
            camera,
            electricalPlaceKindRef.current,
            bathroom.scene,
            !e.altKey,
            placeOrientation
          );
          if (hit) {
            onAddElectricalItemRef.current({
              id: createElectricalItemId(),
              kind: electricalPlaceKindRef.current,
              wallId: hit.wallId,
              u: Number(hit.u.toFixed(4)),
              y: Number(hit.y.toFixed(4)),
              color: normalizeElectricalColor(electricalDefaultColorRef.current),
              ...(placeOrientation === 'vertical' ? { orientation: 'vertical' } : {}),
            });
            requestRender();
          }
        }
        return;
      }

      // Straight-line Tape Measure Mode: 1st click sets point A, 2nd click locks line A -> B
      if (measureToolActiveRef.current) {
        tapState.suppressWalkEvent = e;
        tapState.lastTapTime = 0;
        tapState.lastTapObjId = null;
        tapState.lastTapElectricalId = null;
        if (maxDrift > (relaxed ? 18 : 8)) {
          return;
        }

        const rect = domEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          const mode = getEffectiveMeasureMode();
          setResolvedMeasureMode((prev) => (prev === mode ? prev : mode));
          const hit = measureRuler.pickSurfaceFromNdc(_ndc, camera, bathroom.scene, navBounds);
          const nextSummary = measureRuler.handleClick(hit, mode, e.shiftKey, camera);
          setMeasureSummary(nextSummary);
          requestRender();
        }
        return;
      }

      // Paint Roller Mode: single click on any wall paints it permanently & opens on-wall Применить / Отменить
      if (paintToolActiveRef.current) {
        tapState.suppressWalkEvent = e;
        tapState.lastTapTime = 0;
        tapState.lastTapObjId = null;
        tapState.lastTapElectricalId = null;

        const rect = domEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          const hit = bathroom.wallPaint.pickWallFromNdc(_ndc, camera, bathroom.scene);
          if (hit && hit.blocked) {
            setHoveredPaintWall({
              wallId: hit.wallId,
              roomName: hit.roomName,
              wallName: hit.wallName,
              blockedReason: hit.blockedReason ?? 'Плитку красить нельзя',
            });
            return;
          }
          if (hit) {
            const spec: WallPaintSpec = { ...paintToolSpecRef.current };
            const currentActive = activePaintedWallRef.current;
            const prevPaint =
              currentActive && currentActive.wallId === hit.wallId
                ? currentActive.prevPaint
                : designConfigRef.current.wallPaints?.[hit.wallId] ?? null;

            const nextActive: ActivePaintedWallState = {
              wallId: hit.wallId,
              roomName: hit.roomName,
              wallName: hit.wallName,
              prevPaint,
              appliedPaint: spec,
              anchorWorld: [hit.anchorWorld.x, hit.anchorWorld.y, hit.anchorWorld.z],
            };
            activePaintedWallRef.current = nextActive;
            hoveredPaintWallIdRef.current = hit.wallId;
            setActivePaintedWall(nextActive);
            setHoveredPaintWall({
              wallId: hit.wallId,
              roomName: hit.roomName,
              wallName: hit.wallName,
            });
            onSetWallPaintRef.current(hit.wallId, spec);
            bathroom.wallPaint.setPreview(hit.wallId, spec, 'selected');
            requestRender();
            requestAnimationFrame(() => requestRender());
          }
        }
        return;
      }

      // Check placed sockets & switches first so double-clicking them opens the color & ruler popover
      const upElectricalId = pickElectricalAtClientPoint(e.clientX, e.clientY)?.itemId ?? null;
      const pickedElectricalId = upElectricalId ?? downElectricalId;

      // Prefer object under release point, falling back to object under press point (handles trigger-release wobble on thin fixtures)
      const upPicked = pickedElectricalId ? null : pickEditableAtClientPoint(e.clientX, e.clientY);
      const picked = pickedElectricalId ? null : (upPicked ?? downPicked);
      const pickedId =
        picked && typeof picked.userData?.editableId === 'string'
          ? (picked.userData.editableId as string)
          : null;

      const dtTap = now - tapState.lastTapTime;
      const maxDoubleTapMs = relaxed ? 850 : 580;
      const maxBetweenTapPx = relaxed ? 96 : 52;
      const betweenDist = Math.hypot(e.clientX - tapState.lastTapX, e.clientY - tapState.lastTapY);

      const sameElectricalDoubleTap =
        Boolean(pickedElectricalId) &&
        pickedElectricalId === tapState.lastTapElectricalId &&
        dtTap <= maxDoubleTapMs;
      const sameObjectDoubleTap =
        Boolean(pickedId) && pickedId === tapState.lastTapObjId && dtTap <= maxDoubleTapMs;
      const nearbyDoubleTap = dtTap > 0 && dtTap <= maxDoubleTapMs && betweenDist <= maxBetweenTapPx;

      if (sameElectricalDoubleTap || (nearbyDoubleTap && pickedElectricalId)) {
        tapState.lastTapTime = 0;
        tapState.lastTapObjId = null;
        tapState.lastTapElectricalId = null;
        tapState.lastSelectActionTime = now;
        tapState.suppressWalkEvent = e;
        setSelectedElectricalId(pickedElectricalId);
        return;
      }

      if (sameObjectDoubleTap || nearbyDoubleTap) {
        tapState.lastTapTime = 0;
        tapState.lastTapObjId = null;
        tapState.lastTapElectricalId = null;
        tapState.lastSelectActionTime = now;
        tapState.suppressWalkEvent = e;
        if (selectedElectricalIdRef.current) {
          setSelectedElectricalId(null);
        }
        applyPickedEditable(picked);
      } else {
        if (pickedId || pickedElectricalId) {
          // Clicking an editable 3D object or socket should not start walking into it before the 2nd click
          tapState.suppressWalkEvent = e;
        }
        tapState.lastTapTime = now;
        tapState.lastTapX = e.clientX;
        tapState.lastTapY = e.clientY;
        tapState.lastTapObjId = pickedId;
        tapState.lastTapElectricalId = pickedElectricalId;
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (
        vrPanoModeRef.current ||
        xrPresenting ||
        paintToolActiveRef.current ||
        measureToolActiveRef.current ||
        electricalPlaceKindRef.current ||
        electricalDragActiveRef.current
      ) {
        return;
      }
      // Avoid double-handling when our jitter-tolerant pointerup recognizer just selected/deselected
      if (performance.now() - tapState.lastSelectActionTime < 260) return;
      tapState.lastTapTime = 0;
      tapState.lastTapObjId = null;
      tapState.lastTapElectricalId = null;
      tapState.lastSelectActionTime = performance.now();

      const elHit = pickElectricalAtClientPoint(e.clientX, e.clientY);
      if (elHit) {
        setSelectedElectricalId(elHit.itemId);
        return;
      }
      if (selectedElectricalIdRef.current) {
        setSelectedElectricalId(null);
      }
      applyPickedEditable(pickEditableAtClientPoint(e.clientX, e.clientY));
    };

    // Capture-phase pointerdown intercepts dragging on the selected object before OrbitControls / Walk Mode
    const onObjectPointerDown = (e: PointerEvent) => {
      if (!moveModeRef.current || !selectedIdRef.current) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      const activeObj = getActiveEditableObject(selectedIdRef.current);
      if (!activeObj) return;

      const rect = domEl.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_ndc, camera);

      let grabPoint: THREE.Vector3 | null = null;
      const directHits = _raycaster.intersectObject(activeObj, true);
      for (const h of directHits) {
        if (
          !(h.object instanceof THREE.Sprite) &&
          !(h.object instanceof THREE.Line) &&
          isEffectivelyVisible(h.object)
        ) {
          grabPoint = h.point.clone();
          break;
        }
      }

      if (!grabPoint) {
        selectionBox.setFromObject(getSelectionBoundsTarget(activeObj));
        if (!selectionBox.isEmpty()) {
          _expandedHitBox.copy(selectionBox).expandByScalar(0.09);
          if (_raycaster.ray.intersectBox(_expandedHitBox, _boxHit)) {
            grabPoint = _boxHit.clone();
          }
        }
      }

      if (!grabPoint) return;

      const meta = getEditableMeta(activeObj);
      const useVertical =
        meta?.axes === 'xyz' && (moveAxisRef.current === 'y' || e.shiftKey);

      if (useVertical) {
        camera.getWorldDirection(_camDir);
        _camDir.y = 0;
        if (_camDir.lengthSq() < 1e-4) {
          _camDir.set(0, 0, 1);
        } else {
          _camDir.normalize();
        }
        _dragPlane.setFromNormalAndCoplanarPoint(_camDir, grabPoint);
      } else {
        _dragPlane.setFromNormalAndCoplanarPoint(_upAxis, grabPoint);
      }

      if (!_raycaster.ray.intersectPlane(_dragPlane, _dragHit)) return;

      e.stopImmediatePropagation();
      e.preventDefault();

      transitionRef.current.active = false;
      controls.enabled = false;
      domEl.setPointerCapture?.(e.pointerId);

      const startOffset = getCurrentOffsetForId(selectedIdRef.current);
      objDragState.active = true;
      objDragState.pointerId = e.pointerId;
      objDragState.editableId = selectedIdRef.current;
      objDragState.vertical = useVertical;
      objDragState.startWorldHit.copy(_dragHit);
      objDragState.startOffset = [...startOffset];
      if (activeObj.parent) {
        activeObj.parent.getWorldQuaternion(objDragState.invParentQuat).invert();
      } else {
        objDragState.invParentQuat.identity();
      }
      objDragState.currentOffset = [...startOffset];
      setIsDraggingObj(true);
    };

    const onObjectPointerMove = (e: PointerEvent) => {
      if (!objDragState.active) return;
      if (objDragState.pointerId !== null && e.pointerId !== objDragState.pointerId) return;

      e.stopImmediatePropagation();
      const rect = domEl.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_ndc, camera);

      if (!_raycaster.ray.intersectPlane(_dragPlane, _dragHit)) return;

      _worldDelta.copy(_dragHit).sub(objDragState.startWorldHit);
      if (objDragState.vertical) {
        _worldDelta.x = 0;
        _worldDelta.z = 0;
      } else {
        _worldDelta.y = 0;
      }

      _localDelta.copy(_worldDelta).applyQuaternion(objDragState.invParentQuat);

      const nextDx = objDragState.startOffset[0] + _localDelta.x;
      const nextDy = objDragState.startOffset[1] + _localDelta.y;
      const nextDz = objDragState.startOffset[2] + _localDelta.z;

      objDragState.currentOffset = applyLiveOffsetToId(
        objDragState.editableId,
        nextDx,
        nextDy,
        nextDz
      );
      syncSelectionHighlight();
      shadowDirtyRef.current = true;
      requestRender();
    };

    const finishObjectDrag = (e: PointerEvent) => {
      if (!objDragState.active) return;
      if (objDragState.pointerId !== null && e.pointerId !== objDragState.pointerId) return;

      e.stopImmediatePropagation();
      objDragState.active = false;
      objDragState.pointerId = null;
      domEl.releasePointerCapture?.(e.pointerId);
      controls.enabled = !walkModeRef.current;
      setIsDraggingObj(false);
      if (objDragState.editableId !== SCALE_AVATAR_ID) {
        onMoveObjectRef.current(objDragState.editableId, [...objDragState.currentOffset]);
      }
      requestRender();
    };

    const onWindowBlur = () => {
      walkState.keys.clear();
      walkState.isDragging = false;
      walkState.pointerId = null;
      if (objDragState.active) {
        objDragState.active = false;
        objDragState.pointerId = null;
        controls.enabled = !walkModeRef.current;
        setIsDraggingObj(false);
        if (objDragState.editableId !== SCALE_AVATAR_ID) {
          onMoveObjectRef.current(objDragState.editableId, [...objDragState.currentOffset]);
        }
      }
      if (bathroom.wallHover.clearHover()) {
        requestRender();
      }
    };

    // Keyboard: Esc exits move mode / deselects / reverts active wall paint; Arrow keys nudge selected object in Move Mode
    const onSelectionKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (
        e.code === 'KeyR' &&
        electricalPlaceKindRef.current &&
        supportsVerticalOrientation(electricalPlaceKindRef.current)
      ) {
        e.preventDefault();
        const nextOrient: ElectricalOrientation =
          electricalOrientationRef.current === 'vertical' ? 'horizontal' : 'vertical';
        electricalOrientationRef.current = nextOrient;
        onChangeElectricalOrientationRef.current(nextOrient);
        return;
      }
      if (measureToolActiveRef.current) {
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
          if (!lastMeasurePointerRef.current.shiftKey) {
            lastMeasurePointerRef.current.shiftKey = true;
            refreshMeasureHover(true);
          }
          return;
        }
        if (e.key === 'Escape') {
          const cur = measureRuler.getSummary();
          if (cur.hasStartPoint) {
            e.preventDefault();
            setMeasureSummary(measureRuler.cancelActivePoint());
            requestRender();
            return;
          }
        }
        if (e.key === 'Backspace' || e.key === 'Delete') {
          const cur = measureRuler.getSummary();
          if (cur.hasStartPoint) {
            e.preventDefault();
            setMeasureSummary(measureRuler.cancelActivePoint());
            requestRender();
            return;
          }
          if (cur.count > 0) {
            e.preventDefault();
            setMeasureSummary(measureRuler.removeLastCompleted());
            requestRender();
            return;
          }
        }
      }
      if (e.key === 'Escape' && selectedElectricalIdRef.current) {
        e.preventDefault();
        selectedElectricalIdRef.current = null;
        setSelectedElectricalId(null);
        bathroom.electrical.setSelectedItemId(null);
        bathroom.electrical.showRulerForItem(null);
        setActiveElectricalRuler(null);
        requestRender();
        return;
      }
      if (e.key === 'Escape' && activePaintedWallRef.current) {
        e.preventDefault();
        const active = activePaintedWallRef.current;
        activePaintedWallRef.current = null;
        setActivePaintedWall(null);
        onSetWallPaintRef.current(active.wallId, active.prevPaint);
        bathroom.wallPaint.setPreview(null, null);
        requestRender();
        return;
      }
      if (e.key === 'Escape' && selectedIdRef.current) {
        e.preventDefault();
        if (moveModeRef.current) {
          moveModeRef.current = false;
          setMoveMode(false);
        } else {
          selectedIdRef.current = null;
          setSelectedObj(null);
        }
        syncSelectionHighlight();
        requestRender();
        return;
      }

      if (moveModeRef.current && selectedIdRef.current) {
        const isArrow =
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight';
        if (!isArrow) return;

        e.preventDefault();
        e.stopImmediatePropagation();
        const step = e.shiftKey ? 0.1 : 0.02;

        if (moveAxisRef.current === 'y' && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
          const dy = e.code === 'ArrowUp' ? step : -step;
          nudgeSelectedRef.current?.(0, dy, 0);
          return;
        }

        camera.getWorldDirection(_camDir);
        _camDir.y = 0;
        if (_camDir.lengthSq() < 1e-4) {
          _camDir.set(0, 0, -1);
        } else {
          _camDir.normalize();
        }
        _camRight.crossVectors(_camDir, _upAxis).normalize();

        let wx = 0;
        let wz = 0;
        if (e.code === 'ArrowUp') {
          wx = _camDir.x * step;
          wz = _camDir.z * step;
        } else if (e.code === 'ArrowDown') {
          wx = -_camDir.x * step;
          wz = -_camDir.z * step;
        } else if (e.code === 'ArrowRight') {
          wx = _camRight.x * step;
          wz = _camRight.z * step;
        } else if (e.code === 'ArrowLeft') {
          wx = -_camRight.x * step;
          wz = -_camRight.z * step;
        }
        nudgeSelectedRef.current?.(wx, 0, wz);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (xrPresenting || objDragState.active) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      if (vrPanoModeRef.current) {
        panoState.isDragging = true;
        panoState.lastX = e.clientX;
        panoState.lastY = e.clientY;
        panoState.pointerId = e.pointerId;
        domEl.setPointerCapture?.(e.pointerId);
        return;
      }

      if (!walkModeRef.current) return;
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
      if (vrPanoModeRef.current && panoState.isDragging) {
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

      if (!walkModeRef.current || !walkState.isDragging) return;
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
        walkModeRef.current &&
        !walkState.dragMoved &&
        !moveModeRef.current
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

    // Capture-phase wheel rotates selected object around its own vertical center axis while in Move Mode
    let wheelRotateAccum = 0;
    const onObjectWheelRotate = (e: WheelEvent) => {
      if (!moveModeRef.current || !selectedIdRef.current) return;
      if (vrPanoModeRef.current || xrPresenting) return;
      const activeObj = getActiveEditableObject(selectedIdRef.current);
      if (!activeObj) return;

      e.preventDefault();
      e.stopImmediatePropagation();

      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (rawDelta === 0) return;

      const stepDeg = e.shiftKey ? 5 : 15;
      let steps = 0;
      if (Math.abs(rawDelta) >= 40) {
        // Discrete mouse wheel detent -> 1 crisp step per notch
        wheelRotateAccum = 0;
        steps = rawDelta < 0 ? 1 : -1;
      } else {
        // Smooth trackpad gesture -> accumulate to avoid hypersensitive spinning
        wheelRotateAccum += rawDelta;
        const threshold = 36;
        while (Math.abs(wheelRotateAccum) >= threshold) {
          steps += wheelRotateAccum < 0 ? 1 : -1;
          wheelRotateAccum -= Math.sign(wheelRotateAccum) * threshold;
        }
      }

      if (steps !== 0) {
        rotateSelectedRef.current?.(steps * stepDeg);
      }
    };

    // Mouse wheel in Walk Mode gently steps forward/backward along horizontal gaze
    const onWheel = (e: WheelEvent) => {
      if (!walkModeRef.current) return;
      e.preventDefault();
      walkState.clickTarget = null;
      walkMarker.visible = false;
      const dir = e.deltaY < 0 ? 1 : -1;
      const impulse = 1.95 * dir;
      walkState.vx += -Math.sin(walkState.yaw) * impulse;
      walkState.vz += -Math.cos(walkState.yaw) * impulse;
      requestRender();
    };

    // Real-time 3D Wall Hover Dimension Visualizer & Paint Roller Wall Hover Live Preview
    const wallHoverNdc = new THREE.Vector2();
    let lastWallHoverMs = 0;
    const onWallHoverPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (electricalDragActiveRef.current) {
        if (bathroom.wallHover.clearHover()) {
          requestRender();
        }
        return;
      }

      // Click-to-place Electrical Mode: live 3D fixture preview + center-to-edge 3D ruler on hovered wall
      if (electricalPlaceKindRef.current) {
        if (bathroom.wallHover.clearHover()) {
          requestRender();
        }
        if (
          xrPresenting ||
          vrPanoModeRef.current ||
          walkState.isDragging ||
          panoState.isDragging ||
          e.buttons !== 0
        ) {
          return;
        }
        const now = performance.now();
        if (now - lastWallHoverMs < 20) return;
        lastWallHoverMs = now;

        const rect = domEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        wallHoverNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        wallHoverNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

        const placeOrientation = resolveElectricalOrientation(
          electricalPlaceKindRef.current,
          electricalOrientationRef.current
        );
        const hit = bathroom.electrical.pickWallPlacementFromNdc(
          wallHoverNdc,
          camera,
          electricalPlaceKindRef.current,
          bathroom.scene,
          !e.altKey,
          placeOrientation
        );
        if (hit) {
          bathroom.electrical.setPreview(
            {
              kind: electricalPlaceKindRef.current,
              color: electricalDefaultColorRef.current,
              wallId: hit.wallId,
              u: hit.u,
              y: hit.y,
              orientation: placeOrientation,
            },
            null
          );
          bathroom.electrical.updateRulerScales(camera);
          setActiveElectricalRuler(hit.ruler);
        } else {
          bathroom.electrical.setPreview(null, null);
          setActiveElectricalRuler(null);
        }
        requestRender();
        return;
      }

      // Straight-line Tape Measure Mode: live surface reticle + stretching 3D distance line
      if (measureToolActiveRef.current) {
        if (bathroom.wallHover.clearHover()) {
          requestRender();
        }
        if (
          xrPresenting ||
          vrPanoModeRef.current ||
          walkState.isDragging ||
          panoState.isDragging ||
          e.buttons !== 0
        ) {
          return;
        }
        const now = performance.now();
        if (now - lastWallHoverMs < 20) return;
        lastWallHoverMs = now;

        const rect = domEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        wallHoverNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        wallHoverNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

        lastMeasurePointerRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          inside: true,
          shiftKey: e.shiftKey,
        };
        const mode = getEffectiveMeasureMode();
        setResolvedMeasureMode((prev) => (prev === mode ? prev : mode));
        const hit = measureRuler.pickSurfaceFromNdc(wallHoverNdc, camera, bathroom.scene, navBounds);
        const nextSummary = measureRuler.updateHover(hit, mode, e.shiftKey, camera);
        if (nextSummary.hasStartPoint) {
          setMeasureSummary(nextSummary);
        }
        requestRender();
        return;
      }

      // Paint Roller Mode: highlight & live-repaint hovered wall in real time
      if (paintToolActiveRef.current) {
        if (bathroom.wallHover.clearHover()) {
          requestRender();
        }
        if (
          xrPresenting ||
          vrPanoModeRef.current ||
          walkState.isDragging ||
          panoState.isDragging ||
          e.buttons !== 0
        ) {
          return;
        }
        const now = performance.now();
        if (now - lastWallHoverMs < 24) return;
        lastWallHoverMs = now;

        const rect = domEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        wallHoverNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        wallHoverNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

        const hit = bathroom.wallPaint.pickWallFromNdc(wallHoverNdc, camera, bathroom.scene);
        const locked = activePaintedWallRef.current;

        if (hit && hit.blocked) {
          if (locked) {
            bathroom.wallPaint.setPreview(locked.wallId, locked.appliedPaint, 'selected');
          } else {
            bathroom.wallPaint.setPreview(null, null);
          }
          const blockedKey = `blocked:${hit.wallId}`;
          if (hoveredPaintWallIdRef.current !== blockedKey) {
            hoveredPaintWallIdRef.current = blockedKey;
            setHoveredPaintWall({
              wallId: hit.wallId,
              roomName: hit.roomName,
              wallName: hit.wallName,
              blockedReason: hit.blockedReason ?? 'Плитку красить нельзя',
            });
            requestRender();
          }
        } else if (hit) {
          if (locked && hit.wallId === locked.wallId) {
            bathroom.wallPaint.setPreview(locked.wallId, locked.appliedPaint, 'selected');
          } else {
            bathroom.wallPaint.setPreview(hit.wallId, paintToolSpecRef.current, 'hover');
          }
          if (hoveredPaintWallIdRef.current !== hit.wallId) {
            hoveredPaintWallIdRef.current = hit.wallId;
            setHoveredPaintWall({
              wallId: hit.wallId,
              roomName: hit.roomName,
              wallName: hit.wallName,
            });
          }
          requestRender();
        } else {
          if (locked) {
            bathroom.wallPaint.setPreview(locked.wallId, locked.appliedPaint, 'selected');
          } else {
            bathroom.wallPaint.setPreview(null, null);
          }
          if (hoveredPaintWallIdRef.current !== null) {
            hoveredPaintWallIdRef.current = null;
            setHoveredPaintWall(null);
            requestRender();
          }
        }
        return;
      }

      if (
        dimensionModeRef.current === 'off' ||
        xrPresenting ||
        vrPanoModeRef.current ||
        objDragState.active ||
        moveModeRef.current ||
        walkState.isDragging ||
        panoState.isDragging ||
        e.buttons !== 0
      ) {
        if (bathroom.wallHover.clearHover()) {
          requestRender();
        }
        return;
      }

      const now = performance.now();
      if (now - lastWallHoverMs < 32) return;
      lastWallHoverMs = now;

      const rect = domEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      wallHoverNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      wallHoverNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (
        bathroom.wallHover.updateHoverFromNdc(
          wallHoverNdc,
          camera,
          viewModeRef.current,
          walkModeRef.current
        )
      ) {
        requestRender();
      }
    };

    const onWallHoverPointerLeave = () => {
      if (measureToolActiveRef.current) {
        lastMeasurePointerRef.current.inside = false;
        measureRuler.hideReticle();
        requestRender();
      }
      if (electricalPlaceKindRef.current && !electricalDragActiveRef.current) {
        bathroom.electrical.setPreview(null, null);
        setActiveElectricalRuler(null);
        requestRender();
      }
      if (paintToolActiveRef.current) {
        const locked = activePaintedWallRef.current;
        if (locked) {
          bathroom.wallPaint.setPreview(locked.wallId, locked.appliedPaint, 'selected');
        } else {
          bathroom.wallPaint.setPreview(null, null);
        }
        if (hoveredPaintWallIdRef.current !== null) {
          hoveredPaintWallIdRef.current = null;
          setHoveredPaintWall(null);
        }
        requestRender();
      }
      if (bathroom.wallHover.clearHover()) {
        requestRender();
      }
    };

    window.addEventListener('keydown', onSelectionKeyDown, { capture: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    domEl.addEventListener('dblclick', onDoubleClick);
    domEl.addEventListener('pointerdown', onObjectPointerDown, { capture: true });
    domEl.addEventListener('pointermove', onObjectPointerMove, { capture: true });
    domEl.addEventListener('pointerup', finishObjectDrag, { capture: true });
    domEl.addEventListener('pointercancel', finishObjectDrag, { capture: true });
    domEl.addEventListener('wheel', onObjectWheelRotate, { capture: true, passive: false });
    domEl.addEventListener('pointerdown', onTapPointerDown);
    domEl.addEventListener('pointermove', onTapPointerMove);
    domEl.addEventListener('pointerup', onTapPointerUp);
    domEl.addEventListener('pointercancel', onTapPointerCancel);
    domEl.addEventListener('pointerdown', onPointerDown);
    domEl.addEventListener('pointermove', onPointerMove);
    domEl.addEventListener('pointerup', onPointerUp);
    domEl.addEventListener('pointercancel', onPointerCancel);
    domEl.addEventListener('pointermove', onWallHoverPointerMove, { passive: true });
    domEl.addEventListener('pointerleave', onWallHoverPointerLeave);
    domEl.addEventListener('wheel', onWheel, { passive: false });

    // WebGL context loss safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    const onContextRestored = () => {
      requestRender();
    };
    domEl.addEventListener('webglcontextlost', onContextLost);
    domEl.addEventListener('webglcontextrestored', onContextRestored);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let wasAnimating = false;
    let disposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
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

    function requestRender() {
      if (disposed || xrPresenting) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed || xrPresenting) {
          renderBusy = false;
          return;
        }
        renderDirty = false;
        // Avoid large idle-wake dt jump on the first frame after rest
        const dt = wasAnimating
          ? Math.min((now - lastTime) / 1000, 0.05)
          : 1 / 60;
        lastTime = now;

        let needsMoreFrames = false;

        if (vrPanoModeRef.current) {
          camera.position.set(panoState.x, getEyeHeight(), panoState.z);
          const gyroSettling = gyroController.updateCamera(camera, dt, isSoftwareGl);
          if (gyroSettling) {
            needsMoreFrames = true;
          }
        } else if (walkModeRef.current) {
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
            onRoomChangeRef.current(room);
          }
        } else {
          // Orbit Mode: smooth camera preset damping
          const tr = transitionRef.current;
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
        }

        // Auto-open hinged balcony door leaf when approaching from either side in Walk or VR mode
        const doorMoved = bathroom.updateBalconyDoor(
          walkModeRef.current || vrPanoModeRef.current,
          camera.position,
          dt,
          isSoftwareGl
        );
        if (doorMoved && !isSoftwareGl) {
          needsMoreFrames = true;
        }

        // Keep dynamic architectural cutaway aligned with current camera position & preset;
        // only invalidate cached shadow map if a wall/ceiling or door actually moved!
        const cutawayChanged = bathroom.updateCutaway(
          walkModeRef.current || vrPanoModeRef.current ? 'interior' : viewModeRef.current,
          camera.position,
          activePresetRef.current
        );
        if ((cutawayChanged || doorMoved || shadowDirtyRef.current) && renderer.shadowMap.enabled) {
          renderer.shadowMap.needsUpdate = true;
          shadowDirtyRef.current = false;
        }

        const hoverAnimating = bathroom.wallHover.updateFrame(camera, dt, isSoftwareGl);
        if (hoverAnimating && !isSoftwareGl) {
          needsMoreFrames = true;
        }

        measureRuler.updateFrame(camera);

        const drawStart = performance.now();
        renderer.render(bathroom.scene, camera);
        recordFrameFps(now, drawStart);
        updateOverlayPosition();

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMoreFrames) {
            wasAnimating = true;
            requestRender();
          } else {
            wasAnimating = false;
            persistCurrentCamera(false);
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    requestRenderRef.current = requestRender;

    const onControlChange = () => {
      if (!walkModeRef.current && !vrPanoModeRef.current && !xrPresenting) {
        requestRender();
      }
    };
    controls.addEventListener('change', onControlChange);

    const onResize = () => {
      if (!container || xrPresenting) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(getTargetPixelRatio(isSoftwareGl));
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    // Apply initial states (including restored Walk Mode pose if active) and render first frame
    if (walkModeRef.current) {
      controls.enabled = false;
      if (!savedWalkSafe) {
        const pose = nav.getInitialWalkPose(camera.position, controls.target, activePresetRef.current);
        walkState.x = pose.x;
        walkState.z = pose.z;
        walkState.yaw = pose.yaw;
        walkState.targetYaw = pose.yaw;
        walkState.pitch = pose.pitch;
        walkState.targetPitch = pose.pitch;
      }
      camera.rotation.order = 'YXZ';
      camera.position.set(walkState.x, walkState.eyeY, walkState.z);
      camera.rotation.set(walkState.pitch, walkState.yaw, 0, 'YXZ');
      camera.fov = 60;
      camera.updateProjectionMatrix();
      const room = nav.getRoomNameAt(walkState.x, walkState.z);
      walkState.lastRoom = room;
      onRoomChangeRef.current(room);
    }

    const onBeforeUnload = () => persistCurrentCamera(true);
    window.addEventListener('beforeunload', onBeforeUnload);

    if (overlayRef.current) {
      overlayRef.current.style.opacity = '0';
      overlayRef.current.style.pointerEvents = 'none';
    }

    bathroom.setLightingMode(lightingMode);
    bathroom.setFloorFinish(floorFinish);
    bathroom.setDesignConfig(designConfig);
    bathroom.setObjectEdits(objectEditsRef.current, glbEditCallbacksRef.current);
    bathroom.setDimensionMode(dimensionMode);
    bathroom.updateCutaway(
      walkModeRef.current ? 'interior' : viewModeRef.current,
      camera.position,
      activePresetRef.current
    );
    shadowDirtyRef.current = true;
    requestRender();

    return () => {
      persistCurrentCamera(true);
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onSelectionKeyDown, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      domEl.removeEventListener('dblclick', onDoubleClick);
      domEl.removeEventListener('pointerdown', onObjectPointerDown, { capture: true });
      domEl.removeEventListener('pointermove', onObjectPointerMove, { capture: true });
      domEl.removeEventListener('pointerup', finishObjectDrag, { capture: true });
      domEl.removeEventListener('pointercancel', finishObjectDrag, { capture: true });
      domEl.removeEventListener('wheel', onObjectWheelRotate, { capture: true });
      domEl.removeEventListener('pointerdown', onTapPointerDown);
      domEl.removeEventListener('pointermove', onTapPointerMove);
      domEl.removeEventListener('pointerup', onTapPointerUp);
      domEl.removeEventListener('pointercancel', onTapPointerCancel);
      domEl.removeEventListener('pointerdown', onPointerDown);
      domEl.removeEventListener('pointermove', onPointerMove);
      domEl.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('pointercancel', onPointerCancel);
      domEl.removeEventListener('pointermove', onWallHoverPointerMove);
      domEl.removeEventListener('pointerleave', onWallHoverPointerLeave);
      domEl.removeEventListener('wheel', onWheel);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      domEl.removeEventListener('webglcontextlost', onContextLost);
      domEl.removeEventListener('webglcontextrestored', onContextRestored);
      gyroController.stop();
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
      scaleAvatar.dispose();
      selectionHelper.dispose();
      measureRuler.dispose();
      measureRulerRef.current = null;
      refreshMeasureHoverRef.current = null;
      walkMarkerGeo.dispose();
      walkMarkerMat.dispose();
      controls.dispose();
      envTarget.dispose();
      bathroom.dispose();
      renderer.dispose();
      if (domEl.parentNode === container) {
        container.removeChild(domEl);
      }
      controllerRef.current = null;
      cameraRef.current = null;
      domElRef.current = null;
      requestRenderRef.current = null;
      syncWalkModeRef.current = null;
      syncVrPanoModeRef.current = null;
      moveVrViewpointRef.current = null;
      recenterVrRef.current = null;
      syncAvatarStateRef.current = null;
      placeAvatarBeforeViewRef.current = null;
      if (captureCameraRef) captureCameraRef.current = null;
      if (applyCameraRef) applyCameraRef.current = null;
      if (getSpawnPoseRef) getSpawnPoseRef.current = null;
      if (focusPlacedObjectRef) focusPlacedObjectRef.current = null;
      if (vrActionsRef) vrActionsRef.current = null;
      nudgeSelectedRef.current = null;
      rotateSelectedRef.current = null;
      setSelectedRotationRef.current = null;
      syncSelectionHighlightRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleApplyPaintedWall = useCallback(() => {
    const active = activePaintedWallRef.current;
    if (!active) return;
    onSetWallPaintRef.current(active.wallId, active.appliedPaint);
    activePaintedWallRef.current = null;
    setActivePaintedWall(null);
    controllerRef.current?.wallPaint.setPreview(null, null);
    requestRenderRef.current?.();
  }, []);

  const handleCancelPaintedWall = useCallback(() => {
    const active = activePaintedWallRef.current;
    if (!active) return;
    onSetWallPaintRef.current(active.wallId, active.prevPaint);
    activePaintedWallRef.current = null;
    setActivePaintedWall(null);
    controllerRef.current?.wallPaint.setPreview(null, null);
    requestRenderRef.current?.();
  }, []);

  const handleSelectMeasureMode = useCallback((mode: MeasureProjectionMode) => {
    measureModeOverrideRef.current = mode;
    setResolvedMeasureMode(mode);
    refreshMeasureHoverRef.current?.();
  }, []);

  const handleClearMeasurements = useCallback(() => {
    const summary = measureRulerRef.current?.clearAll();
    setMeasureSummary(summary ?? { count: 0, hasStartPoint: false, active: null });
    requestRenderRef.current?.();
  }, []);

  const handleUndoLastMeasurement = useCallback(() => {
    const ruler = measureRulerRef.current;
    if (!ruler) return;
    const cur = ruler.getSummary();
    const next = cur.hasStartPoint ? ruler.cancelActivePoint() : ruler.removeLastCompleted();
    setMeasureSummary(next);
    requestRenderRef.current?.();
  }, []);

  const handleCloseSelection = useCallback(() => {
    setSelectedObj(null);
    setMoveMode(false);
    setReplaceOpen(false);
    setMoveAxis('xz');
  }, []);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedObj) return;
    if (selectedObj.id === SCALE_AVATAR_ID) {
      onHideAvatarRef.current();
    } else {
      onDeleteObjectRef.current(selectedObj.id);
    }
    setSelectedObj(null);
    setMoveMode(false);
    setReplaceOpen(false);
    setMoveAxis('xz');
  }, [selectedObj]);

  const handleResetSelected = useCallback(() => {
    if (!selectedObj) return;
    onResetObjectRef.current(selectedObj.id);
  }, [selectedObj]);

  const handleToggleMoveMode = useCallback(() => {
    setMoveMode((prev) => {
      const next = !prev;
      if (next) setReplaceOpen(false);
      return next;
    });
  }, []);

  const handleToggleReplace = useCallback(() => {
    setReplaceOpen((prev) => {
      const next = !prev;
      if (next) setMoveMode(false);
      return next;
    });
  }, []);

  const handlePickReplacement = useCallback(
    (variantId: string | null) => {
      if (!selectedObj) return;
      const prev = objectEditsRef.current;
      const existing = prev[selectedObj.id];
      const nextVariant = variantId || undefined;
      const nextEdits: ObjectEditsMap = { ...prev };
      if (
        !nextVariant &&
        !existing?.deleted &&
        !existing?.offset &&
        existing?.rotY === undefined
      ) {
        delete nextEdits[selectedObj.id];
      } else {
        nextEdits[selectedObj.id] = {
          ...existing,
          deleted: undefined,
          variant: nextVariant,
        };
      }
      objectEditsRef.current = nextEdits;
      controllerRef.current?.setObjectEdits(nextEdits, glbEditCallbacksRef.current);
      syncSelectionHighlightRef.current?.();
      shadowDirtyRef.current = true;
      requestRenderRef.current?.();
      requestAnimationFrame(() => requestRenderRef.current?.());
      onReplaceObjectRef.current(selectedObj.id, variantId);
    },
    [selectedObj]
  );

  const isSelectedScaleAvatar = selectedObj?.id === SCALE_AVATAR_ID;
  const activeOffset =
    selectedObj && !isSelectedScaleAvatar ? objectEdits[selectedObj.id]?.offset : undefined;
  const activeRotY = selectedObj
    ? isSelectedScaleAvatar
      ? avatarRotY
      : (objectEdits[selectedObj.id]?.rotY ?? 0)
    : 0;
  const displayRotY = Math.round(activeRotY) || 0;
  const activeVariantId =
    selectedObj && !isSelectedScaleAvatar ? objectEdits[selectedObj.id]?.variant : undefined;
  const activeVariantSpec = getVariantById(activeVariantId);
  const hasMovedOffset = Boolean(
    activeOffset &&
      (Math.abs(activeOffset[0]) >= 0.001 ||
        Math.abs(activeOffset[1]) >= 0.001 ||
        Math.abs(activeOffset[2]) >= 0.001)
  );
  const hasRotated = !isSelectedScaleAvatar && Math.abs(activeRotY) >= 0.05;
  const hasAnyObjectEdit =
    !isSelectedScaleAvatar && (hasMovedOffset || hasRotated || Boolean(activeVariantId));
  const isSelectedPlaced = selectedObj ? isPlacedObjectId(selectedObj.id) : false;
  const replacementOptions =
    selectedObj && !isSelectedScaleAvatar
      ? getVariantsForType(selectedObj.type, {
          standaloneOnly: isSelectedPlaced,
          preferCustomOnly: true,
          objectId: selectedObj.id,
        })
      : [];

  useEffect(() => {
    setIsEditingRot(false);
    setRotInputValue(String(Math.round(activeRotY) || 0));
  }, [selectedObj?.id, moveMode]);

  useEffect(() => {
    if (!isEditingRot) {
      setRotInputValue(String(displayRotY));
    }
  }, [displayRotY, isEditingRot]);

  const commitRotInput = useCallback(
    (raw: string) => {
      const cleaned = raw.trim().replace(',', '.').replace(/°+$/g, '');
      const parsed = Number(cleaned);
      if (cleaned !== '' && Number.isFinite(parsed)) {
        const normalized = normalizeRotationDeg(parsed);
        setSelectedRotationRef.current?.(normalized);
        setRotInputValue(String(Math.round(normalized) || 0));
      } else {
        setRotInputValue(String(displayRotY));
      }
    },
    [displayRotY]
  );

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#161817] p-6 text-center">
        <div className="max-w-md border border-white/10 bg-[#1e2120] p-6">
          <p className="text-base font-semibold text-[#f0efec]">
            WebGL недоступен в этом браузере
          </p>
          <p className="mt-2 text-sm text-[#a3a19a]">
            Включите аппаратное ускорение WebGL, чтобы просматривать интерактивную 3D сцену санузла.
          </p>
        </div>
      </div>
    );
  }

  const activePaintTextureMeta =
    WALL_PAINT_TEXTURES.find((t) => t.id === paintToolTexture) ?? WALL_PAINT_TEXTURES[0];

  const selectedElectricalItem = selectedElectricalId
    ? (designConfig.electricalItems ?? []).find((it) => it.id === selectedElectricalId) ?? null
    : null;
  const selectedElectricalMeta = selectedElectricalItem
    ? ELECTRICAL_CATALOG_MAP[selectedElectricalItem.kind]
    : null;

  const updateSelectedElectricalFromEdgeCm = (
    edge: 'left' | 'right' | 'bottom',
    cmValue: number
  ) => {
    if (!selectedElectricalItem || !activeElectricalRuler || !Number.isFinite(cmValue)) return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const distM = Math.max(0, cmValue) / 100;
    let nextU = selectedElectricalItem.u;
    let nextY = selectedElectricalItem.y;
    if (edge === 'left') {
      nextU = activeElectricalRuler.leftEdgeU + distM;
    } else if (edge === 'right') {
      nextU = activeElectricalRuler.rightEdgeU - distM;
    } else {
      nextY = distM;
    }
    const clamped = ctrl.electrical.clampItemPosition(
      selectedElectricalItem.wallId,
      selectedElectricalItem.kind,
      nextU,
      nextY,
      selectedElectricalItem.orientation
    );
    if (!clamped) return;
    onUpdateElectricalItemRef.current(selectedElectricalItem.id, {
      u: Number(clamped.u.toFixed(4)),
      y: Number(clamped.y.toFixed(4)),
    });
  };

  const setSelectedElectricalOrientation = (nextOrientation: ElectricalOrientation) => {
    if (!selectedElectricalItem || !supportsVerticalOrientation(selectedElectricalItem.kind)) {
      return;
    }
    const ctrl = controllerRef.current;
    const clamped = ctrl?.electrical.clampItemPosition(
      selectedElectricalItem.wallId,
      selectedElectricalItem.kind,
      selectedElectricalItem.u,
      selectedElectricalItem.y,
      nextOrientation
    );
    onUpdateElectricalItemRef.current(selectedElectricalItem.id, {
      orientation: nextOrientation,
      ...(clamped
        ? {
            u: Number(clamped.u.toFixed(4)),
            y: Number(clamped.y.toFixed(4)),
          }
        : {}),
    });
  };

  const activeElectricalToolKind = activeElectricalDrag?.kind ?? electricalPlaceKind;
  const activeElectricalToolMeta = activeElectricalToolKind
    ? ELECTRICAL_CATALOG_MAP[activeElectricalToolKind]
    : null;

  return (
    <div className="relative h-full w-full">
      <div
        ref={mountRef}
        className={`h-full w-full touch-none ${
          isDraggingObj || activeElectricalDrag
            ? 'cursor-grabbing'
            : electricalPlaceKind || measureToolActive
              ? 'cursor-crosshair'
              : paintToolActive
                ? hoveredPaintWall?.blockedReason
                  ? 'cursor-not-allowed'
                  : 'cursor-crosshair'
                : moveMode
                  ? 'cursor-move'
                  : walkMode
                    ? 'cursor-crosshair active:cursor-grabbing'
                    : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Discreet Top-Left FPS Counter */}
      <div
        className="pointer-events-none fixed top-3 left-3 z-20 border border-white/10 bg-[#171918]/86 px-2 py-0.5 shadow-sm select-none sm:top-5 sm:left-5"
        aria-label="Счётчик кадров в секунду"
      >
        <span
          ref={fpsTextRef}
          className="font-mono-nums text-[10px] font-medium tracking-tight text-[#b6c2ba]"
        >
          -- FPS
        </span>
      </div>

      {/* Compact Top-Center Active Straight-Line Ruler ("Рулетка") Banner */}
      {measureToolActive && !vrPanoMode && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed top-3 left-1/2 z-30 flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 border border-[#e4b468]/65 bg-[#171a19]/96 px-2.5 py-1.5 shadow-xl select-none sm:top-4 sm:flex-nowrap"
        >
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5 shrink-0 text-[#f2c97d]"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 4v8" />
            <path d="M14 4v8" />
            <path d="M2 8h12" />
            <path d="M4.5 6L2.5 8l2 2" />
            <path d="M11.5 6l2 2-2 2" />
          </svg>
          <div className="flex flex-col leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#f0efec]">
                {measureSummary.active ? (
                  <span className="font-mono-nums text-[#f5d68e]">
                    {formatMeasureDistancePrimary(measureSummary.active.distanceM)}
                  </span>
                ) : (
                  'Рулетка'
                )}
              </span>
              {measureSummary.active && (
                <span className="font-mono-nums text-[10px] text-[#c5d1c9]">
                  ({Math.round(measureSummary.active.distanceM * 100)} см)
                </span>
              )}
              {measureSummary.active &&
                measureSummary.active.mode === '3d' &&
                measureSummary.active.axisLock === 'none' &&
                measureSummary.active.horizontalM >= 0.03 &&
                measureSummary.active.verticalM >= 0.03 && (
                  <span className="font-mono-nums hidden text-[10px] text-[#9eb0a4] sm:inline">
                    · ↔ {Math.round(measureSummary.active.horizontalM * 100)} · ↕{' '}
                    {Math.round(measureSummary.active.verticalM * 100)} см
                  </span>
                )}
              {measureSummary.active && measureSummary.active.axisLock !== 'none' && (
                <span className="text-[10px] font-medium text-[#9ce2b4]">
                  ·{' '}
                  {measureSummary.active.axisLock === 'y'
                    ? 'Высота Y'
                    : measureSummary.active.axisLock === 'x'
                      ? 'Ось X'
                      : 'Ось Z'}
                </span>
              )}
            </div>
            <span className="text-[9.5px] text-[#9eb0a4]">
              {measureSummary.hasStartPoint
                ? 'Кликните вторую точку · Shift — по осям · Esc — отмена'
                : 'Кликните две точки для замера · перетаскивание вращает камеру'}
            </span>
          </div>

          <div
            className="flex shrink-0 items-center bg-[#222625] p-0.5"
            role="group"
            aria-label="Режим измерения"
          >
            <button
              type="button"
              onClick={() => handleSelectMeasureMode('3d')}
              title="Прямая линия в 3D (учитывает высоту)"
              className={`px-2 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                resolvedMeasureMode === '3d'
                  ? 'bg-[#e4b468] text-[#141716]'
                  : 'text-[#a3a19a] hover:text-white'
              }`}
            >
              3D
            </button>
            <button
              type="button"
              onClick={() => handleSelectMeasureMode('horizontal')}
              title="Горизонтальная линия по плану (игнорирует перепад высоты)"
              className={`px-2 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                resolvedMeasureMode === 'horizontal'
                  ? 'bg-[#e4b468] text-[#141716]'
                  : 'text-[#a3a19a] hover:text-white'
              }`}
            >
              План
            </button>
          </div>

          {(measureSummary.count > 0 || measureSummary.hasStartPoint) && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleUndoLastMeasurement}
                title="Убрать последний замер (Backspace)"
                className="border border-white/14 bg-[#222524] p-1 text-[#d1cfc8] transition-colors hover:border-white/30 hover:bg-[#2c302e] hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={handleClearMeasurements}
                title="Очистить все замеры"
                className="flex items-center gap-1 border border-white/14 bg-[#222524] px-2 py-1 text-[10.5px] font-medium text-[#d8d6cf] transition-colors hover:border-[#c97e7e]/60 hover:bg-[#322222] hover:text-[#f5c8c8]"
              >
                <Trash2 className="h-3 w-3" />
                <span>Сброс</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => onExitMeasureToolRef.current()}
            className="border border-white/15 bg-[#232926] px-2 py-1 text-[10.5px] font-medium text-[#e5ebe7] transition-colors hover:border-white/30 hover:bg-[#2d3530] hover:text-white"
          >
            Готово
          </button>
        </div>
      )}

      {/* Compact Top-Center Active Paint Roller Banner */}
      {paintToolActive && !vrPanoMode && (
        <div
          className={`pointer-events-auto fixed top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 border bg-[#171a19]/96 px-2.5 py-1.5 shadow-xl select-none sm:top-4 ${
            hoveredPaintWall?.blockedReason
              ? 'border-[#d4926a]/75'
              : 'border-[#7a9181]/60'
          }`}
        >
          <PaintRoller
            className={`h-3.5 w-3.5 shrink-0 ${
              hoveredPaintWall?.blockedReason ? 'text-[#e8a47c]' : 'text-[#9ce2b4]'
            }`}
          />
          <span
            className="h-3.5 w-3.5 shrink-0 border border-white/25"
            style={{ backgroundColor: paintToolColor }}
          />
          <div className="flex flex-col leading-tight">
            <span className="text-[11px] font-semibold text-[#f0efec]">
              {hoveredPaintWall
                ? `${hoveredPaintWall.roomName} · ${hoveredPaintWall.wallName}`
                : `Валик · ${activePaintTextureMeta.shortLabel}`}
            </span>
            <span
              className={`text-[9.5px] ${
                hoveredPaintWall?.blockedReason ? 'font-medium text-[#f0b48f]' : 'text-[#9eb0a4]'
              }`}
            >
              {hoveredPaintWall?.blockedReason
                ? hoveredPaintWall.blockedReason
                : activePaintedWall
                  ? 'Выберите «Применить» или «Отменить» на стене'
                  : 'Наведите на стену и нажмите, чтобы покрасить'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onExitPaintToolRef.current()}
            className="ml-1 border border-white/15 bg-[#232926] px-2 py-1 text-[10.5px] font-medium text-[#e5ebe7] transition-colors hover:border-white/30 hover:bg-[#2d3530] hover:text-white"
          >
            Готово
          </button>
        </div>
      )}

      {/* Floating On-Wall «Применить» / «Отменить» Action Bar */}
      <div
        ref={paintOverlayRef}
        style={{ opacity: 0, pointerEvents: 'none', willChange: 'transform, opacity' }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="fixed top-0 left-0 z-30 transition-opacity duration-100 select-none"
      >
        {activePaintedWall && paintToolActive && (
          <div className="min-w-[232px] border border-[#e4b468]/55 bg-[#171a19]/96 shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-2.5 py-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-3.5 w-3.5 shrink-0 border border-white/25"
                  style={{ backgroundColor: activePaintedWall.appliedPaint.color }}
                />
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-tight font-semibold text-[#f0efec]">
                    {activePaintedWall.roomName} · {activePaintedWall.wallName}
                  </div>
                  <div className="truncate text-[9.5px] leading-tight text-[#a9b5ad]">
                    {
                      (
                        WALL_PAINT_TEXTURES.find(
                          (t) => t.id === activePaintedWall.appliedPaint.texture
                        ) ?? WALL_PAINT_TEXTURES[0]
                      ).label
                    }
                  </div>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1.5">
              <button
                type="button"
                onClick={handleApplyPaintedWall}
                className="flex items-center justify-center gap-1 border border-[#7a9181]/80 bg-[#243329] px-2.5 py-1.5 text-[11px] font-semibold text-[#eef7f1] transition-colors hover:bg-[#2e4335] hover:text-white"
              >
                <Check className="h-3.5 w-3.5 text-[#9ce2b4]" />
                <span>Применить</span>
              </button>
              <button
                type="button"
                onClick={handleCancelPaintedWall}
                className="flex items-center justify-center gap-1 border border-white/14 bg-[#222524] px-2.5 py-1.5 text-[11px] font-medium text-[#d8d6cf] transition-colors hover:border-[#c97e7e]/60 hover:bg-[#322222] hover:text-[#f5c8c8]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Отменить</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Top-Center Live Electrical Placement / Drag Ruler Banner */}
      {activeElectricalToolMeta && !vrPanoMode && (
        <div className="pointer-events-auto fixed top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 border border-[#e4b468]/65 bg-[#171a19]/96 px-3 py-1.5 shadow-xl select-none sm:top-4">
          <Plug className="h-3.5 w-3.5 shrink-0 text-[#f2c97d]" />
          <div className="flex flex-col leading-tight">
            <span className="text-[11px] font-semibold text-[#f0efec]">
              {activeElectricalDrag?.repositionItemId
                ? `Перемещение · ${activeElectricalToolMeta.label}`
                : activeElectricalToolMeta.label}
              {activeElectricalRuler
                ? ` · ${activeElectricalRuler.roomName} (${activeElectricalRuler.wallName})`
                : ''}
            </span>
            <span className="font-mono-nums text-[10px] text-[#e5d2ad]">
              {activeElectricalRuler ? (
                <>
                  От центра: пол{' '}
                  <strong className="text-[#f5d38c]">
                    {Math.round(activeElectricalRuler.bottomDistM * 100)} см
                  </strong>
                  {' · '}слева{' '}
                  <strong className="text-[#eef2f0]">
                    {Math.round(activeElectricalRuler.leftDistM * 100)} см
                  </strong>
                  {' · '}справа{' '}
                  <strong className="text-[#eef2f0]">
                    {Math.round(activeElectricalRuler.rightDistM * 100)} см
                  </strong>
                  {activeElectricalRuler.snappedHeightCm !== null && (
                    <span className="ml-1.5 text-[#9ce2b4]">
                      · стандарт {activeElectricalRuler.snappedHeightCm} см
                    </span>
                  )}
                  {activeElectricalToolKind && supportsVerticalOrientation(activeElectricalToolKind) && (
                    <span className="ml-1.5 text-[#b5beb8]">· R — повернуть</span>
                  )}
                </>
              ) : activeElectricalDrag ? (
                activeElectricalToolKind && supportsVerticalOrientation(activeElectricalToolKind)
                  ? 'Наведите на стену и отпустите · R — вертикально/горизонтально'
                  : 'Наведите на любую стену и отпустите · Alt — без привязки к высоте'
              ) : (
                'Наведите на стену и нажмите, чтобы установить · двойной клик меняет цвет'
              )}
            </span>
          </div>
          {electricalPlaceKind &&
            !activeElectricalDrag &&
            supportsVerticalOrientation(electricalPlaceKind) && (
              <button
                type="button"
                onClick={() =>
                  onChangeElectricalOrientationRef.current(
                    electricalOrientation === 'vertical' ? 'horizontal' : 'vertical'
                  )
                }
                className="flex items-center gap-1 border border-[#e4b468]/45 bg-[#262218] px-2 py-1 text-[10px] font-medium text-[#f5dfb1] transition-colors hover:border-[#e4b468] hover:bg-[#322c1f]"
                title="Повернуть розетку (R)"
              >
                <RotateCw className="h-3 w-3" />
                <span>{electricalOrientation === 'vertical' ? 'Вертик.' : 'Гориз.'}</span>
              </button>
            )}
          {electricalPlaceKind && !activeElectricalDrag && (
            <button
              type="button"
              onClick={() => onCancelElectricalPlaceRef.current()}
              className="ml-1 border border-white/15 bg-[#232926] px-2 py-1 text-[10.5px] font-medium text-[#e5ebe7] transition-colors hover:border-white/30 hover:bg-[#2d3530] hover:text-white"
            >
              Готово
            </button>
          )}
        </div>
      )}

      {/* Cursor-following chip while dragging a socket/switch off-wall */}
      {electricalDragChip && !electricalDragChip.onWall && (
        <div
          className="pointer-events-none fixed top-0 left-0 z-50 flex items-center gap-2 border border-[#e4b468]/70 bg-[#171a19]/96 px-2.5 py-1.5 shadow-2xl select-none"
          style={{
            transform: `translate3d(${Math.round(electricalDragChip.x + 14)}px, ${Math.round(
              electricalDragChip.y + 14
            )}px, 0)`,
          }}
        >
          <span
            className="h-3.5 w-3.5 shrink-0 border border-white/30"
            style={{ backgroundColor: electricalDragChip.color }}
          />
          <div className="flex flex-col leading-tight">
            <span className="text-[11px] font-semibold text-[#f3f2ee]">
              {electricalDragChip.label}
            </span>
            <span className="text-[9.5px] text-[#e4c489]">Перетяните на стену</span>
          </div>
        </div>
      )}

      {/* Floating Screen-Anchored Electrical Socket/Switch Editor (Double-Click) */}
      <div
        ref={electricalOverlayRef}
        style={{ opacity: 0, pointerEvents: 'none', willChange: 'transform, opacity' }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="fixed top-0 left-0 z-30 transition-opacity duration-100 select-none"
      >
        {selectedElectricalItem &&
          selectedElectricalMeta &&
          !activeElectricalDrag &&
          !paintToolActive && (
            <div className="w-[276px] border border-[#e4b468]/55 bg-[#171a19]/96 shadow-2xl">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-2.5 py-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-3.5 w-3.5 shrink-0 border border-white/30"
                    style={{ backgroundColor: selectedElectricalItem.color }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] leading-tight font-semibold text-[#f0efec]">
                      {selectedElectricalMeta.label}
                    </div>
                    <div className="truncate text-[9.5px] leading-tight text-[#a9b5ad]">
                      {activeElectricalRuler
                        ? `${activeElectricalRuler.roomName} · ${activeElectricalRuler.wallName}`
                        : selectedElectricalMeta.subtitle}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedElectricalId(null)}
                  className="p-0.5 text-[#8f9590] hover:text-white"
                  aria-label="Закрыть панель электрики"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Color Picker */}
              <div className="border-b border-white/10 px-2.5 py-2">
                <div className="mb-1.5 flex items-center justify-between text-[9.5px] tracking-wide text-[#9ca39e] uppercase">
                  <span>Цвет рамки и клавиш</span>
                  <span className="font-mono-nums text-[#cfcec7] normal-case">
                    {ELECTRICAL_COLORS.find(
                      (c) => c.hex.toLowerCase() === selectedElectricalItem.color.toLowerCase()
                    )?.name ?? selectedElectricalItem.color.toUpperCase()}
                  </span>
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {ELECTRICAL_COLORS.map((swatch) => {
                    const active =
                      selectedElectricalItem.color.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() =>
                          onUpdateElectricalItemRef.current(selectedElectricalItem.id, {
                            color: swatch.hex,
                          })
                        }
                        title={swatch.name}
                        className={`h-6 w-full border transition-transform ${
                          active
                            ? 'scale-105 border-[#f2c97d] ring-1 ring-[#f2c97d]'
                            : 'border-white/20 hover:border-white/60'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    );
                  })}
                </div>
                <label className="mt-1.5 flex cursor-pointer items-center justify-between border border-white/10 bg-[#1e2221] px-2 py-1 text-[10px] text-[#c8cec9] hover:border-white/25">
                  <span>Свой оттенок</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono-nums text-[9.5px] text-[#9fa8a1]">
                      {selectedElectricalItem.color.toUpperCase()}
                    </span>
                    <input
                      type="color"
                      value={selectedElectricalItem.color}
                      onChange={(e) =>
                        onUpdateElectricalItemRef.current(selectedElectricalItem.id, {
                          color: normalizeElectricalColor(e.target.value),
                        })
                      }
                      className="h-4 w-6 cursor-pointer border border-white/20 bg-transparent p-0"
                    />
                  </div>
                </label>
              </div>

              {/* Exact Center-to-Edge Measurements (cm) */}
              {activeElectricalRuler && (
                <div className="border-b border-white/10 px-2.5 py-2">
                  <div className="mb-1.5 flex items-center justify-between text-[9.5px] tracking-wide text-[#9ca39e] uppercase">
                    <span>От центра до граней (см)</span>
                    <span className="font-mono-nums text-[#8e9991] normal-case">
                      потолок {Math.round(activeElectricalRuler.topDistM * 100)} см
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="flex flex-col gap-0.5 text-[9.5px] text-[#a5aea8]">
                      <span>Слева</span>
                      <input
                        type="number"
                        min={4}
                        max={900}
                        step={1}
                        value={Math.round(activeElectricalRuler.leftDistM * 100)}
                        onChange={(e) =>
                          updateSelectedElectricalFromEdgeCm('left', Number(e.target.value))
                        }
                        className="font-mono-nums w-full border border-white/15 bg-[#1e2221] px-1.5 py-1 text-[11px] font-medium text-[#f2f1ed] focus:border-[#e4b468] focus:outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-[9.5px] text-[#a5aea8]">
                      <span>Справа</span>
                      <input
                        type="number"
                        min={4}
                        max={900}
                        step={1}
                        value={Math.round(activeElectricalRuler.rightDistM * 100)}
                        onChange={(e) =>
                          updateSelectedElectricalFromEdgeCm('right', Number(e.target.value))
                        }
                        className="font-mono-nums w-full border border-white/15 bg-[#1e2221] px-1.5 py-1 text-[11px] font-medium text-[#f2f1ed] focus:border-[#e4b468] focus:outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-[9.5px] text-[#e5c98e]">
                      <span>От пола</span>
                      <input
                        type="number"
                        min={10}
                        max={280}
                        step={1}
                        value={Math.round(activeElectricalRuler.bottomDistM * 100)}
                        onChange={(e) =>
                          updateSelectedElectricalFromEdgeCm('bottom', Number(e.target.value))
                        }
                        className="font-mono-nums w-full border border-[#e4b468]/45 bg-[#232018] px-1.5 py-1 text-[11px] font-semibold text-[#f7dca0] focus:border-[#f2c97d] focus:outline-none"
                      />
                    </label>
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1">
                    {[30, 90, 110].map((cm) => {
                      const activeH =
                        Math.abs(Math.round(activeElectricalRuler.bottomDistM * 100) - cm) <= 1;
                      return (
                        <button
                          key={cm}
                          type="button"
                          onClick={() => updateSelectedElectricalFromEdgeCm('bottom', cm)}
                          className={`font-mono-nums border py-0.5 text-[9.5px] transition-colors ${
                            activeH
                              ? 'border-[#e4b468]/75 bg-[#2d271a] text-[#f7dca0]'
                              : 'border-white/10 bg-[#1e2221] text-[#b4bbb6] hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {cm} см
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Orientation toggle strictly for 2-gang and 3-gang sockets */}
              {supportsVerticalOrientation(selectedElectricalItem.kind) && (
                <div className="border-b border-white/10 px-2.5 py-2">
                  <div className="mb-1.5 text-[9.5px] tracking-wide text-[#9ca39e] uppercase">
                    Ориентация
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedElectricalOrientation('horizontal')}
                      className={`border py-1 text-[10.5px] font-medium transition-colors ${
                        (selectedElectricalItem.orientation ?? 'horizontal') === 'horizontal'
                          ? 'border-[#e4b468]/75 bg-[#2d271a] text-[#f7dca0]'
                          : 'border-white/10 bg-[#1e2221] text-[#b4bbb6] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      Горизонтально
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedElectricalOrientation('vertical')}
                      className={`border py-1 text-[10.5px] font-medium transition-colors ${
                        selectedElectricalItem.orientation === 'vertical'
                          ? 'border-[#e4b468]/75 bg-[#2d271a] text-[#f7dca0]'
                          : 'border-white/10 bg-[#1e2221] text-[#b4bbb6] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      Вертикально
                    </button>
                  </div>
                </div>
              )}

              {/* Actions: Drag to Move / Delete */}
              <div className="grid grid-cols-2 gap-1.5 p-1.5">
                <button
                  type="button"
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === 'mouse') return;
                    e.preventDefault();
                    e.stopPropagation();
                    setRepositionElectricalSession({
                      kind: selectedElectricalItem.kind,
                      color: selectedElectricalItem.color,
                      orientation: selectedElectricalItem.orientation,
                      startX: e.clientX,
                      startY: e.clientY,
                      repositionItemId: selectedElectricalItem.id,
                    });
                  }}
                  className="flex cursor-grab items-center justify-center gap-1 border border-[#e4b468]/50 bg-[#27231a] px-2 py-1.5 text-[10.5px] font-medium text-[#f5dfb1] transition-colors hover:border-[#e4b468] hover:bg-[#332d1f] active:cursor-grabbing"
                  title="Зажмите и перетяните на новое место на стене"
                >
                  <Move className="h-3.5 w-3.5" />
                  <span>Перетянуть</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = selectedElectricalItem.id;
                    setSelectedElectricalId(null);
                    onDeleteElectricalItemRef.current(id);
                  }}
                  className="flex items-center justify-center gap-1 border border-white/14 bg-[#222524] px-2 py-1.5 text-[10.5px] font-medium text-[#d8d6cf] transition-colors hover:border-[#c97e7e]/60 hover:bg-[#322222] hover:text-[#f5c8c8]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Удалить</span>
                </button>
              </div>
            </div>
          )}
      </div>

      {/* Non-blocking GLB Load Error Notice */}
      {glbLoadError && (
        <div className="fixed top-12 left-3 z-30 flex max-w-md items-center gap-2 border border-[#c47c7c]/45 bg-[#261919]/95 px-3 py-1.5 text-[11px] text-[#f2c8c8] shadow-xl sm:top-14 sm:left-5">
          <span className="min-w-0 flex-1 leading-snug">{glbLoadError}</span>
          <button
            type="button"
            onClick={() => setGlbLoadError('')}
            className="shrink-0 text-[#f2c8c8]/70 hover:text-white"
            aria-label="Скрыть уведомление"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Screen-Anchored Floating Object Action Bar (Move / Replace / Reset / Delete) */}
      <div
        ref={overlayRef}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onWheel={(e) => {
          if (!moveMode || !selectedObj) return;
          e.preventDefault();
          e.stopPropagation();
          const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
          if (rawDelta === 0) return;
          setIsEditingRot(false);
          const stepDeg = e.shiftKey ? 5 : 15;
          rotateSelectedRef.current?.((rawDelta < 0 ? 1 : -1) * stepDeg);
        }}
        style={{
          left: 0,
          top: 0,
          willChange: 'transform',
        }}
        className="fixed z-30 select-none"
      >
        {selectedObj && (
          <div className="border border-white/16 bg-[#171918]/96 shadow-2xl">
            {/* Object Title + Type Tag + Close */}
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-2.5 py-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 shrink-0 ${
                    moveMode
                      ? 'bg-[#e4b468]'
                      : replaceOpen
                        ? 'bg-[#7a9181]'
                        : 'bg-[#9cb8a4]'
                  }`}
                />
                <span className="max-w-[168px] truncate text-[11px] font-semibold text-[#f0efec]">
                  {selectedObj.label}
                </span>
                <span className="shrink-0 border border-white/10 bg-[#202422] px-1.5 py-0.5 text-[9.5px] font-medium text-[#9eb2a4]">
                  {isSelectedScaleAvatar
                    ? `${avatarHeightCm} см`
                    : isPlacedObjectId(selectedObj.id)
                      ? selectedObj.typeLabel
                      : activeVariantSpec
                        ? activeVariantSpec.label
                        : selectedObj.typeLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCloseSelection}
                className="flex h-5 w-5 items-center justify-center text-[#9c9a93] transition-colors hover:bg-white/[0.08] hover:text-white"
                title="Закрыть (Esc)"
                aria-label="Закрыть меню объекта"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Action Buttons Row: Move | Replace | Reset | Delete */}
            <div className="flex flex-wrap items-center gap-1 p-1.5">
              <button
                type="button"
                onClick={handleToggleMoveMode}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  moveMode
                    ? 'bg-[#e4b468] text-[#151614]'
                    : 'bg-[#262c28] text-[#e7ece8] hover:bg-[#313a34] hover:text-white'
                }`}
              >
                {moveMode ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Готово</span>
                  </>
                ) : (
                  <>
                    <Move className="h-3.5 w-3.5" />
                    <span>Переместить</span>
                  </>
                )}
              </button>

              {replacementOptions.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleReplace}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    replaceOpen
                      ? 'bg-[#7a9181] text-[#111412]'
                      : activeVariantId
                        ? 'border border-[#7a9181]/60 bg-[#222c25] text-[#dcebe0] hover:bg-[#2b3930] hover:text-white'
                        : 'bg-[#232826] text-[#e3e8e4] hover:bg-[#2f3733] hover:text-white'
                  }`}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Заменить</span>
                </button>
              )}

              {hasAnyObjectEdit && (
                <button
                  type="button"
                  onClick={handleResetSelected}
                  className="flex items-center gap-1 bg-[#222524] px-2 py-1.5 text-[11px] font-medium text-[#c8c6bf] transition-colors hover:bg-[#2d312f] hover:text-white"
                  title="Вернуть исходный вид и положение"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Сброс</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleDeleteSelected}
                className="flex items-center gap-1.5 bg-[#2a1d1d] px-2.5 py-1.5 text-[11px] font-medium text-[#f0b4b4] whitespace-nowrap transition-colors hover:bg-[#442525] hover:text-[#ffd9d9]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Удалить</span>
              </button>
            </div>

            {/* Compact GLB Model Info */}
            {!isSelectedScaleAvatar && activeVariantSpec?.modelId && (
              <div className="border-t border-white/10 bg-[#141715] px-2.5 py-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-[#9eb2a4]">
                  <span className="flex items-center gap-1 font-semibold tracking-wide text-[#b5d6be] uppercase">
                    <Box className="h-3 w-3" />
                    <span>GLB</span>
                  </span>
                  <span className="font-mono-nums text-[#8d9d92]">
                    {[
                      activeVariantSpec.dimensionsM
                        ? `${Math.round(activeVariantSpec.dimensionsM[0] * 100)}×${Math.round(activeVariantSpec.dimensionsM[2] * 100)}×${Math.round(activeVariantSpec.dimensionsM[1] * 100)} см`
                        : null,
                      activeVariantSpec.triangleCount !== undefined
                        ? `${activeVariantSpec.triangleCount.toLocaleString('ru-RU')} треуг.`
                        : null,
                      activeVariantSpec.fileSizeBytes !== undefined
                        ? activeVariantSpec.fileSizeBytes >= 1_048_576
                          ? `${(activeVariantSpec.fileSizeBytes / 1_048_576).toFixed(1)} МБ`
                          : `${Math.max(1, Math.round(activeVariantSpec.fileSizeBytes / 1024))} КБ`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              </div>
            )}

            {/* Same-Type Replacement Catalog with Mini Photos */}
            {replaceOpen && replacementOptions.length > 0 && (
              <div className="w-full min-w-[276px] border-t border-white/10 bg-[#141715] p-2 sm:min-w-[320px]">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="truncate text-[10px] font-semibold tracking-wide text-[#aebcb2] uppercase">
                    {selectedObj.typeLabel} · {replacementOptions.length} вар.
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCatalogModal(selectedObj.type, {
                          id: selectedObj.id,
                          label: selectedObj.label,
                          type: selectedObj.type,
                        })
                      }
                      className="flex items-center gap-0.5 text-[10px] font-medium text-[#b8d4bf] transition-colors hover:text-white"
                      title="Загрузить 1–4 фото и сгенерировать 3D-модель через GLB-сервер или Gemini"
                    >
                      <Plus className="h-3 w-3" />
                      <span>3D из фото</span>
                    </button>
                    {activeVariantId && !isPlacedObjectId(selectedObj.id) && (
                      <button
                        type="button"
                        onClick={() => handlePickReplacement(null)}
                        className="text-[10px] font-medium text-[#9cb8a4] transition-colors hover:text-white"
                      >
                        Оригинал
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid max-h-[246px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                  {replacementOptions.map((opt) => {
                    const isSelected = activeVariantId === opt.id;
                    const thumbSrc = getVariantThumbnail(opt, selectedObj.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handlePickReplacement(opt.id)}
                        className={`group flex flex-col overflow-hidden border text-left transition-colors ${
                          isSelected
                            ? 'border-[#7a9181] bg-[#222c25]'
                            : 'border-white/10 bg-[#1b1f1d] hover:border-white/25 hover:bg-[#232825]'
                        }`}
                      >
                        <div className="relative h-[62px] w-full overflow-hidden border-b border-white/8 bg-[#191c1b]">
                          {thumbSrc && (
                            <img
                              src={thumbSrc}
                              alt={opt.label}
                              className="h-full w-full object-cover"
                              draggable={false}
                            />
                          )}
                          {opt.modelId ? (
                            <span className="absolute top-1 left-1 bg-[#1b2c22]/92 px-1 py-0.5 text-[8.5px] font-semibold tracking-wide text-[#b9e0c5] uppercase">
                              GLB
                            </span>
                          ) : opt.isCustom ? (
                            <span className="absolute top-1 left-1 bg-[#19242d]/92 px-1 py-0.5 text-[8.5px] font-semibold tracking-wide text-[#b2d1e8] uppercase">
                              Gemini
                            </span>
                          ) : null}
                          {isSelected && (
                            <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center bg-[#7a9181] text-[#111412] shadow">
                              <Check className="h-2.5 w-2.5" />
                            </span>
                          )}
                        </div>
                        <div className="px-1.5 py-1">
                          <div
                            className={`truncate text-[10.5px] leading-tight font-semibold ${
                              isSelected ? 'text-white' : 'text-[#e6e4dd]'
                            }`}
                          >
                            {opt.label}
                          </div>
                          <div className="mt-0.5 truncate text-[9px] leading-tight text-[#96948d]">
                            {opt.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Move Mode Controls: Self-Axis Rotation (Scroll / Buttons) & Height Toggle */}
            {moveMode && (
              <div className="border-t border-white/10 bg-[#141615] px-2.5 py-1.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        setIsEditingRot(false);
                        rotateSelectedRef.current?.(e.shiftKey ? 5 : 15);
                      }}
                      className="flex h-5 w-6 items-center justify-center bg-[#222624] text-[#d4d2cb] transition-colors hover:bg-[#303532] hover:text-white"
                      title="Повернуть влево на 15° (или колёсико вверх)"
                      aria-label="Повернуть влево"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <label
                      className="flex h-5 items-center border border-white/12 bg-[#1c201e] px-1 transition-colors hover:border-white/25 focus-within:border-[#e4b468]"
                      title="Угол поворота в градусах — нажмите, чтобы ввести своё значение"
                    >
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Угол поворота в градусах"
                        value={isEditingRot ? rotInputValue : String(displayRotY)}
                        onFocus={(e) => {
                          skipRotBlurCommitRef.current = false;
                          setIsEditingRot(true);
                          setRotInputValue(String(displayRotY));
                          e.currentTarget.select();
                        }}
                        onChange={(e) => {
                          const cleaned = e.target.value.replace(/[^0-9.,-]/g, '');
                          setRotInputValue(cleaned);
                        }}
                        onBlur={() => {
                          setIsEditingRot(false);
                          if (skipRotBlurCommitRef.current) {
                            skipRotBlurCommitRef.current = false;
                            return;
                          }
                          commitRotInput(rotInputValue);
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            skipRotBlurCommitRef.current = true;
                            commitRotInput(rotInputValue);
                            setIsEditingRot(false);
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            skipRotBlurCommitRef.current = true;
                            setIsEditingRot(false);
                            setRotInputValue(String(displayRotY));
                            e.currentTarget.blur();
                          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                            e.preventDefault();
                            const step = e.shiftKey ? 5 : 1;
                            const delta = e.key === 'ArrowUp' ? step : -step;
                            const parsed = Number(rotInputValue.trim().replace(',', '.'));
                            const base = Number.isFinite(parsed) ? parsed : displayRotY;
                            const nextVal = normalizeRotationDeg(base + delta);
                            setSelectedRotationRef.current?.(nextVal);
                            setRotInputValue(String(Math.round(nextVal) || 0));
                          }
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="font-mono-nums w-[34px] select-text bg-transparent text-right text-[10px] font-semibold text-[#e4b468] outline-none"
                      />
                      <span className="font-mono-nums ml-0.5 text-[10px] font-semibold text-[#e4b468]/80">
                        °
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={(e) => {
                        setIsEditingRot(false);
                        rotateSelectedRef.current?.(e.shiftKey ? -5 : -15);
                      }}
                      className="flex h-5 w-6 items-center justify-center bg-[#222624] text-[#d4d2cb] transition-colors hover:bg-[#303532] hover:text-white"
                      title="Повернуть вправо на 15° (или колёсико вниз)"
                      aria-label="Повернуть вправо"
                    >
                      <RotateCw className="h-3 w-3" />
                    </button>
                  </div>

                  {selectedObj.axes === 'xyz' && (
                    <div className="flex items-center gap-1.5">
                      <div className="flex bg-[#202322] p-0.5">
                        <button
                          type="button"
                          onClick={() => setMoveAxis('xz')}
                          className={`px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                            moveAxis === 'xz'
                              ? 'bg-[#343b36] text-white'
                              : 'text-[#9c9a93] hover:text-[#e5e3dc]'
                          }`}
                        >
                          Пол
                        </button>
                        <button
                          type="button"
                          onClick={() => setMoveAxis('y')}
                          className={`px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                            moveAxis === 'y'
                              ? 'bg-[#343b36] text-white'
                              : 'text-[#9c9a93] hover:text-[#e5e3dc]'
                          }`}
                        >
                          Высота
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => nudgeSelectedRef.current?.(0, e.shiftKey ? -0.01 : -0.05, 0)}
                          className="flex h-5 w-5 items-center justify-center bg-[#222624] text-[#d4d2cb] hover:bg-[#303532] hover:text-white"
                          title="Опустить на 5 см (Shift — 1 см)"
                          aria-label="Опустить по высоте"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => nudgeSelectedRef.current?.(0, e.shiftKey ? 0.01 : 0.05, 0)}
                          className="flex h-5 w-5 items-center justify-center bg-[#222624] text-[#d4d2cb] hover:bg-[#303532] hover:text-white"
                          title="Поднять на 5 см (Shift — 1 см)"
                          aria-label="Поднять по высоте"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <p className="text-[10px] leading-tight text-[#a3a19a]">
                  Колесо — поворот на 15° (Shift — 5°) · Перетаскивание и стрелки — сдвиг
                  {selectedObj.axes === 'xyz' ? ' (Shift — высота)' : ''}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
