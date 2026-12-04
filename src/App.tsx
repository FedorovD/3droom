import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApartmentStudioModal } from './components/ApartmentStudioModal';
import {
  BathroomViewport,
  ElectricalDragSession,
  SpawnPose,
  VrViewportActions,
} from './components/BathroomViewport';
import { CatalogManagerModal } from './components/CatalogManagerModal';
import { ControlDock, SharedBannerState, SharePanelState } from './components/ControlDock';
import { PrintablePlanModal } from './components/PrintablePlanModal';
import {
  buildApartmentCameraPresets,
  buildApartmentVrViewpoints,
  CustomApartmentProject,
  DEFAULT_APARTMENT_DESIGN_STATE,
  DEMO_APARTMENT_ID,
  DEMO_NAVIGATION_ADAPTER,
} from './scene/apartmentPlan';
import {
  CuratedDesignPreset,
  DEFAULT_DESIGN_CONFIG,
  DesignConfig,
} from './scene/designCatalog';
import {
  APT,
  CameraPresetId,
  DimensionMode,
  FloorFinishId,
  LightingMode,
  ROOM,
  ViewMode,
} from './scene/dimensions';
import {
  applyDemoMeasurements,
  DEFAULT_DEMO_MEASUREMENTS,
  DemoMeasurementKey,
  DemoMeasurements,
  getDemoMeasurementsSignature,
} from './scene/demoMeasurements';
import {
  generatePlacedObjectId,
  isPlacedObjectId,
  ObjectEditsMap,
} from './scene/editableObjects';
import {
  EditableObjectType,
  getEditableDesignGroup,
  ObjectVariantSpec,
  registerCustomVariants,
  VariantShapeSpec,
} from './scene/objectCatalog';
import { GyroStatus } from './scene/vrPanorama';
import { AvatarHeightCm } from './scene/vrAvatar';
import {
  DEFAULT_ELECTRICAL_COLOR,
  ElectricalKind,
  ElectricalOrientation,
  normalizeElectricalColor,
  PlacedElectricalItem,
  resolveElectricalOrientation,
} from './scene/electricalSystem';
import {
  DEFAULT_WALL_PAINT_COLOR,
  DEFAULT_WALL_PAINT_TEXTURE,
  normalizeHexColor,
  WallPaintSpec,
  WallPaintTextureId,
} from './scene/wallPaintSystem';
import {
  deleteCustomApartment,
  listCustomApartments,
  loadActiveApartmentId,
  readLocalCustomApartments,
  saveActiveApartmentId,
  saveCustomApartment,
  stripLeakedDemoEdits,
} from './state/apartments';
import {
  backfillRelativeGlbUrls,
  checkFurniture3DHealth,
  CustomCatalogItem,
  customItemsToVariantSpecs,
  listCustomCatalogItems,
  updateCustomCatalogItem,
} from './state/customCatalog';
import { subscribeGlbCloudSynced } from './state/glbCloudStore';
import {
  detectAndSyncCatalogModelsInBackground,
  startGlbBackgroundSyncMonitor,
  subscribeCatalogItemCloudUpdated,
} from './state/glbBackgroundSync';
import {
  copyTextToClipboard,
  createSharedScene,
  getShareIdFromUrl,
  loadSharedScene,
} from './state/shareScene';
import {
  DesignTab,
  loadPersistedAppState,
  loadPersistedCameraState,
  PersistedCameraState,
  savePersistedAppState,
  savePersistedCameraState,
  WallZoneTab,
} from './state/storage';

export default function App() {
  const [bootData] = useState(() => {
    const demoState = loadPersistedAppState();
    const appliedDemoMeasurements = applyDemoMeasurements(demoState.demoMeasurements);
    const localRaw = readLocalCustomApartments();
    const localApts = localRaw.map((apt) => stripLeakedDemoEdits(apt, demoState.objectEdits).project);
    const savedId = getShareIdFromUrl() ? DEMO_APARTMENT_ID : loadActiveApartmentId();
    const activeApt =
      savedId === DEMO_APARTMENT_ID ? null : localApts.find((a) => a.id === savedId) ?? null;
    const activeId = activeApt ? activeApt.id : DEMO_APARTMENT_ID;
    return { demoState, appliedDemoMeasurements, localApts, activeApt, activeId };
  });

  const [demoMeasurements, setDemoMeasurements] = useState<DemoMeasurements>(
    bootData.appliedDemoMeasurements
  );

  // Multi-apartment project state: Demo ('demo') is always preserved intact and strictly isolated
  const [customApartments, setCustomApartments] = useState<CustomApartmentProject[]>(
    bootData.localApts
  );
  const [activeApartmentId, setActiveApartmentId] = useState<string>(bootData.activeId);
  const [stateOwnerId, setStateOwnerId] = useState<string>(bootData.activeId);
  const [studioModal, setStudioModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    project: CustomApartmentProject | null;
  }>({ open: false, mode: 'create', project: null });

  const activeApartment = useMemo(
    () =>
      activeApartmentId === DEMO_APARTMENT_ID
        ? null
        : customApartments.find((a) => a.id === activeApartmentId) ?? null,
    [activeApartmentId, customApartments]
  );

  const activeCameraPresets = useMemo(
    () =>
      activeApartment
        ? buildApartmentCameraPresets(activeApartment.rooms, activeApartment.ceilingHeightM)
        : DEMO_NAVIGATION_ADAPTER.cameraPresets,
    [activeApartment]
  );

  const activeVrViewpoints = useMemo(
    () =>
      activeApartment
        ? buildApartmentVrViewpoints(activeApartment.rooms)
        : DEMO_NAVIGATION_ADAPTER.vrViewpoints,
    [activeApartment]
  );

  // Geometry-only key so WebGL scene rebuilds on apartment switch or floorplan edits,
  // but NEVER tears down on finish/lighting/furniture changes.
  const viewportKey = useMemo(() => {
    if (!activeApartment) {
      return `${DEMO_APARTMENT_ID}_${getDemoMeasurementsSignature(demoMeasurements)}`;
    }
    const geomSig = `${activeApartment.ceilingHeightM}|${activeApartment.rooms
      .map((r) => `${r.id}:${r.name}:${r.kind}:${r.floorKind ?? ''}:${r.x},${r.z},${r.width},${r.depth}`)
      .join(';')}|${activeApartment.openings
      .map((o) => `${o.id}:${o.roomId}:${o.wall}:${o.kind}:${o.offsetM},${o.widthM},${o.heightM ?? ''},${o.sillM ?? ''}`)
      .join(';')}`;
    return `${activeApartment.id}_${geomSig}`;
  }, [activeApartment, demoMeasurements]);

  const bootDs = bootData.activeApt
    ? bootData.activeApt.designState ?? DEFAULT_APARTMENT_DESIGN_STATE
    : null;
  const bootVps = bootData.activeApt ? buildApartmentVrViewpoints(bootData.activeApt.rooms) : null;

  const [activePreset, setActivePreset] = useState<string>(
    bootData.activeApt ? 'apartment' : bootData.demoState.activePreset
  );
  const [presetTrigger, setPresetTrigger] = useState(0);
  const [walkMode, setWalkMode] = useState(
    bootData.activeApt ? false : bootData.demoState.walkMode
  );
  const [vrPanoMode, setVrPanoMode] = useState(false);
  const [vrViewpoint, setVrViewpoint] = useState<string>(
    bootVps ? bootVps[0]?.id ?? 'center' : 'living'
  );
  const [vrRecenterTrigger, setVrRecenterTrigger] = useState(0);
  const [vrGyroStatus, setVrGyroStatus] = useState<GyroStatus>('idle');
  const [xrSupported, setXrSupported] = useState(false);
  const [xrSessionActive, setXrSessionActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [currentRoom, setCurrentRoom] = useState(
    bootData.activeApt
      ? bootData.activeApt.rooms[0]?.name ?? bootData.activeApt.name
      : 'Прихожая'
  );
  const [viewMode, setViewMode] = useState<ViewMode>(
    bootData.activeApt ? 'cutaway' : bootData.demoState.viewMode
  );
  const [lightingMode, setLightingMode] = useState<LightingMode>(
    bootDs ? bootDs.lightingMode : bootData.demoState.lightingMode
  );
  const [floorFinish, setFloorFinish] = useState<FloorFinishId>(
    bootDs ? bootDs.floorFinish : bootData.demoState.floorFinish
  );
  const [designConfig, setDesignConfig] = useState<DesignConfig>(
    bootDs
      ? {
          ...DEFAULT_DESIGN_CONFIG,
          wallFinish: bootDs.wallFinish,
          bedroomWallFinish: bootDs.bedroomWallFinish,
          ceilingStyle: bootDs.ceilingStyle,
          ...(bootDs.wallPaints && Object.keys(bootDs.wallPaints).length > 0
            ? { wallPaints: { ...bootDs.wallPaints } }
            : {}),
          ...(bootDs.electricalItems && bootDs.electricalItems.length > 0
            ? { electricalItems: bootDs.electricalItems.map((it) => ({ ...it })) }
            : {}),
        }
      : bootData.demoState.designConfig
  );
  const [paintToolActive, setPaintToolActive] = useState(false);
  const [paintToolTexture, setPaintToolTexture] = useState<WallPaintTextureId>(
    DEFAULT_WALL_PAINT_TEXTURE
  );
  const [paintToolColor, setPaintToolColor] = useState<string>(DEFAULT_WALL_PAINT_COLOR);
  const [electricalDefaultColor, setElectricalDefaultColor] = useState<string>(
    DEFAULT_ELECTRICAL_COLOR
  );
  const [electricalOrientation, setElectricalOrientation] =
    useState<ElectricalOrientation>('horizontal');
  const [electricalDragSession, setElectricalDragSession] =
    useState<ElectricalDragSession | null>(null);
  const [electricalPlaceKind, setElectricalPlaceKind] = useState<ElectricalKind | null>(null);
  const [dimensionMode, setDimensionMode] = useState<DimensionMode>(
    bootData.demoState.dimensionMode
  );
  const [measureToolActive, setMeasureToolActive] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(bootData.demoState.dockCollapsed);
  const [finishMenuOpen, setFinishMenuOpen] = useState(bootData.demoState.finishMenuOpen);
  const [activeTab, setActiveTab] = useState<DesignTab>(bootData.demoState.activeTab);
  const [wallZoneTab, setWallZoneTab] = useState<WallZoneTab>(bootData.demoState.wallZoneTab);
  const [objectEdits, setObjectEdits] = useState<ObjectEditsMap>(
    bootDs ? { ...(bootDs.objectEdits ?? {}) } : bootData.demoState.objectEdits
  );
  const [avatarVisible, setAvatarVisible] = useState<boolean>(bootData.demoState.avatarVisible);
  const [avatarHeightCm, setAvatarHeightCm] = useState<AvatarHeightCm>(
    bootData.demoState.avatarHeightCm
  );
  const [placeAvatarTrigger, setPlaceAvatarTrigger] = useState(0);

  const captureCameraRef = useRef<(() => PersistedCameraState) | null>(null);
  const applyCameraRef = useRef<
    ((cam: PersistedCameraState, targetWalkMode: boolean) => void) | null
  >(null);
  const restoreCameraOnceRef = useRef<PersistedCameraState | null>(null);
  const vrActionsRef = useRef<VrViewportActions | null>(null);

  const [shareState, setShareState] = useState<SharePanelState>({
    status: 'idle',
    url: '',
    copied: false,
    error: '',
  });
  const [sharedBanner, setSharedBanner] = useState<SharedBannerState | null>(null);

  const [customItems, setCustomItems] = useState<CustomCatalogItem[]>([]);
  const [customItemsLoading, setCustomItemsLoading] = useState(true);
  const [customItemsError, setCustomItemsError] = useState('');
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [printPlanOpen, setPrintPlanOpen] = useState(false);
  const [catalogInitialType, setCatalogInitialType] = useState<EditableObjectType | null>(null);
  const [catalogTargetObj, setCatalogTargetObj] = useState<{
    id: string;
    label: string;
    type: EditableObjectType;
  } | null>(null);

  const customItemsRef = useRef<CustomCatalogItem[]>(customItems);
  customItemsRef.current = customItems;

  const applyCustomCatalogItems = useCallback((nextItems: CustomCatalogItem[]) => {
    registerCustomVariants(customItemsToVariantSpecs(nextItems));
    customItemsRef.current = nextItems;
    setCustomItems(nextItems);
    setCatalogVersion((v) => v + 1);
    detectAndSyncCatalogModelsInBackground(nextItems);
  }, []);

  // Automatically reflect stable Firebase Storage URLs & cloud status when the background
  // Cloud Function / Storage sync process finishes updating a catalog item
  useEffect(() => {
    const unsubItemUpdated = subscribeCatalogItemCloudUpdated((updatedItem) => {
      const current = customItemsRef.current;
      let changed = false;
      const nextItems = current.map((item) => {
        if (item.id !== updatedItem.id) return item;
        if (
          item.spec?.modelUrl === updatedItem.spec?.modelUrl &&
          item.spec?.glbStoredInCloud === updatedItem.spec?.glbStoredInCloud
        ) {
          return item;
        }
        changed = true;
        return updatedItem;
      });
      if (changed) {
        applyCustomCatalogItems(nextItems);
      }
    });

    const unsubCloudSynced = subscribeGlbCloudSynced((modelId) => {
      const current = customItemsRef.current;
      let changed = false;
      const toPersist: CustomCatalogItem[] = [];
      const nextItems = current.map((item) => {
        if (item.spec?.modelId === modelId && !item.spec.glbStoredInCloud) {
          changed = true;
          const updated: CustomCatalogItem = {
            ...item,
            spec: { ...item.spec, glbStoredInCloud: true },
            updatedAt: Date.now(),
          };
          toPersist.push(updated);
          return updated;
        }
        return item;
      });
      if (changed) {
        applyCustomCatalogItems(nextItems);
        for (const updated of toPersist) {
          void updateCustomCatalogItem(updated).catch(() => {});
        }
      }
    });

    const stopMonitor = startGlbBackgroundSyncMonitor(() => customItemsRef.current);

    return () => {
      unsubItemUpdated();
      unsubCloudSynced();
      stopMonitor();
    };
  }, [applyCustomCatalogItems]);

  /**
   * Atomically switches active project and hydrates all scene state in a single React batch
   * so Demo and custom plan objectEdits / finishes can NEVER mix for even a single render frame.
   */
  const applyProjectState = useCallback((targetProject: CustomApartmentProject | null) => {
    setWalkMode(false);
    setVrPanoMode(false);
    setPaintToolActive(false);
    setMeasureToolActive(false);

    if (!targetProject) {
      const demo = loadPersistedAppState();
      saveActiveApartmentId(DEMO_APARTMENT_ID);
      setActiveApartmentId(DEMO_APARTMENT_ID);
      setStateOwnerId(DEMO_APARTMENT_ID);
      setActivePreset(demo.activePreset);
      setViewMode(demo.viewMode);
      setLightingMode(demo.lightingMode);
      setFloorFinish(demo.floorFinish);
      setDesignConfig(demo.designConfig);
      setObjectEdits(demo.objectEdits);
      setVrViewpoint('living');
      setCurrentRoom('Прихожая');
      return;
    }

    const ds = targetProject.designState ?? DEFAULT_APARTMENT_DESIGN_STATE;
    const vps = buildApartmentVrViewpoints(targetProject.rooms);
    const onlyPlacedEdits: ObjectEditsMap = {};
    for (const [id, edit] of Object.entries(ds.objectEdits ?? {})) {
      if (isPlacedObjectId(id)) {
        onlyPlacedEdits[id] = edit;
      }
    }

    saveActiveApartmentId(targetProject.id);
    setActiveApartmentId(targetProject.id);
    setStateOwnerId(targetProject.id);
    setActivePreset('apartment');
    setViewMode('cutaway');
    setLightingMode(ds.lightingMode);
    setFloorFinish(ds.floorFinish);
    setDesignConfig({
      ...DEFAULT_DESIGN_CONFIG,
      wallFinish: ds.wallFinish,
      bedroomWallFinish: ds.bedroomWallFinish,
      ceilingStyle: ds.ceilingStyle,
      ...(ds.wallPaints && Object.keys(ds.wallPaints).length > 0
        ? { wallPaints: { ...ds.wallPaints } }
        : {}),
      ...(ds.electricalItems && ds.electricalItems.length > 0
        ? { electricalItems: ds.electricalItems.map((it) => ({ ...it })) }
        : {}),
    });
    setObjectEdits(onlyPlacedEdits);
    setVrViewpoint(vps[0]?.id ?? 'center');
    setCurrentRoom(targetProject.rooms[0]?.name ?? targetProject.name);
  }, []);

  // Load user's custom catalog items & custom apartments from Firestore + local cache on startup
  useEffect(() => {
    let cancelled = false;
    setCustomItemsLoading(true);
    listCustomCatalogItems()
      .then((items) => {
        if (cancelled) return;
        applyCustomCatalogItems(items);
        setCustomItemsError('');

        // Silently upgrade legacy relative `/models/...glb` URLs to direct public HTTPS URLs
        // when running with the Express backend so static hosts (GitHub Pages / Oculus) can load them directly.
        const needsGlbBackfill = items.some(
          (it) => it.spec?.modelId && (!it.spec.modelUrl || !/^https?:\/\//i.test(it.spec.modelUrl))
        );
        if (needsGlbBackfill) {
          void checkFurniture3DHealth().then((health) => {
            if (cancelled || !health.publicBaseUrl) return;
            return backfillRelativeGlbUrls(items, health.publicBaseUrl).then((upgraded) => {
              if (!cancelled && upgraded) {
                applyCustomCatalogItems(upgraded);
              }
            });
          });
        }
      })
      .catch(() => {
        if (cancelled) return;
        setCustomItemsError('Не удалось загрузить свой каталог из Firebase.');
      })
      .finally(() => {
        if (!cancelled) setCustomItemsLoading(false);
      });

    void listCustomApartments().then((apts) => {
      if (cancelled) return;
      const demoEdits = loadPersistedAppState().objectEdits;
      const cleanedApts: CustomApartmentProject[] = [];
      for (const apt of apts) {
        const res = stripLeakedDemoEdits(apt, demoEdits);
        cleanedApts.push(res.project);
        if (res.cleaned) {
          void saveCustomApartment(res.project).catch(() => {});
        }
      }
      setCustomApartments(cleanedApts);
      const savedId = getShareIdFromUrl() ? DEMO_APARTMENT_ID : loadActiveApartmentId();
      if (savedId !== DEMO_APARTMENT_ID) {
        const found = cleanedApts.find((a) => a.id === savedId) ?? null;
        if (found) {
          applyProjectState(found);
        } else {
          saveActiveApartmentId(DEMO_APARTMENT_ID);
          applyProjectState(null);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [applyCustomCatalogItems, applyProjectState]);

  const handleSelectApartment = useCallback(
    (id: string) => {
      if (id === DEMO_APARTMENT_ID) {
        applyProjectState(null);
        return;
      }
      const found = customApartments.find((a) => a.id === id) ?? null;
      applyProjectState(found);
    },
    [applyProjectState, customApartments]
  );

  const handleOpenCreateApartment = useCallback(() => {
    setStudioModal({ open: true, mode: 'create', project: null });
  }, []);

  const handleOpenEditApartment = useCallback(
    (project?: CustomApartmentProject) => {
      const target = project ?? activeApartment;
      if (!target) return;
      setStudioModal({ open: true, mode: 'edit', project: target });
    },
    [activeApartment]
  );

  const handleSaveApartment = useCallback(
    async (project: CustomApartmentProject) => {
      const saved = await saveCustomApartment(project);
      setCustomApartments((prev) => {
        const exists = prev.some((a) => a.id === saved.id);
        return exists ? prev.map((a) => (a.id === saved.id ? saved : a)) : [saved, ...prev];
      });
      applyProjectState(saved);
      setStudioModal({ open: false, mode: 'create', project: null });
    },
    [applyProjectState]
  );

  const handleUpdateDemoMeasurement = useCallback(
    (key: DemoMeasurementKey, valueM: number) => {
      const liveCam = captureCameraRef.current?.();
      if (liveCam) {
        restoreCameraOnceRef.current = liveCam;
        savePersistedCameraState(liveCam);
      }
      setDemoMeasurements((prev) => {
        const applied = applyDemoMeasurements({ ...prev, [key]: valueM });
        return applied;
      });
    },
    []
  );

  const handleResetDemoMeasurements = useCallback(() => {
    const liveCam = captureCameraRef.current?.();
    if (liveCam) {
      restoreCameraOnceRef.current = liveCam;
      savePersistedCameraState(liveCam);
    }
    const applied = applyDemoMeasurements(DEFAULT_DEMO_MEASUREMENTS);
    setDemoMeasurements(applied);
  }, []);

  const handleQuickUpdateCustomApartment = useCallback(
    (nextProject: CustomApartmentProject) => {
      const liveCam = captureCameraRef.current?.();
      if (liveCam) {
        restoreCameraOnceRef.current = liveCam;
      }
      setCustomApartments((prev) =>
        prev.map((a) => (a.id === nextProject.id ? nextProject : a))
      );
      void saveCustomApartment(nextProject);
    },
    []
  );

  const handleDeleteApartment = useCallback(
    async (apartmentId: string) => {
      await deleteCustomApartment(apartmentId);
      setCustomApartments((prev) => prev.filter((a) => a.id !== apartmentId));
      applyProjectState(null);
      setStudioModal({ open: false, mode: 'create', project: null });
    },
    [applyProjectState]
  );

  const customPendingCount = useMemo(
    () => customItems.filter((i) => i.status !== 'synced').length,
    [customItems]
  );
  const customSyncedCount = customItems.length - customPendingCount;

  const handleOpenCatalogModal = useCallback(
    (
      initialType?: EditableObjectType,
      targetObj?: { id: string; label: string; type: EditableObjectType } | null
    ) => {
      setCatalogInitialType(targetObj?.type ?? initialType ?? null);
      setCatalogTargetObj(targetObj ?? null);
      setCatalogModalOpen(true);
    },
    []
  );

  const getSpawnPoseRef = useRef<
    ((type: EditableObjectType, shape?: VariantShapeSpec) => SpawnPose) | null
  >(null);
  const focusPlacedObjectRef = useRef<((objectId: string) => void) | null>(null);

  const handleCloseCatalogModal = useCallback(() => {
    setCatalogModalOpen(false);
    setCatalogTargetObj(null);
  }, []);

  const handlePlaceVariantInScene = useCallback(
    (variant: ObjectVariantSpec) => {
      const basePose = getSpawnPoseRef.current?.(variant.type, variant.shape) ?? {
        position: [2.2, 0, 2.2] as [number, number, number],
        rotY: 0,
      };
      const pose: SpawnPose =
        variant.id === 'bath_lauter_velvet_21ck6696c'
          ? {
              position: [
                basePose.position[0],
                Number((ROOM.BATH_WATER_Y - 0.055).toFixed(3)),
                basePose.position[2],
              ],
              rotY: basePose.rotY,
            }
          : basePose;
      const placedId = generatePlacedObjectId();
      setObjectEdits((prev) => ({
        ...prev,
        [placedId]: {
          variant: variant.id,
          offset: pose.position,
          ...(Math.abs(pose.rotY) >= 0.05 ? { rotY: pose.rotY } : {}),
        },
      }));
      focusPlacedObjectRef.current?.(placedId);
    },
    []
  );

  const handlePlaceCatalogItemInScene = useCallback((item: CustomCatalogItem) => {
    if (item.status !== 'synced' || !item.spec) return;
    const pose = getSpawnPoseRef.current?.(item.type, item.spec.shape) ?? {
      position: [2.2, 0, 2.2] as [number, number, number],
      rotY: 0,
    };
    const placedId = generatePlacedObjectId();
    setObjectEdits((prev) => ({
      ...prev,
      [placedId]: {
        variant: item.id,
        offset: pose.position,
        ...(Math.abs(pose.rotY) >= 0.05 ? { rotY: pose.rotY } : {}),
      },
    }));
    setCatalogModalOpen(false);
    focusPlacedObjectRef.current?.(placedId);
  }, []);

  // Track browser fullscreen state cleanly
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Hydrate full environment + camera pose when opened via a shared link (?s=<shareId>)
  useEffect(() => {
    const shareId = getShareIdFromUrl();
    if (!shareId) return;

    let cancelled = false;
    let dismissTimer: number | undefined;
    setSharedBanner({ kind: 'loading', text: 'Загрузка сохранённой сцены…' });

    loadSharedScene(shareId)
      .then((result) => {
        if (cancelled) return;
        if (!result) {
          setSharedBanner({
            kind: 'not_found',
            text: 'Ссылка не найдена — открыта локальная сцена',
          });
          dismissTimer = window.setTimeout(() => setSharedBanner(null), 4200);
          return;
        }

        const { state: s, camera: cam } = result;
        setVrPanoMode(false);
        setActivePreset(s.activePreset);
        setViewMode(s.viewMode);
        setLightingMode(s.lightingMode);
        setFloorFinish(s.floorFinish);
        setDesignConfig(s.designConfig);
        setDimensionMode(s.dimensionMode);
        setObjectEdits(s.objectEdits);
        setDockCollapsed(false);
        setFinishMenuOpen(false);
        setWalkMode(s.walkMode);

        savePersistedCameraState(cam);
        applyCameraRef.current?.(cam, s.walkMode);

        setSharedBanner({ kind: 'loaded', text: 'Сцена загружена по ссылке' });
        dismissTimer = window.setTimeout(() => setSharedBanner(null), 3500);
      })
      .catch(() => {
        if (cancelled) return;
        setSharedBanner({
          kind: 'error',
          text: 'Не удалось загрузить сцену по ссылке',
        });
        dismissTimer = window.setTimeout(() => setSharedBanner(null), 4500);
      });

    return () => {
      cancelled = true;
      if (dismissTimer) window.clearTimeout(dismissTimer);
    };
  }, []);

  // Persist Demo state to localStorage ONLY when viewing Demo AND stateOwnerId matches Demo
  useEffect(() => {
    if (
      activeApartment ||
      activeApartmentId !== DEMO_APARTMENT_ID ||
      stateOwnerId !== DEMO_APARTMENT_ID
    ) {
      return;
    }
    savePersistedAppState({
      activePreset: activePreset as CameraPresetId,
      walkMode,
      viewMode,
      lightingMode,
      floorFinish,
      designConfig,
      dimensionMode,
      dockCollapsed,
      finishMenuOpen,
      activeTab,
      wallZoneTab,
      objectEdits,
      avatarVisible,
      avatarHeightCm,
      demoMeasurements,
    });
  }, [
    activeApartment,
    activeApartmentId,
    stateOwnerId,
    activePreset,
    walkMode,
    viewMode,
    lightingMode,
    floorFinish,
    designConfig,
    dimensionMode,
    dockCollapsed,
    finishMenuOpen,
    activeTab,
    wallZoneTab,
    objectEdits,
    avatarVisible,
    avatarHeightCm,
    demoMeasurements,
  ]);

  // Auto-save custom plan finishes, lighting & placed furniture ONLY when stateOwnerId matches activeApartment
  const activeApartmentRef = useRef<CustomApartmentProject | null>(activeApartment);
  useEffect(() => {
    activeApartmentRef.current = activeApartment;
  }, [activeApartment]);

  useEffect(() => {
    if (!activeApartment || stateOwnerId !== activeApartment.id) return;

    const placedOnlyEdits: ObjectEditsMap = {};
    for (const [id, edit] of Object.entries(objectEdits)) {
      if (isPlacedObjectId(id)) {
        placedOnlyEdits[id] = edit;
      }
    }

    const nextDesignState = {
      floorFinish,
      wallFinish: designConfig.wallFinish,
      bedroomWallFinish: designConfig.bedroomWallFinish,
      ceilingStyle: designConfig.ceilingStyle,
      lightingMode,
      objectEdits: placedOnlyEdits,
      ...(designConfig.wallPaints && Object.keys(designConfig.wallPaints).length > 0
        ? { wallPaints: designConfig.wallPaints }
        : {}),
      ...(designConfig.electricalItems && designConfig.electricalItems.length > 0
        ? { electricalItems: designConfig.electricalItems }
        : {}),
    };

    const prevSig = JSON.stringify(activeApartment.designState ?? DEFAULT_APARTMENT_DESIGN_STATE);
    const nextSig = JSON.stringify(nextDesignState);
    if (prevSig === nextSig) return;

    const targetAptId = activeApartment.id;
    const timer = window.setTimeout(() => {
      const latest = activeApartmentRef.current;
      if (!latest || latest.id !== targetAptId) return;
      const updated: CustomApartmentProject = {
        ...latest,
        designState: nextDesignState,
        updatedAt: Date.now(),
      };
      setCustomApartments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      void saveCustomApartment(updated).catch((err) => {
        console.warn('Auto-save custom apartment designState failed:', err);
      });
    }, 850);

    return () => window.clearTimeout(timer);
  }, [
    activeApartment,
    stateOwnerId,
    floorFinish,
    designConfig.wallFinish,
    designConfig.bedroomWallFinish,
    designConfig.ceilingStyle,
    designConfig.wallPaints,
    designConfig.electricalItems,
    lightingMode,
    objectEdits,
  ]);

  const handleToggleAvatar = useCallback(() => {
    setAvatarVisible((v) => !v);
  }, []);

  const handleHideAvatar = useCallback(() => {
    setAvatarVisible(false);
  }, []);

  const handlePlaceAvatarBeforeView = useCallback(() => {
    setAvatarVisible(true);
    setPlaceAvatarTrigger((n) => n + 1);
  }, []);

  const handleShareScene = useCallback(async () => {
    setShareState({ status: 'saving', url: '', copied: false, error: '' });
    try {
      const liveCamera = captureCameraRef.current?.() ?? loadPersistedCameraState();
      const { url } = await createSharedScene(
        {
          activePreset: activePreset as CameraPresetId,
          walkMode,
          viewMode,
          lightingMode,
          floorFinish,
          designConfig,
          dimensionMode,
          dockCollapsed,
          finishMenuOpen,
          activeTab,
          wallZoneTab,
          objectEdits,
          avatarVisible,
          avatarHeightCm,
        },
        liveCamera
      );
      const copied = await copyTextToClipboard(url);
      setShareState({ status: 'ready', url, copied, error: '' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isQuota = /quota exceeded/i.test(msg);
      setShareState({
        status: 'error',
        url: '',
        copied: false,
        error: isQuota
          ? 'Превышен дневной лимит базы Firebase. Попробуйте завтра.'
          : 'Не удалось сохранить ссылку. Проверьте соединение с интернетом.',
      });
    }
  }, [
    activePreset,
    walkMode,
    viewMode,
    lightingMode,
    floorFinish,
    designConfig,
    dimensionMode,
    dockCollapsed,
    finishMenuOpen,
    activeTab,
    wallZoneTab,
    objectEdits,
    avatarVisible,
    avatarHeightCm,
  ]);

  const handleCopyShareUrl = useCallback(async () => {
    if (!shareState.url) return;
    const copied = await copyTextToClipboard(shareState.url);
    if (copied) {
      setShareState((prev) => ({ ...prev, copied: true }));
    }
  }, [shareState.url]);

  const handleCloseSharePanel = useCallback(() => {
    setShareState({ status: 'idle', url: '', copied: false, error: '' });
  }, []);

  const handleUpdateDesign = useCallback((patch: Partial<DesignConfig>) => {
    setDesignConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSetWallPaint = useCallback((wallId: string, spec: WallPaintSpec | null) => {
    setDesignConfig((prev) => {
      const nextMap = { ...(prev.wallPaints ?? {}) };
      if (!spec) {
        delete nextMap[wallId];
      } else {
        nextMap[wallId] = {
          texture: spec.texture,
          color: normalizeHexColor(spec.color),
        };
      }
      const nextConfig: DesignConfig = { ...prev };
      if (Object.keys(nextMap).length > 0) {
        nextConfig.wallPaints = nextMap;
      } else {
        delete nextConfig.wallPaints;
      }
      return nextConfig;
    });
  }, []);

  const handleClearAllWallPaints = useCallback(() => {
    setDesignConfig((prev) => {
      if (!prev.wallPaints || Object.keys(prev.wallPaints).length === 0) return prev;
      const next = { ...prev };
      delete next.wallPaints;
      return next;
    });
  }, []);

  const handleTogglePaintTool = useCallback(() => {
    setPaintToolActive((prev) => {
      const next = !prev;
      if (next) {
        setVrPanoMode(false);
        setMeasureToolActive(false);
        setElectricalPlaceKind(null);
        setElectricalDragSession(null);
      }
      return next;
    });
  }, []);

  const handleToggleMeasureTool = useCallback(() => {
    setMeasureToolActive((prev) => {
      const next = !prev;
      if (next) {
        setVrPanoMode(false);
        setPaintToolActive(false);
        setElectricalPlaceKind(null);
        setElectricalDragSession(null);
      }
      return next;
    });
  }, []);

  const handleAddElectricalItem = useCallback((item: PlacedElectricalItem) => {
    setDesignConfig((prev) => ({
      ...prev,
      electricalItems: [
        ...(prev.electricalItems ?? []),
        { ...item, color: normalizeElectricalColor(item.color) },
      ],
    }));
  }, []);

  const handleUpdateElectricalItem = useCallback(
    (id: string, patch: Partial<Omit<PlacedElectricalItem, 'id'>>) => {
      setDesignConfig((prev) => {
        const list = prev.electricalItems ?? [];
        if (!list.some((it) => it.id === id)) return prev;
        return {
          ...prev,
          electricalItems: list.map((it) =>
            it.id === id
              ? {
                  ...it,
                  ...patch,
                  ...(patch.color ? { color: normalizeElectricalColor(patch.color) } : {}),
                }
              : it
          ),
        };
      });
    },
    []
  );

  const handleDeleteElectricalItem = useCallback((id: string) => {
    setDesignConfig((prev) => {
      const list = prev.electricalItems ?? [];
      const nextList = list.filter((it) => it.id !== id);
      const nextConfig: DesignConfig = { ...prev };
      if (nextList.length > 0) {
        nextConfig.electricalItems = nextList;
      } else {
        delete nextConfig.electricalItems;
      }
      return nextConfig;
    });
  }, []);

  const handleClearAllElectricalItems = useCallback(() => {
    setDesignConfig((prev) => {
      if (!prev.electricalItems || prev.electricalItems.length === 0) return prev;
      const next = { ...prev };
      delete next.electricalItems;
      return next;
    });
  }, []);

  const handleStartElectricalDrag = useCallback(
    (kind: ElectricalKind, startX: number, startY: number) => {
      setPaintToolActive(false);
      setMeasureToolActive(false);
      setVrPanoMode(false);
      setElectricalPlaceKind(null);
      setElectricalDragSession({
        kind,
        color: electricalDefaultColor,
        orientation: resolveElectricalOrientation(kind, electricalOrientation),
        startX,
        startY,
      });
    },
    [electricalDefaultColor, electricalOrientation]
  );

  const handleEndElectricalDrag = useCallback((fallbackClickKind: ElectricalKind | null) => {
    setElectricalDragSession(null);
    if (fallbackClickKind) {
      setElectricalPlaceKind((prev) => (prev === fallbackClickKind ? null : fallbackClickKind));
    }
  }, []);

  const handleApplyConcept = useCallback((preset: CuratedDesignPreset) => {
    setFloorFinish(preset.floorFinish);
    setDesignConfig(preset.design);
  }, []);

  const handleResetDesign = useCallback(() => {
    setFloorFinish('screed');
    setDesignConfig(DEFAULT_DESIGN_CONFIG);
    setObjectEdits({});
    setPaintToolActive(false);
  }, []);

  const handleMoveObject = useCallback(
    (id: string, offset: [number, number, number]) => {
      setObjectEdits((prev) => {
        const rounded: [number, number, number] = [
          Number(offset[0].toFixed(3)),
          Number(offset[1].toFixed(3)),
          Number(offset[2].toFixed(3)),
        ];
        const isZero =
          Math.abs(rounded[0]) < 0.001 &&
          Math.abs(rounded[1]) < 0.001 &&
          Math.abs(rounded[2]) < 0.001;
        const existing = prev[id];
        if (
          isZero &&
          !existing?.deleted &&
          !existing?.variant &&
          existing?.rotY === undefined
        ) {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        }
        return {
          ...prev,
          [id]: {
            ...existing,
            offset: isZero ? undefined : rounded,
          },
        };
      });
    },
    []
  );

  const handleRotateObject = useCallback((id: string, rotYDeg: number) => {
    setObjectEdits((prev) => {
      let norm = ((rotYDeg + 180) % 360 + 360) % 360 - 180;
      if (norm <= -180) norm += 360;
      const isZero = Math.abs(norm) < 0.05;
      const nextRotY = isZero ? undefined : Number(norm.toFixed(1));
      const existing = prev[id];
      if (isZero && !existing?.deleted && !existing?.variant && !existing?.offset) {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return {
        ...prev,
        [id]: {
          ...existing,
          rotY: nextRotY,
        },
      };
    });
  }, []);

  const handleReplaceObject = useCallback((id: string, variantId: string | null) => {
    // Enable hidden furniture groups automatically and switch to matching 3D geometry
    // when replacing main sofa/bed/TV/kitchen objects with a corresponding built-in style.
    if (variantId) {
      const grp = getEditableDesignGroup(id);
      if (grp !== 'always') {
        setDesignConfig((prev) => {
          if (grp === 'sofa') {
            const matchedSofaStyle =
              variantId === 'sofa_boucle_cream'
                ? ('boucle_l' as const)
                : variantId === 'sofa_velvet_olive'
                  ? ('velvet_olive' as const)
                  : variantId === 'sofa_graphite_mod'
                    ? ('graphite_mod' as const)
                    : null;
            if (id === 'sofa_main' && matchedSofaStyle && prev.sofa !== matchedSofaStyle) {
              return { ...prev, sofa: matchedSofaStyle };
            }
            if (prev.sofa === 'none') {
              return { ...prev, sofa: matchedSofaStyle ?? 'boucle_l' };
            }
            return prev;
          }
          if (grp === 'tvZone') {
            const matchedTvStyle =
              variantId === 'media_walnut_copper'
                ? ('minimal_wood' as const)
                : variantId === 'media_dark_slate'
                  ? ('stone_slate' as const)
                  : variantId === 'media_light_travertine'
                    ? ('clean_floating' as const)
                    : null;
            if (
              (id === 'tv_console' || id === 'tv_backdrop') &&
              matchedTvStyle &&
              prev.tvZone !== matchedTvStyle
            ) {
              return { ...prev, tvZone: matchedTvStyle };
            }
            if (prev.tvZone === 'none') {
              return { ...prev, tvZone: matchedTvStyle ?? 'minimal_wood' };
            }
            return prev;
          }
          if (grp === 'livingAny' && prev.tvZone === 'none' && prev.sofa === 'none') {
            return { ...prev, sofa: 'boucle_l' };
          }
          if (grp === 'kitchen') {
            const matchedKitchenStyle =
              variantId === 'kitchen_cashmere_oak'
                ? ('warm_cashmere' as const)
                : variantId === 'kitchen_sage_walnut'
                  ? ('sage_walnut' as const)
                  : variantId === 'kitchen_graphite_stone'
                    ? ('graphite_stone' as const)
                    : null;
            if (
              (id === 'kitchen_lower' || id === 'kitchen_upper' || id === 'kitchen_fridge') &&
              matchedKitchenStyle &&
              prev.kitchen !== matchedKitchenStyle
            ) {
              return { ...prev, kitchen: matchedKitchenStyle };
            }
            if (prev.kitchen === 'none') {
              return { ...prev, kitchen: matchedKitchenStyle ?? 'warm_cashmere' };
            }
            return prev;
          }
          if (grp === 'bedroom') {
            const matchedBedroomStyle =
              variantId === 'bed_linen_oak'
                ? ('soft_linen' as const)
                : variantId === 'bed_walnut_burgundy'
                  ? ('walnut_burgundy' as const)
                  : variantId === 'bed_graphite_cream'
                    ? ('modern_boucle' as const)
                    : null;
            if (id === 'bed_main' && matchedBedroomStyle && prev.bedroom !== matchedBedroomStyle) {
              return { ...prev, bedroom: matchedBedroomStyle };
            }
            if (prev.bedroom === 'none') {
              return { ...prev, bedroom: matchedBedroomStyle ?? 'soft_linen' };
            }
            return prev;
          }
          if (grp === 'entryFurniture' && !prev.entryFurniture) {
            return { ...prev, entryFurniture: true };
          }
          if (grp === 'curtains' && !prev.curtains) {
            return { ...prev, curtains: true };
          }
          return prev;
        });
      }
    }

    setObjectEdits((prev) => {
      const existing = prev[id];
      const nextVariant = variantId || (isPlacedObjectId(id) ? existing?.variant : undefined);
      if (
        !nextVariant &&
        !existing?.deleted &&
        !existing?.offset &&
        existing?.rotY === undefined
      ) {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return {
        ...prev,
        [id]: {
          ...existing,
          deleted: undefined,
          variant: nextVariant,
        },
      };
    });
  }, []);

  const handleDeleteObject = useCallback((id: string) => {
    setObjectEdits((prev) => {
      if (isPlacedObjectId(id)) {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return {
        ...prev,
        [id]: {
          ...prev[id],
          deleted: true,
        },
      };
    });
  }, []);

  const handleResetObject = useCallback((id: string) => {
    setObjectEdits((prev) => {
      if (!(id in prev)) return prev;
      if (isPlacedObjectId(id)) {
        return {
          ...prev,
          [id]: {
            ...prev[id],
            rotY: undefined,
          },
        };
      }
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const handleResetObjects = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setObjectEdits((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of ids) {
        if (id in next) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const handleCycleDimensions = useCallback(() => {
    setDimensionMode((prev) => (prev === 'off' ? 'basic' : 'off'));
  }, []);

  const handleSelectPreset = useCallback(
    (id: string) => {
      const preset = activeCameraPresets.find((p) => p.id === id);
      setVrPanoMode(false);
      setWalkMode(false);
      setActivePreset(id);
      setPresetTrigger((n) => n + 1);
      if (preset) {
        setViewMode(preset.preferredViewMode);
      }
    },
    [activeCameraPresets]
  );

  const handleToggleWalkMode = useCallback(() => {
    setVrPanoMode(false);
    setWalkMode((prev) => {
      const next = !prev;
      if (next) {
        setViewMode('interior');
      }
      return next;
    });
  }, []);

  const handleToggleVrPanoMode = useCallback(() => {
    if (vrPanoMode) {
      vrActionsRef.current?.stopGyro();
      void vrActionsRef.current?.exitWebXR();
      setVrPanoMode(false);
      return;
    }
    // Start gyroscope sensor directly inside click gesture (required on iOS & Quest browsers)
    setWalkMode(false);
    setViewMode('interior');
    setFinishMenuOpen(false);
    setMeasureToolActive(false);
    setVrPanoMode(true);
    void vrActionsRef.current?.startGyroFromGesture();
  }, [vrPanoMode]);

  const handleSelectVrViewpoint = useCallback((id: string) => {
    setVrViewpoint(id);
  }, []);

  const handleRecenterVr = useCallback(() => {
    setVrRecenterTrigger((n) => n + 1);
  }, []);

  const handleEnterWebXR = useCallback(() => {
    if (!vrPanoMode) {
      setWalkMode(false);
      setViewMode('interior');
      setFinishMenuOpen(false);
      setVrPanoMode(true);
    }
    void vrActionsRef.current?.enterWebXR();
  }, [vrPanoMode]);

  const handleToggleFullscreen = useCallback(() => {
    void vrActionsRef.current?.toggleFullscreen();
  }, []);

  const handleChangeViewMode = useCallback((mode: ViewMode) => {
    if (mode === 'cutaway') {
      setWalkMode(false);
      setVrPanoMode(false);
    }
    setViewMode(mode);
  }, []);

  // Keyboard shortcuts: 1-9 for camera views, F for Walk Mode, V for VR 360°, Esc to exit, H to toggle HUD
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (catalogModalOpen || studioModal.open || printPlanOpen) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (shareState.status !== 'idle') {
          handleCloseSharePanel();
          return;
        }
        if (electricalDragSession || electricalPlaceKind) {
          setElectricalDragSession(null);
          setElectricalPlaceKind(null);
          return;
        }
        if (paintToolActive) {
          setPaintToolActive(false);
          return;
        }
        if (measureToolActive) {
          setMeasureToolActive(false);
          return;
        }
        if (vrPanoMode) {
          handleToggleVrPanoMode();
          return;
        }
        setWalkMode(false);
      } else if (e.code === 'KeyF') {
        handleToggleWalkMode();
      } else if (e.code === 'KeyV') {
        handleToggleVrPanoMode();
      } else if (e.code === 'KeyM') {
        handleToggleMeasureTool();
      } else if (e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
      } else {
        const match = activeCameraPresets.find((p) => p.shortKey === e.key);
        if (match) {
          handleSelectPreset(match.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeCameraPresets,
    catalogModalOpen,
    studioModal.open,
    printPlanOpen,
    paintToolActive,
    measureToolActive,
    electricalDragSession,
    electricalPlaceKind,
    handleCloseSharePanel,
    handleSelectPreset,
    handleToggleMeasureTool,
    handleToggleVrPanoMode,
    handleToggleWalkMode,
    shareState.status,
    vrPanoMode,
  ]);

  const currentProjectId = activeApartment ? activeApartment.id : DEMO_APARTMENT_ID;
  const scopedObjectEdits = useMemo<ObjectEditsMap>(() => {
    if (stateOwnerId !== currentProjectId) {
      return activeApartment ? { ...(activeApartment.designState?.objectEdits ?? {}) } : {};
    }
    if (!activeApartment) return objectEdits;
    const onlyPlaced: ObjectEditsMap = {};
    for (const [id, edit] of Object.entries(objectEdits)) {
      if (isPlacedObjectId(id)) {
        onlyPlaced[id] = edit;
      }
    }
    return onlyPlaced;
  }, [activeApartment, currentProjectId, objectEdits, stateOwnerId]);

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#161817]">
      <BathroomViewport
        key={viewportKey}
        customApartment={activeApartment}
        activePreset={activePreset}
        presetTrigger={presetTrigger}
        viewMode={viewMode}
        lightingMode={lightingMode}
        floorFinish={floorFinish}
        designConfig={designConfig}
        dimensionMode={dimensionMode}
        walkMode={walkMode}
        onCurrentRoomChange={setCurrentRoom}
        objectEdits={scopedObjectEdits}
        catalogVersion={catalogVersion}
        onOpenCatalogModal={handleOpenCatalogModal}
        onMoveObject={handleMoveObject}
        onRotateObject={handleRotateObject}
        onReplaceObject={handleReplaceObject}
        onDeleteObject={handleDeleteObject}
        onResetObject={handleResetObject}
        captureCameraRef={captureCameraRef}
        applyCameraRef={applyCameraRef}
        restoreCameraOnceRef={restoreCameraOnceRef}
        getSpawnPoseRef={getSpawnPoseRef}
        focusPlacedObjectRef={focusPlacedObjectRef}
        vrPanoMode={vrPanoMode}
        vrViewpoint={vrViewpoint}
        vrRecenterTrigger={vrRecenterTrigger}
        onVrGyroStatusChange={setVrGyroStatus}
        onXrSupportChange={setXrSupported}
        onXrSessionChange={setXrSessionActive}
        onVrViewpointChange={setVrViewpoint}
        vrActionsRef={vrActionsRef}
        avatarVisible={avatarVisible}
        avatarHeightCm={avatarHeightCm}
        placeAvatarTrigger={placeAvatarTrigger}
        onHideAvatar={handleHideAvatar}
        paintToolActive={paintToolActive}
        paintToolTexture={paintToolTexture}
        paintToolColor={paintToolColor}
        onSetWallPaint={handleSetWallPaint}
        onExitPaintTool={() => setPaintToolActive(false)}
        electricalDragSession={electricalDragSession}
        electricalPlaceKind={electricalPlaceKind}
        electricalDefaultColor={electricalDefaultColor}
        electricalOrientation={electricalOrientation}
        onChangeElectricalOrientation={setElectricalOrientation}
        onEndElectricalDrag={handleEndElectricalDrag}
        onCancelElectricalPlace={() => setElectricalPlaceKind(null)}
        onAddElectricalItem={handleAddElectricalItem}
        onUpdateElectricalItem={handleUpdateElectricalItem}
        onDeleteElectricalItem={handleDeleteElectricalItem}
        measureToolActive={measureToolActive}
        onExitMeasureTool={() => setMeasureToolActive(false)}
      />

      <ControlDock
        activeApartmentId={activeApartment ? activeApartment.id : DEMO_APARTMENT_ID}
        activeApartment={activeApartment}
        customApartments={customApartments}
        onSelectApartment={handleSelectApartment}
        onCreateApartment={handleOpenCreateApartment}
        onEditApartment={handleOpenEditApartment}
        demoMeasurements={demoMeasurements}
        onUpdateDemoMeasurement={handleUpdateDemoMeasurement}
        onResetDemoMeasurements={handleResetDemoMeasurements}
        onQuickUpdateCustomApartment={handleQuickUpdateCustomApartment}
        cameraPresets={activeCameraPresets}
        vrViewpoints={activeVrViewpoints}
        activePreset={activePreset}
        onSelectPreset={handleSelectPreset}
        walkMode={walkMode}
        onToggleWalkMode={handleToggleWalkMode}
        vrPanoMode={vrPanoMode}
        onToggleVrPanoMode={handleToggleVrPanoMode}
        vrViewpoint={vrViewpoint}
        onSelectVrViewpoint={handleSelectVrViewpoint}
        vrGyroStatus={vrGyroStatus}
        onRecenterVr={handleRecenterVr}
        xrSupported={xrSupported}
        xrSessionActive={xrSessionActive}
        onEnterWebXR={handleEnterWebXR}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        currentRoom={currentRoom}
        viewMode={viewMode}
        onChangeViewMode={handleChangeViewMode}
        lightingMode={lightingMode}
        onChangeLightingMode={setLightingMode}
        floorFinish={floorFinish}
        onChangeFloorFinish={setFloorFinish}
        designConfig={designConfig}
        onUpdateDesign={handleUpdateDesign}
        onApplyConcept={handleApplyConcept}
        onResetDesign={handleResetDesign}
        dimensionMode={dimensionMode}
        onCycleDimensions={handleCycleDimensions}
        measureToolActive={measureToolActive}
        onToggleMeasureTool={handleToggleMeasureTool}
        dockCollapsed={dockCollapsed}
        onToggleDock={() => setDockCollapsed((v) => !v)}
        finishMenuOpen={finishMenuOpen}
        onToggleFinishMenu={() => setFinishMenuOpen((v) => !v)}
        activeTab={activeTab}
        onChangeActiveTab={setActiveTab}
        wallZoneTab={wallZoneTab}
        onChangeWallZoneTab={setWallZoneTab}
        objectEdits={scopedObjectEdits}
        catalogVersion={catalogVersion}
        customPendingCount={customPendingCount}
        customSyncedCount={customSyncedCount}
        onOpenCatalogModal={handleOpenCatalogModal}
        onPlaceVariantInScene={handlePlaceVariantInScene}
        onReplaceObject={handleReplaceObject}
        onResetObjects={handleResetObjects}
        shareState={shareState}
        onShareScene={handleShareScene}
        onCopyShareUrl={handleCopyShareUrl}
        onCloseSharePanel={handleCloseSharePanel}
        sharedBanner={sharedBanner}
        avatarVisible={avatarVisible}
        onToggleAvatar={handleToggleAvatar}
        avatarHeightCm={avatarHeightCm}
        onChangeAvatarHeightCm={setAvatarHeightCm}
        onPlaceAvatarBeforeView={handlePlaceAvatarBeforeView}
        onOpenPrintPlan={() => setPrintPlanOpen(true)}
        paintToolActive={paintToolActive}
        onTogglePaintTool={handleTogglePaintTool}
        paintToolTexture={paintToolTexture}
        onChangePaintToolTexture={setPaintToolTexture}
        paintToolColor={paintToolColor}
        onChangePaintToolColor={setPaintToolColor}
        onClearAllWallPaints={handleClearAllWallPaints}
        electricalDefaultColor={electricalDefaultColor}
        onChangeElectricalDefaultColor={setElectricalDefaultColor}
        electricalOrientation={electricalOrientation}
        onChangeElectricalOrientation={setElectricalOrientation}
        electricalPlaceKind={electricalPlaceKind}
        onStartElectricalDrag={handleStartElectricalDrag}
        onClearAllElectricalItems={handleClearAllElectricalItems}
      />

      <CatalogManagerModal
        open={catalogModalOpen}
        initialType={catalogInitialType}
        targetSceneObject={catalogTargetObj}
        items={customItems}
        loading={customItemsLoading}
        loadError={customItemsError}
        onItemsChange={applyCustomCatalogItems}
        onPlaceInScene={handlePlaceCatalogItemInScene}
        onPlaceVariantInScene={(variant) => {
          handlePlaceVariantInScene(variant);
          setCatalogModalOpen(false);
        }}
        onReplaceSceneVariant={(objectId, variant) => {
          handleReplaceObject(objectId, variant.id);
          setCatalogModalOpen(false);
          setCatalogTargetObj(null);
        }}
        onBuiltInCatalogChange={() => setCatalogVersion((v) => v + 1)}
        onReplaceSceneObject={(objectId, item) => {
          handleReplaceObject(objectId, item.id);
          setCatalogModalOpen(false);
          setCatalogTargetObj(null);
        }}
        onClose={handleCloseCatalogModal}
      />

      <ApartmentStudioModal
        open={studioModal.open}
        mode={studioModal.mode}
        initialProject={studioModal.project}
        onSave={handleSaveApartment}
        onDelete={handleDeleteApartment}
        onClose={() => setStudioModal((prev) => ({ ...prev, open: false }))}
      />

      <PrintablePlanModal
        open={printPlanOpen}
        activeApartment={activeApartment}
        demoMeasurements={demoMeasurements}
        onClose={() => setPrintPlanOpen(false)}
      />
    </main>
  );
}
