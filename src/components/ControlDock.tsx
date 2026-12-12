import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Footprints,
  Glasses,
  Lamp,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  PaintRoller,
  Pencil,
  Plug,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Ruler,
  Share2,
  SlidersHorizontal,
  Sofa,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  ApartmentCameraPreset,
  ApartmentVrViewpoint,
  computeApartmentBounds,
  CustomApartmentProject,
  DEMO_APARTMENT_ID,
} from '../scene/apartmentPlan';
import {
  BEDROOM_STYLES,
  CEILING_STYLES,
  CuratedDesignPreset,
  DESIGN_PRESETS,
  DesignConfig,
  KITCHEN_STYLES,
  SOFA_STYLES,
  TV_ZONE_STYLES,
  WALL_FINISHES,
} from '../scene/designCatalog';
import {
  DimensionMode,
  FLOOR_FINISHES,
  FloorFinishId,
  LightingMode,
  ViewMode,
} from '../scene/dimensions';
import {
  computeDemoAreaM2,
  countModifiedDemoMeasurements,
  DemoMeasurementKey,
  DemoMeasurements,
} from '../scene/demoMeasurements';
import { QuickMeasurementsPanel } from './QuickMeasurementsPanel';
import {
  ALL_EDITABLE_IDS,
  getEditableLabel,
  isPlacedObjectId,
  ObjectEditsMap,
} from '../scene/editableObjects';
import {
  EDITABLE_TYPE_META,
  EDITABLE_TYPE_ORDER,
  EditableObjectType,
  getVariantById,
  getVariantsForType,
  getVariantThumbnail,
  groupEditableIdsByType,
  isEditableObjectEnabledInDesign,
  ObjectVariantSpec,
} from '../scene/objectCatalog';
import { GyroStatus } from '../scene/vrPanorama';
import { AVATAR_HEIGHT_PRESETS, AvatarHeightCm } from '../scene/vrAvatar';
import {
  ELECTRICAL_CATALOG,
  ELECTRICAL_COLORS,
  ElectricalKind,
  ElectricalOrientation,
  supportsVerticalOrientation,
} from '../scene/electricalSystem';
import {
  WALL_PAINT_PALETTE,
  WALL_PAINT_TEXTURES,
  WallPaintTextureId,
} from '../scene/wallPaintSystem';
import { DesignTab, WallZoneTab } from '../state/storage';

export interface SharePanelState {
  status: 'idle' | 'saving' | 'ready' | 'error';
  url: string;
  copied: boolean;
  error: string;
}

export interface SharedBannerState {
  kind: 'loading' | 'loaded' | 'not_found' | 'error';
  text: string;
}

interface ControlDockProps {
  activeApartmentId: string;
  activeApartment: CustomApartmentProject | null;
  customApartments: CustomApartmentProject[];
  onSelectApartment: (id: string) => void;
  onCreateApartment: () => void;
  onEditApartment: (project?: CustomApartmentProject) => void;
  demoMeasurements: DemoMeasurements;
  onUpdateDemoMeasurement: (key: DemoMeasurementKey, valueM: number) => void;
  onResetDemoMeasurements: () => void;
  onQuickUpdateCustomApartment: (nextProject: CustomApartmentProject) => void;
  cameraPresets: ApartmentCameraPreset[];
  vrViewpoints: ApartmentVrViewpoint[];
  activePreset: string;
  onSelectPreset: (preset: string) => void;
  walkMode: boolean;
  onToggleWalkMode: () => void;
  vrPanoMode: boolean;
  onToggleVrPanoMode: () => void;
  vrViewpoint: string;
  onSelectVrViewpoint: (id: string) => void;
  vrGyroStatus: GyroStatus;
  onRecenterVr: () => void;
  xrSupported: boolean;
  xrSessionActive: boolean;
  onEnterWebXR: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  currentRoom: string;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  lightingMode: LightingMode;
  onChangeLightingMode: (mode: LightingMode) => void;
  floorFinish: FloorFinishId;
  onChangeFloorFinish: (finish: FloorFinishId) => void;
  designConfig: DesignConfig;
  onUpdateDesign: (patch: Partial<DesignConfig>) => void;
  onApplyConcept: (preset: CuratedDesignPreset) => void;
  onResetDesign: () => void;
  dimensionMode: DimensionMode;
  onCycleDimensions: () => void;
  measureToolActive: boolean;
  onToggleMeasureTool: () => void;
  dockCollapsed: boolean;
  onToggleDock: () => void;
  finishMenuOpen: boolean;
  onToggleFinishMenu: () => void;
  activeTab: DesignTab;
  onChangeActiveTab: (tab: DesignTab) => void;
  wallZoneTab: WallZoneTab;
  onChangeWallZoneTab: (tab: WallZoneTab) => void;
  objectEdits: ObjectEditsMap;
  catalogVersion: number;
  customPendingCount: number;
  customSyncedCount: number;
  onOpenCatalogModal: (initialType?: EditableObjectType) => void;
  onPlaceVariantInScene: (variant: ObjectVariantSpec) => void;
  onReplaceObject: (id: string, variantId: string | null) => void;
  onResetObjects: (ids: string[]) => void;
  shareState: SharePanelState;
  onShareScene: () => void;
  onCopyShareUrl: () => void;
  onCloseSharePanel: () => void;
  sharedBanner: SharedBannerState | null;
  avatarVisible: boolean;
  onToggleAvatar: () => void;
  avatarHeightCm: AvatarHeightCm;
  onChangeAvatarHeightCm: (heightCm: AvatarHeightCm) => void;
  onPlaceAvatarBeforeView: () => void;
  onOpenPrintPlan: () => void;
  paintToolActive: boolean;
  onTogglePaintTool: () => void;
  paintToolTexture: WallPaintTextureId;
  onChangePaintToolTexture: (texture: WallPaintTextureId) => void;
  paintToolColor: string;
  onChangePaintToolColor: (color: string) => void;
  onClearAllWallPaints: () => void;
  electricalDefaultColor: string;
  onChangeElectricalDefaultColor: (color: string) => void;
  electricalOrientation: ElectricalOrientation;
  onChangeElectricalOrientation: (orientation: ElectricalOrientation) => void;
  electricalPlaceKind: ElectricalKind | null;
  onStartElectricalDrag: (kind: ElectricalKind, startX: number, startY: number) => void;
  onClearAllElectricalItems: () => void;
}

export function ControlDock({
  activeApartmentId,
  activeApartment,
  customApartments,
  onSelectApartment,
  onCreateApartment,
  onEditApartment,
  demoMeasurements,
  onUpdateDemoMeasurement,
  onResetDemoMeasurements,
  onQuickUpdateCustomApartment,
  cameraPresets,
  vrViewpoints,
  activePreset,
  onSelectPreset,
  walkMode,
  onToggleWalkMode,
  vrPanoMode,
  onToggleVrPanoMode,
  vrViewpoint,
  onSelectVrViewpoint,
  vrGyroStatus,
  onRecenterVr,
  xrSupported,
  xrSessionActive,
  onEnterWebXR,
  isFullscreen,
  onToggleFullscreen,
  currentRoom,
  viewMode,
  onChangeViewMode,
  lightingMode,
  onChangeLightingMode,
  floorFinish,
  onChangeFloorFinish,
  designConfig,
  onUpdateDesign,
  onApplyConcept,
  onResetDesign,
  dimensionMode,
  onCycleDimensions,
  measureToolActive,
  onToggleMeasureTool,
  dockCollapsed,
  onToggleDock,
  finishMenuOpen,
  onToggleFinishMenu,
  activeTab,
  onChangeActiveTab,
  wallZoneTab,
  onChangeWallZoneTab,
  objectEdits,
  catalogVersion,
  customPendingCount,
  customSyncedCount,
  onOpenCatalogModal,
  onPlaceVariantInScene,
  onReplaceObject,
  onResetObjects,
  shareState,
  onShareScene,
  onCopyShareUrl,
  onCloseSharePanel,
  sharedBanner,
  avatarVisible,
  onToggleAvatar,
  avatarHeightCm,
  onChangeAvatarHeightCm,
  onPlaceAvatarBeforeView,
  onOpenPrintPlan,
  paintToolActive,
  onTogglePaintTool,
  paintToolTexture,
  onChangePaintToolTexture,
  paintToolColor,
  onChangePaintToolColor,
  onClearAllWallPaints,
  electricalDefaultColor,
  onChangeElectricalDefaultColor,
  electricalOrientation,
  onChangeElectricalOrientation,
  electricalPlaceKind,
  onStartElectricalDrag,
  onClearAllElectricalItems,
}: ControlDockProps) {
  void catalogVersion;
  void currentRoom;
  const [restoreListOpen, setRestoreListOpen] = useState(false);
  const [selectedRestoreIds, setSelectedRestoreIds] = useState<string[]>([]);
  const [catalogGroupsOpen, setCatalogGroupsOpen] = useState(false);
  const [openTypeGroup, setOpenTypeGroup] = useState<EditableObjectType | null>(null);
  const [activeCatalogItemId, setActiveCatalogItemId] = useState<string | null>(null);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [quickMeasuresOpen, setQuickMeasuresOpen] = useState(false);
  const [customFurnitureCat, setCustomFurnitureCat] = useState<EditableObjectType>('sofa');
  const [conceptsOpen, setConceptsOpen] = useState(false);
  const [electricalOpen, setElectricalOpen] = useState(false);
  const [openSurfaceSection, setOpenSurfaceSection] = useState<'walls' | 'floor' | 'ceiling' | null>(
    null
  );
  const [openFurnitureZone, setOpenFurnitureZone] = useState<
    'living' | 'kitchen' | 'bedroom' | 'extras' | null
  >(null);
  const projectMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (electricalPlaceKind) {
      setElectricalOpen(true);
    }
  }, [electricalPlaceKind]);

  const isCustomApartment = Boolean(activeApartment);
  const activeAptBounds = activeApartment ? computeApartmentBounds(activeApartment.rooms) : null;
  const demoAreaM2 = computeDemoAreaM2(demoMeasurements);
  const showQuickMeasuresButton = false;
  const modifiedDemoMeasuresCount = isCustomApartment
    ? 0
    : countModifiedDemoMeasurements(demoMeasurements);

  useEffect(() => {
    if (!projectMenuOpen) return;
    const onDocDown = (e: PointerEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target as Node)) {
        setProjectMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDocDown);
    return () => window.removeEventListener('pointerdown', onDocDown);
  }, [projectMenuOpen]);

  const editedEntries = useMemo(() => Object.entries(objectEdits), [objectEdits]);
  const editedObjectsCount = editedEntries.length;
  const placedEntries = useMemo(
    () => editedEntries.filter(([id, edit]) => isPlacedObjectId(id) && !edit.deleted),
    [editedEntries]
  );

  // Keep checked IDs synchronized with currently edited objects and close panel when empty
  useEffect(() => {
    setSelectedRestoreIds((prev) => {
      const remaining = prev.filter((id) => id in objectEdits);
      return remaining.length === prev.length ? prev : remaining;
    });
    if (editedObjectsCount === 0) {
      setRestoreListOpen(false);
    }
  }, [objectEdits, editedObjectsCount]);

  const toggleRestoreId = (id: string) => {
    setSelectedRestoreIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allSelected =
    editedObjectsCount > 0 && selectedRestoreIds.length === editedObjectsCount;

  const handleToggleSelectAll = () => {
    if (allSelected) {
      setSelectedRestoreIds([]);
    } else {
      setSelectedRestoreIds(editedEntries.map(([id]) => id));
    }
  };

  const handleRestoreSelected = () => {
    if (selectedRestoreIds.length === 0) return;
    onResetObjects(selectedRestoreIds);
    setSelectedRestoreIds([]);
  };

  const activeFinishOption =
    FLOOR_FINISHES.find((f) => f.id === floorFinish) ?? FLOOR_FINISHES[0];
  const activeWallOption =
    WALL_FINISHES.find((w) => w.id === designConfig.wallFinish) ?? WALL_FINISHES[0];
  const resolvedBedroomWallId =
    designConfig.bedroomWallFinish === 'same'
      ? designConfig.wallFinish
      : designConfig.bedroomWallFinish;
  const activeBedroomWallOption =
    WALL_FINISHES.find((w) => w.id === resolvedBedroomWallId) ?? activeWallOption;
  const hasSeparateBedroomWall =
    designConfig.bedroomWallFinish !== 'same' &&
    designConfig.bedroomWallFinish !== designConfig.wallFinish;
  const wallSummaryLabel = hasSeparateBedroomWall
    ? `${activeWallOption.shortLabel} / ${activeBedroomWallOption.shortLabel}`
    : activeWallOption.shortLabel;
  const editingWallOption =
    wallZoneTab === 'main' ? activeWallOption : activeBedroomWallOption;

  const isFurnished =
    designConfig.tvZone !== 'none' ||
    designConfig.sofa !== 'none' ||
    designConfig.kitchen !== 'none' ||
    designConfig.bedroom !== 'none' ||
    designConfig.entryFurniture ||
    designConfig.curtains;

  const activeConcept = DESIGN_PRESETS.find(
    (p) =>
      p.floorFinish === floorFinish &&
      p.design.wallFinish === designConfig.wallFinish &&
      p.design.bedroomWallFinish === designConfig.bedroomWallFinish &&
      p.design.ceilingStyle === designConfig.ceilingStyle &&
      p.design.tvZone === designConfig.tvZone &&
      p.design.sofa === designConfig.sofa &&
      p.design.kitchen === designConfig.kitchen &&
      p.design.bedroom === designConfig.bedroom &&
      p.design.entryFurniture === designConfig.entryFurniture &&
      p.design.curtains === designConfig.curtains
  );
  const activeConceptId = activeConcept?.id;
  const activeCeilingOption =
    CEILING_STYLES.find((c) => c.id === designConfig.ceilingStyle) ?? CEILING_STYLES[0];
  const activeTvOption =
    TV_ZONE_STYLES.find((t) => t.id === designConfig.tvZone) ?? TV_ZONE_STYLES[0];
  const activeSofaOption =
    SOFA_STYLES.find((s) => s.id === designConfig.sofa) ?? SOFA_STYLES[0];
  const activeKitchenOption =
    KITCHEN_STYLES.find((k) => k.id === designConfig.kitchen) ?? KITCHEN_STYLES[0];
  const activeBedroomOption =
    BEDROOM_STYLES.find((b) => b.id === designConfig.bedroom) ?? BEDROOM_STYLES[0];
  const paintedWallsCount = Object.keys(designConfig.wallPaints ?? {}).length;
  const electricalItemsCount = designConfig.electricalItems?.length ?? 0;
  const livingSummary = [
    designConfig.tvZone !== 'none' ? activeTvOption.label : null,
    designConfig.sofa !== 'none' ? activeSofaOption.label : null,
  ]
    .filter(Boolean)
    .join(' · ') || 'Не выбрано';
  const extrasSummary = [
    designConfig.entryFurniture ? 'Прихожая' : null,
    designConfig.curtains ? 'Шторы' : null,
  ]
    .filter(Boolean)
    .join(' · ') || 'Выкл.';

  const handleStageAllFurniture = () => {
    onUpdateDesign({
      tvZone: designConfig.tvZone === 'none' ? 'minimal_wood' : designConfig.tvZone,
      sofa: designConfig.sofa === 'none' ? 'boucle_l' : designConfig.sofa,
      kitchen: designConfig.kitchen === 'none' ? 'warm_cashmere' : designConfig.kitchen,
      bedroom: designConfig.bedroom === 'none' ? 'soft_linen' : designConfig.bedroom,
      entryFurniture: true,
      curtains: true,
    });
  };

  const handleClearFurniture = () => {
    onUpdateDesign({
      tvZone: 'none',
      sofa: 'none',
      kitchen: 'none',
      bedroom: 'none',
      entryFurniture: false,
      curtains: false,
    });
  };

  return (
    <>
      {/* Top-Left Compact Apartment Project Switcher (Demo + User Plans + New/Edit 2D Plan) */}
      <div
        ref={projectMenuRef}
        className="pointer-events-none fixed top-3 left-3 z-20 flex flex-col items-start gap-1.5 select-none sm:top-5 sm:left-5"
        aria-label="Выбор плана"
      >
        <div className="pointer-events-auto flex flex-wrap items-center gap-1">
          {/* Active Apartment Dropdown Trigger */}
          <button
            type="button"
            onClick={() => {
              setProjectMenuOpen((v) => {
                const next = !v;
                if (next) setQuickMeasuresOpen(false);
                return next;
              });
            }}
            aria-expanded={projectMenuOpen}
            className="flex max-w-[210px] items-center gap-2 border border-white/12 bg-[#171918]/95 px-2.5 py-2 text-left shadow-2xl transition-colors hover:border-white/25 hover:bg-[#1e2220] sm:max-w-[265px]"
          >
            <Building2 className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[11px] font-semibold tracking-tight text-[#f0efec] sm:text-xs">
                  {activeApartment ? activeApartment.name : `Демо-план · ${demoAreaM2.toFixed(1)} м²`}
                </span>
                {!activeApartment && (
                  <span className="shrink-0 border border-[#7a9181]/50 bg-[#1e2922] px-1 py-0.5 text-[8.5px] font-semibold tracking-wider text-[#a9cbb3] uppercase">
                    Демо
                  </span>
                )}
              </div>
              <div className="font-mono-nums truncate text-[9.5px] text-[#9b9991]">
                {activeApartment && activeAptBounds
                  ? `${activeAptBounds.totalAreaM2.toFixed(1)} м² · ${activeApartment.rooms.length} пом. · H=${activeApartment.ceilingHeightM} м`
                  : 'Демонстрационный проект'}
              </div>
            </div>
            {projectMenuOpen ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9c9a93]" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#9c9a93]" />
            )}
          </button>

          {/* Quick Measurements Table Toggle (hidden on main bar) */}
          {showQuickMeasuresButton && (
            <button
              type="button"
              onClick={() => {
                setQuickMeasuresOpen((v) => {
                  const next = !v;
                  if (next) setProjectMenuOpen(false);
                  return next;
                });
              }}
              aria-expanded={quickMeasuresOpen}
              title="Быстрые замеры: таблица длин стен и простенков с редактированием в метрах"
              className={`flex items-center gap-1.5 border px-2.5 py-2.5 text-[11px] font-medium shadow-2xl transition-colors sm:text-xs ${
                quickMeasuresOpen
                  ? 'border-[#8fa896] bg-[#7a9181] text-[#111412]'
                  : modifiedDemoMeasuresCount > 0
                    ? 'border-[#7a9181]/65 bg-[#1e2821]/96 text-[#dcebe0] hover:border-[#8fa896] hover:bg-[#27362c]'
                    : 'border-white/14 bg-[#171918]/95 text-[#e4e2db] hover:border-[#7a9181]/70 hover:bg-[#212724] hover:text-white'
              }`}
            >
              <Ruler
                className={`h-3.5 w-3.5 ${
                  quickMeasuresOpen ? 'text-[#111412]' : 'text-[#9cb8a4]'
                }`}
              />
              <span className="hidden sm:inline">Быстрые замеры</span>
              <span className="sm:hidden">Замеры</span>
              {modifiedDemoMeasuresCount > 0 && (
                <span
                  className={`font-mono-nums px-1 text-[9.5px] font-semibold ${
                    quickMeasuresOpen
                      ? 'bg-[#111412]/15 text-[#111412]'
                      : 'bg-[#7a9181]/25 text-[#c7e2cf]'
                  }`}
                >
                  {modifiedDemoMeasuresCount}
                </span>
              )}
            </button>
          )}

          {/* Create New Apartment Button */}
          <button
            type="button"
            onClick={() => {
              setProjectMenuOpen(false);
              setQuickMeasuresOpen(false);
              onCreateApartment();
            }}
            title="Создать новый план по картинке или шаблону"
            className="flex items-center gap-1.5 border border-[#7a9181]/55 bg-[#1e2821]/96 px-2.5 py-2.5 text-[11px] font-semibold text-[#dcebe0] shadow-2xl transition-colors hover:border-[#8fa896] hover:bg-[#27362c] hover:text-white sm:text-xs"
          >
            <Plus className="h-3.5 w-3.5 text-[#9cb8a4]" />
            <span className="hidden sm:inline">Новый план</span>
            <span className="sm:hidden">Новый</span>
          </button>

          {/* Edit 2D Plan Button (only for custom apartments) */}
          {activeApartment && (
            <button
              type="button"
              onClick={() => {
                setProjectMenuOpen(false);
                setQuickMeasuresOpen(false);
                onEditApartment(activeApartment);
              }}
              title="Редактировать комнаты, размеры, двери и окна на 2D-плане"
              className="flex items-center gap-1.5 border border-white/14 bg-[#171918]/95 px-2.5 py-2.5 text-[11px] font-medium text-[#e4e2db] shadow-2xl transition-colors hover:border-[#7a9181]/70 hover:bg-[#212724] hover:text-white sm:text-xs"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-[#9cb8a4]" />
              <span>План 2D</span>
            </button>
          )}
        </div>

        {/* Quick Measurements Inline Table Panel */}
        {quickMeasuresOpen && (
          <QuickMeasurementsPanel
            activeApartment={activeApartment}
            demoMeasurements={demoMeasurements}
            onUpdateDemoMeasurement={onUpdateDemoMeasurement}
            onResetDemoMeasurements={onResetDemoMeasurements}
            onUpdateCustomApartment={onQuickUpdateCustomApartment}
            onClose={() => setQuickMeasuresOpen(false)}
          />
        )}

        {/* Project Switcher Dropdown */}
        {projectMenuOpen && (
          <div className="pointer-events-auto w-[285px] max-w-[calc(100vw-24px)] border border-white/15 bg-[#171918]/98 shadow-2xl">
            <div className="border-b border-white/8 px-3 py-2 text-[10px] font-semibold tracking-wide text-[#98a69c] uppercase">
              Демо-план
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectApartment(DEMO_APARTMENT_ID);
                setProjectMenuOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                activeApartmentId === DEMO_APARTMENT_ID
                  ? 'bg-[#222c25] text-white'
                  : 'text-[#d4d2cb] hover:bg-white/[0.04]'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <span>Демо-план · {demoAreaM2.toFixed(1)} м²</span>
                  <span className="border border-[#7a9181]/50 bg-[#1e2922] px-1 text-[8.5px] text-[#a9cbb3] uppercase">
                    Демо
                  </span>
                </div>
                <div className="text-[10px] text-[#9b9991]">
                  Готовые концепции, вся мебель и VR-тур
                </div>
              </div>
              {activeApartmentId === DEMO_APARTMENT_ID && (
                <Check className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
              )}
            </button>

            <div className="flex items-center justify-between border-y border-white/8 bg-[#141615] px-3 py-2">
              <span className="text-[10px] font-semibold tracking-wide text-[#98a69c] uppercase">
                Мои планы ({customApartments.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  setProjectMenuOpen(false);
                  onCreateApartment();
                }}
                className="text-[10.5px] font-medium text-[#9cb8a4] hover:text-white"
              >
                + Новый план
              </button>
            </div>

            {customApartments.length === 0 ? (
              <div className="px-3 py-3 text-[11px] leading-snug text-[#96948c]">
                Пока нет своих планов. Нажмите «Новый план», чтобы загрузить картинку планировки и получить 3D.
              </div>
            ) : (
              <div className="max-h-[260px] divide-y divide-white/8 overflow-y-auto">
                {customApartments.map((apt) => {
                  const isCur = activeApartmentId === apt.id;
                  const b = computeApartmentBounds(apt.rooms);
                  return (
                    <div
                      key={apt.id}
                      className={`flex items-center justify-between gap-1.5 px-2.5 py-2 transition-colors ${
                        isCur ? 'bg-[#222c25]' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectApartment(apt.id);
                          setProjectMenuOpen(false);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-xs font-medium ${
                              isCur ? 'text-white' : 'text-[#dedcd5]'
                            }`}
                          >
                            {apt.name}
                          </span>
                          {isCur && <Check className="h-3 w-3 shrink-0 text-[#9cb8a4]" />}
                        </div>
                        <div className="font-mono-nums text-[10px] text-[#96948c]">
                          {b.totalAreaM2.toFixed(1)} м² · {apt.rooms.length} пом. · {apt.openings.length} проёмов
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProjectMenuOpen(false);
                          onEditApartment(apt);
                        }}
                        title="Редактировать 2D-план"
                        className="flex h-7 w-7 shrink-0 items-center justify-center border border-white/10 bg-[#1c201e] text-[#a9b8ad] transition-colors hover:border-[#7a9181]/60 hover:text-white"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Subtle Top-Center Banner When Loading / Opening a Shared Link */}
      {sharedBanner && (
        <div
          className="pointer-events-none fixed inset-x-0 top-3 z-30 flex justify-center px-3 sm:top-5"
          role="status"
          aria-live="polite"
        >
          <div
            className={`flex items-center gap-2 border px-3 py-1.5 text-[11px] font-medium shadow-xl sm:text-xs ${
              sharedBanner.kind === 'error' || sharedBanner.kind === 'not_found'
                ? 'border-[#c47c7c]/45 bg-[#241919]/96 text-[#f0d2d2]'
                : 'border-[#7a9181]/45 bg-[#171918]/96 text-[#e4ece6]'
            }`}
          >
            {sharedBanner.kind === 'loading' && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9cb8a4]" />
            )}
            {sharedBanner.kind === 'loaded' && (
              <Check className="h-3.5 w-3.5 text-[#9cb8a4]" />
            )}
            <span>{sharedBanner.text}</span>
          </div>
        </div>
      )}

      {/* Top-Right Collapsible Design & Finish Configurator (Дизайн и отделка) */}
      <aside
        className="pointer-events-none fixed top-3 right-3 z-20 flex flex-col items-end select-none sm:top-5 sm:right-5"
        aria-label="Дизайн и отделка"
      >
        <div
          className={`pointer-events-auto border border-white/12 bg-[#171918]/95 shadow-2xl transition-[width] duration-200 ${
            finishMenuOpen
              ? 'w-[294px] max-w-[calc(100vw-24px)] sm:w-[340px]'
              : 'w-[208px] max-w-[calc(100vw-24px)] sm:w-[258px]'
          }`}
        >
          {/* Header Toggle Button */}
          <button
            type="button"
            onClick={onToggleFinishMenu}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-white/[0.03]"
            aria-expanded={finishMenuOpen}
          >
            <div className="flex min-w-0 items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold tracking-tight text-[#f0efec] sm:text-xs">
                  Дизайн и отделка
                </div>
                {!finishMenuOpen && (
                  <div className="truncate text-[10px] text-[#a3a19a]">
                    {wallSummaryLabel} · {activeFinishOption.shortLabel}
                  </div>
                )}
              </div>
            </div>
            {finishMenuOpen ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9c9a93]" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#9c9a93]" />
            )}
          </button>

          {finishMenuOpen && (
            <div className="flex max-h-[calc(100dvh-146px)] flex-col border-t border-white/10">
              {/* Quick Curated Concepts Strip (Demo) OR Custom Plan Summary Strip */}
              <div className="border-b border-white/10 bg-[#141615] px-2.5 py-2">
                {isCustomApartment && activeApartment && activeAptBounds ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-semibold text-[#eceae3]">
                        {activeApartment.name}
                      </div>
                      <div className="font-mono-nums text-[9.5px] text-[#95a49a]">
                        {activeAptBounds.totalAreaM2.toFixed(1)} м² · {activeApartment.rooms.length} пом. · H={activeApartment.ceilingHeightM} м
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditApartment(activeApartment)}
                        className="flex items-center gap-1 border border-[#7a9181]/50 bg-[#1f2922] px-2 py-1 text-[10px] font-medium text-[#dce9df] hover:bg-[#2a382e]"
                      >
                        <LayoutGrid className="h-3 w-3" />
                        <span>План 2D</span>
                      </button>
                      <button
                        type="button"
                        onClick={onResetDesign}
                        className="flex items-center gap-1 px-1.5 py-1 text-[10px] text-[#a3a19a] transition-colors hover:bg-white/[0.05] hover:text-[#f0efec]"
                        title="Сбросить отделку и убранную мебель"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="border border-white/10 bg-[#181b1a]">
                    <div className="flex items-center">
                      <button
                        type="button"
                        onClick={() => setConceptsOpen((v) => !v)}
                        aria-expanded={conceptsOpen}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.03]"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] leading-tight font-medium text-[#e9e7e0]">
                            Готовые концепции
                          </div>
                          <div className="truncate text-[9.5px] leading-tight text-[#8f9992]">
                            {activeConcept ? activeConcept.label : 'Свои настройки'}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {activeConcept && (
                            <span className="flex h-2.5 w-7 overflow-hidden border border-white/15">
                              {activeConcept.swatches.map((hex, idx) => (
                                <span
                                  key={idx}
                                  className="h-full flex-1"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </span>
                          )}
                          {conceptsOpen ? (
                            <ChevronUp className="h-3.5 w-3.5 text-[#9c9a93]" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 text-[#9c9a93]" />
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={onResetDesign}
                        className="flex shrink-0 items-center gap-1 self-stretch border-l border-white/10 px-2 text-[10px] text-[#a3a19a] transition-colors hover:bg-white/[0.05] hover:text-[#f0efec]"
                        title="Вернуть базовую отделку без мебели"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Сброс</span>
                      </button>
                    </div>

                    {conceptsOpen && (
                      <div className="grid grid-cols-3 gap-1 border-t border-white/10 bg-[#141715] p-1.5">
                        {DESIGN_PRESETS.map((preset) => {
                          const isSelected = activeConceptId === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => onApplyConcept(preset)}
                              className={`flex flex-col gap-1 border px-1.5 py-1.5 text-left transition-colors ${
                                isSelected
                                  ? 'border-[#7a9181] bg-[#222a24]'
                                  : 'border-white/8 bg-[#1c1f1e] hover:border-white/20 hover:bg-[#242826]'
                              }`}
                              title={preset.subtitle}
                            >
                              <div className="flex h-2 w-full overflow-hidden border border-white/10">
                                {preset.swatches.map((hex, idx) => (
                                  <span
                                    key={idx}
                                    className="h-full flex-1"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </div>
                              <span
                                className={`line-clamp-2 text-[10px] leading-tight font-medium ${
                                  isSelected ? 'text-[#f0efec]' : 'text-[#cfcdc6]'
                                }`}
                              >
                                {preset.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
                {editedObjectsCount > 0 && (
                  <div className="mt-2 border border-[#7a9181]/35 bg-[#191e1b]">
                    <button
                      type="button"
                      onClick={() => setRestoreListOpen((v) => !v)}
                      aria-expanded={restoreListOpen}
                      className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-[10.5px] font-medium text-[#d5e3d8] transition-colors hover:bg-[#222a24] hover:text-white"
                    >
                      <span className="flex items-center gap-1.5">
                        <RotateCcw className="h-3 w-3 shrink-0 text-[#9cb8a4]" />
                        <span>Вернуть объекты и позиции ({editedObjectsCount})</span>
                      </span>
                      {restoreListOpen ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                      )}
                    </button>

                    {restoreListOpen && (
                      <div className="border-t border-white/10 bg-[#141715] p-1.5">
                        <div className="max-h-48 space-y-2 overflow-y-auto pr-0.5">
                          {groupEditableIdsByType(editedEntries.map(([id]) => id)).map((grp) => (
                            <div key={grp.type} className="space-y-1">
                              <div className="flex items-center justify-between px-0.5 text-[9.5px] font-semibold tracking-wide text-[#93a699] uppercase">
                                <span>{grp.info.label}</span>
                                <span className="font-mono-nums text-[#758279]">
                                  {grp.ids.length}
                                </span>
                              </div>
                              {grp.ids.map((id) => {
                                const edit = objectEdits[id];
                                if (!edit) return null;
                                const checked = selectedRestoreIds.includes(id);
                                const hasOffset = Boolean(
                                  edit.offset &&
                                    (Math.abs(edit.offset[0]) >= 0.001 ||
                                      Math.abs(edit.offset[1]) >= 0.001 ||
                                      Math.abs(edit.offset[2]) >= 0.001)
                                );
                                const isDeleted = Boolean(edit.deleted);
                                const hasRotY =
                                  typeof edit.rotY === 'number' && Math.abs(edit.rotY) >= 0.05;
                                const variantSpec = getVariantById(edit.variant);
                                const statusParts: string[] = [];
                                if (isPlacedObjectId(id)) {
                                  statusParts.push('Добавлен в интерьер');
                                  if (hasRotY) statusParts.push(`Повёрнут ${Math.round(edit.rotY ?? 0)}°`);
                                } else {
                                  if (isDeleted) statusParts.push('Удалён');
                                  if (variantSpec) statusParts.push(`Заменён: ${variantSpec.label}`);
                                  if (hasOffset) statusParts.push('Сдвинут');
                                  if (hasRotY) statusParts.push(`Повёрнут ${Math.round(edit.rotY ?? 0)}°`);
                                }
                                const statusText = statusParts.join(' · ') || 'Изменён';

                                return (
                                  <div
                                    key={id}
                                    className={`flex items-center justify-between gap-1.5 border px-1.5 py-1 transition-colors ${
                                      checked
                                        ? 'border-[#7a9181]/70 bg-[#202923]'
                                        : 'border-white/8 bg-[#1b1e1d] hover:border-white/15'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => toggleRestoreId(id)}
                                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                    >
                                      <span
                                        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center border ${
                                          checked
                                            ? 'border-[#7a9181] bg-[#7a9181] text-[#111412]'
                                            : 'border-white/25 bg-transparent'
                                        }`}
                                      >
                                        {checked && <Check className="h-2.5 w-2.5" />}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <div className="truncate text-[10.5px] leading-tight font-medium text-[#e9e7e0]">
                                          {getEditableLabel(id)}
                                        </div>
                                        <div
                                          className={`truncate text-[9.5px] leading-tight ${
                                            isDeleted
                                              ? 'text-[#e09d9d]'
                                              : variantSpec
                                                ? 'text-[#a8c5b1]'
                                                : 'text-[#d9b87a]'
                                          }`}
                                        >
                                          {statusText}
                                        </div>
                                      </div>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onResetObjects([id])}
                                      className="shrink-0 border border-white/10 bg-[#232826] px-1.5 py-0.5 text-[9.5px] font-medium text-[#cfd9d2] transition-colors hover:border-[#7a9181]/60 hover:bg-[#2b352e] hover:text-white"
                                      title="Вернуть этот объект"
                                    >
                                      Вернуть
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          ))}
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-1.5 border-t border-white/10 pt-1.5">
                          <button
                            type="button"
                            onClick={handleToggleSelectAll}
                            className="px-1 py-0.5 text-[10px] text-[#a3a19a] transition-colors hover:text-[#f0efec]"
                          >
                            {allSelected ? 'Снять выбор' : 'Выбрать все'}
                          </button>
                          <button
                            type="button"
                            onClick={handleRestoreSelected}
                            disabled={selectedRestoreIds.length === 0}
                            className="border border-[#7a9181]/60 bg-[#253129] px-2 py-1 text-[10px] font-semibold text-[#e6f0e9] transition-colors hover:bg-[#314236] hover:text-white disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-[#1c1f1e] disabled:text-[#6f6e68]"
                          >
                            Вернуть выбранные ({selectedRestoreIds.length})
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 2-Tab Navigation: Отделка | Мебель */}
              <div className="grid grid-cols-2 border-b border-white/10 bg-[#1a1d1c] p-1">
                <button
                  type="button"
                  onClick={() => onChangeActiveTab('finishes')}
                  className={`flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                    activeTab === 'finishes'
                      ? 'bg-[#2c332e] text-[#f0efec]'
                      : 'text-[#9c9a93] hover:text-[#dfddd6]'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Отделка</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeActiveTab('furniture')}
                  className={`flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                    activeTab === 'furniture'
                      ? 'bg-[#2c332e] text-[#f0efec]'
                      : 'text-[#9c9a93] hover:text-[#dfddd6]'
                  }`}
                >
                  <Sofa className="h-3.5 w-3.5" />
                  <span>Мебель</span>
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="overflow-y-auto p-2.5">
                {activeTab === 'finishes' ? (
                  <div className="flex flex-col gap-3">
                    {/* Group 1: Interactive Tools (Paint Roller & Electrical Fixtures) */}
                    <section aria-label="Инструменты отделки" className="flex flex-col gap-1.5">
                      <div className="px-0.5 text-[10.5px] font-medium text-[#9c9a93]">
                        Инструменты
                      </div>

                      {/* Tool A: Wall Paint Roller */}
                      <div className="border border-white/10 bg-[#181b1a]">
                        <button
                          type="button"
                          onClick={onTogglePaintTool}
                          aria-pressed={paintToolActive}
                          className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors ${
                            paintToolActive
                              ? 'bg-[#223027] text-[#f3f6f4]'
                              : 'text-[#dfddd6] hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center border ${
                                paintToolActive
                                  ? 'border-[#9ce2b4]/70 bg-[#2d4234] text-[#b8f0cb]'
                                  : 'border-white/12 bg-[#141715] text-[#aebbb2]'
                              }`}
                            >
                              <PaintRoller className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-[11px] leading-tight font-semibold">
                                {paintToolActive ? 'Валик активен' : 'Покраска стен · Валик'}
                              </div>
                              <div className="truncate text-[9.5px] leading-tight text-[#96a099]">
                                {paintToolActive
                                  ? 'Наведите на стену и нажмите'
                                  : paintedWallsCount > 0
                                    ? `Покрашено стен: ${paintedWallsCount}`
                                    : 'Выборочная покраска любой стены'}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span
                              className="h-4 w-4 border border-white/25"
                              style={{ backgroundColor: paintToolColor }}
                            />
                            {paintToolActive ? (
                              <ChevronUp className="h-3.5 w-3.5 text-[#9ce2b4]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-[#8f9490]" />
                            )}
                          </div>
                        </button>

                        {paintToolActive && (
                          <div className="flex flex-col gap-2 border-t border-white/10 bg-[#141715] p-2">
                            {/* Texture Selector */}
                            <div>
                              <div className="mb-1 text-[10px] font-medium text-[#9e9c95]">
                                Текстура покрытия
                              </div>
                              <div className="grid grid-cols-2 gap-1">
                                {WALL_PAINT_TEXTURES.map((tex) => {
                                  const isSel = paintToolTexture === tex.id;
                                  const swatchStyle: React.CSSProperties =
                                    tex.id === 'smooth_matte'
                                      ? {
                                          backgroundColor: paintToolColor,
                                        }
                                      : tex.id === 'textured_paint'
                                        ? {
                                            backgroundImage:
                                              'radial-gradient(rgba(255,255,255,0.26) 1px, transparent 1px), radial-gradient(rgba(0,0,0,0.2) 1px, transparent 1px)',
                                            backgroundSize: '4px 4px',
                                            backgroundPosition: '0 0, 2px 2px',
                                            backgroundColor: paintToolColor,
                                          }
                                        : tex.id === 'decorative_plaster'
                                          ? {
                                              background: `linear-gradient(125deg, ${paintToolColor} 0%, rgba(255,255,255,0.24) 38%, ${paintToolColor} 58%, rgba(0,0,0,0.24) 100%), ${paintToolColor}`,
                                            }
                                          : tex.id === 'satin_silk'
                                            ? {
                                                background: `linear-gradient(110deg, rgba(0,0,0,0.14) 0%, rgba(255,255,255,0.42) 32%, rgba(0,0,0,0.12) 55%, rgba(255,255,255,0.34) 80%, rgba(0,0,0,0.14) 100%), ${paintToolColor}`,
                                              }
                                            : tex.id === 'microcement'
                                              ? {
                                                  backgroundImage:
                                                    'radial-gradient(circle at 25% 40%, rgba(255,255,255,0.22), transparent 55%), radial-gradient(circle at 75% 65%, rgba(0,0,0,0.26), transparent 60%)',
                                                  backgroundColor: paintToolColor,
                                                }
                                              : {
                                                  backgroundImage:
                                                    'repeating-linear-gradient(0deg, rgba(0,0,0,0.22) 0px, rgba(0,0,0,0.22) 1px, transparent 1px, transparent 3px, rgba(255,255,255,0.16) 3px, rgba(255,255,255,0.16) 4px)',
                                                  backgroundColor: paintToolColor,
                                                };
                                  return (
                                    <button
                                      key={tex.id}
                                      type="button"
                                      onClick={() => onChangePaintToolTexture(tex.id)}
                                      className={`flex flex-col border px-2 py-1.5 text-left transition-colors ${
                                        isSel
                                          ? 'border-[#7a9181] bg-[#222d26] text-[#f0efec]'
                                          : 'border-white/10 bg-[#1c201e] text-[#c7c5be] hover:border-white/22 hover:bg-[#232725]'
                                      }`}
                                    >
                                      <div className="mb-1 flex items-center justify-between gap-1.5">
                                        <span
                                          className="h-3.5 w-8 border border-white/20"
                                          style={swatchStyle}
                                        />
                                        {isSel && (
                                          <Check className="h-3 w-3 shrink-0 text-[#9ce2b4]" />
                                        )}
                                      </div>
                                      <span className="text-[10.5px] leading-tight font-semibold">
                                        {tex.label}
                                      </span>
                                      <span className="mt-0.5 text-[9px] leading-tight text-[#8f948f]">
                                        {tex.subtitle}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Color Palette Grid + Custom Color Picker */}
                            <div>
                              <div className="mb-1 flex items-center justify-between gap-2">
                                <span className="text-[10px] font-medium text-[#9e9c95]">
                                  Палитра цветов
                                </span>
                                <span className="truncate text-[9.5px] text-[#aebbb2]">
                                  {WALL_PAINT_PALETTE.find(
                                    (c) => c.hex.toLowerCase() === paintToolColor.toLowerCase()
                                  )?.name ?? paintToolColor.toUpperCase()}
                                </span>
                              </div>
                              <div className="grid grid-cols-8 gap-1">
                                {WALL_PAINT_PALETTE.map((swatch) => {
                                  const isSel =
                                    swatch.hex.toLowerCase() === paintToolColor.toLowerCase();
                                  return (
                                    <button
                                      key={swatch.hex}
                                      type="button"
                                      title={`${swatch.name} (${swatch.hex.toUpperCase()})`}
                                      aria-label={swatch.name}
                                      onClick={() => onChangePaintToolColor(swatch.hex)}
                                      className={`relative h-6 w-full border transition-transform ${
                                        isSel
                                          ? 'z-10 scale-105 border-white ring-1 ring-[#9ce2b4]'
                                          : 'border-white/15 hover:scale-105 hover:border-white/55'
                                      }`}
                                      style={{ backgroundColor: swatch.hex }}
                                    />
                                  );
                                })}
                              </div>

                              <label className="mt-1.5 flex cursor-pointer items-center justify-between gap-2 border border-white/10 bg-[#1b1f1e] px-2 py-1 transition-colors hover:border-white/25">
                                <span className="text-[10px] text-[#c7c5be]">
                                  Свой оттенок
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono-nums text-[10px] text-[#9eb0a4]">
                                    {paintToolColor.toUpperCase()}
                                  </span>
                                  <input
                                    type="color"
                                    value={paintToolColor}
                                    onChange={(e) => onChangePaintToolColor(e.target.value)}
                                    aria-label="Выбрать произвольный цвет покраски стен"
                                    className="h-4 w-6 cursor-pointer border-0 bg-transparent p-0"
                                  />
                                </div>
                              </label>
                            </div>

                            <p className="text-[9.5px] leading-snug text-[#99a39c]">
                              Наведите на стену для предпросмотра, нажмите для покраски и подтвердите
                              действием на стене.
                            </p>

                            {paintedWallsCount > 0 && (
                              <button
                                type="button"
                                onClick={onClearAllWallPaints}
                                className="flex w-full items-center justify-center gap-1.5 border border-white/10 bg-[#1a1d1c] px-2 py-1 text-[10px] font-medium text-[#c5bbb7] transition-colors hover:border-[#c97e7e]/50 hover:bg-[#2a1d1d] hover:text-[#f2c8c8]"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Сбросить покраску стен ({paintedWallsCount})</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Tool B: Electrical Sockets & Switches (Collapsible Drawer / Шторка) */}
                      <div className="border border-white/10 bg-[#181b1a]">
                        <button
                          type="button"
                          onClick={() => setElectricalOpen((v) => !v)}
                          aria-expanded={electricalOpen}
                          className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors ${
                            electricalOpen || electricalPlaceKind
                              ? 'bg-[#222019] text-[#f6f1e4]'
                              : 'text-[#dfddd6] hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center border ${
                                electricalOpen || electricalPlaceKind
                                  ? 'border-[#e4b468]/65 bg-[#31291b] text-[#f2ca7d]'
                                  : 'border-white/12 bg-[#141715] text-[#d6b779]'
                              }`}
                            >
                              <Plug className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-[11px] leading-tight font-semibold">
                                Розетки и выключатели
                              </div>
                              <div className="truncate text-[9.5px] leading-tight text-[#96a099]">
                                {electricalItemsCount > 0
                                  ? `Установлено: ${electricalItemsCount} шт. · двойной клик меняет цвет`
                                  : 'Перетяните на стену с рулеткой от центра'}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span
                              className="h-4 w-4 border border-white/25"
                              style={{ backgroundColor: electricalDefaultColor }}
                            />
                            {electricalOpen ? (
                              <ChevronUp className="h-3.5 w-3.5 text-[#e4b468]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-[#8f9490]" />
                            )}
                          </div>
                        </button>

                        {electricalOpen && (
                          <div className="border-t border-white/10 bg-[#141715] p-2">
                            {/* Default frame color strip */}
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-medium text-[#9e9c95]">
                                Цвет рамки
                              </span>
                              <div className="flex items-center gap-1">
                                {ELECTRICAL_COLORS.map((col) => {
                                  const isSel =
                                    col.hex.toLowerCase() === electricalDefaultColor.toLowerCase();
                                  return (
                                    <button
                                      key={col.hex}
                                      type="button"
                                      title={col.name}
                                      aria-label={col.name}
                                      onClick={() => onChangeElectricalDefaultColor(col.hex)}
                                      className={`h-4 w-4 border transition-transform ${
                                        isSel
                                          ? 'scale-110 border-white ring-1 ring-[#f2c977]'
                                          : 'border-white/20 hover:scale-105 hover:border-white/60'
                                      }`}
                                      style={{ backgroundColor: col.hex }}
                                    />
                                  );
                                })}
                              </div>
                            </div>

                            {/* Orientation switcher for 2- and 3-gang sockets */}
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-medium text-[#9e9c95]">
                                2–3 розетки
                              </span>
                              <div className="grid grid-cols-2 border border-white/10 bg-[#111412] p-0.5">
                                <button
                                  type="button"
                                  onClick={() => onChangeElectricalOrientation('horizontal')}
                                  className={`px-2 py-0.5 text-[9.5px] font-medium transition-colors ${
                                    electricalOrientation === 'horizontal'
                                      ? 'bg-[#2a312c] text-[#f0efec]'
                                      : 'text-[#969a95] hover:text-[#dfddd6]'
                                  }`}
                                >
                                  Гориз.
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onChangeElectricalOrientation('vertical')}
                                  className={`px-2 py-0.5 text-[9.5px] font-medium transition-colors ${
                                    electricalOrientation === 'vertical'
                                      ? 'bg-[#2e291c] text-[#f5dfb1]'
                                      : 'text-[#969a95] hover:text-[#dfddd6]'
                                  }`}
                                >
                                  Вертик.
                                </button>
                              </div>
                            </div>

                            {/* Draggable fixture cards */}
                            <div className="grid grid-cols-2 gap-1">
                              {ELECTRICAL_CATALOG.map((item) => {
                                const isActivePlace = electricalPlaceKind === item.kind;
                                const isVert =
                                  supportsVerticalOrientation(item.kind) &&
                                  electricalOrientation === 'vertical';
                                const isDarkFace =
                                  electricalDefaultColor.toLowerCase() === '#1e2022' ||
                                  electricalDefaultColor.toLowerCase() === '#494c50' ||
                                  electricalDefaultColor.toLowerCase() === '#7c5d49';
                                const strokeCol = isDarkFace
                                  ? 'rgba(255,255,255,0.45)'
                                  : 'rgba(20,22,24,0.65)';
                                const pinCol = isDarkFace ? '#0a0b0c' : '#181a1c';
                                const dimSubtitle = isVert
                                  ? `${item.gangs} поста · 8.4×${(item.widthM * 100).toFixed(1)} см`
                                  : item.subtitle;

                                return (
                                  <button
                                    key={item.kind}
                                    type="button"
                                    onPointerDown={(e) => {
                                      if (e.button !== 0 && e.pointerType === 'mouse') return;
                                      e.preventDefault();
                                      onStartElectricalDrag(item.kind, e.clientX, e.clientY);
                                    }}
                                    className={`group flex cursor-grab touch-none items-center gap-2 border px-2 py-1.5 text-left transition-colors select-none active:cursor-grabbing ${
                                      isActivePlace
                                        ? 'border-[#e8c170] bg-[#2a261b] text-[#faf5e6]'
                                        : 'border-white/10 bg-[#1c201e] text-[#d8d6cf] hover:border-[#d8b878]/55 hover:bg-[#232622]'
                                    }`}
                                  >
                                    <div className="flex h-8 w-10 shrink-0 items-center justify-center">
                                      {item.category === 'socket' ? (
                                        isVert ? (
                                          <svg
                                            viewBox={`0 0 20 ${item.gangs === 3 ? 44 : 32}`}
                                            className="h-7 max-w-full"
                                          >
                                            <rect
                                              x="1"
                                              y="1"
                                              width="18"
                                              height={(item.gangs === 3 ? 44 : 32) - 2}
                                              rx="1.5"
                                              fill={electricalDefaultColor}
                                              stroke={strokeCol}
                                              strokeWidth="1.2"
                                            />
                                            {Array.from({ length: item.gangs }).map((_, idx) => {
                                              const cy = 10 + idx * 12;
                                              return (
                                                <g key={idx}>
                                                  <circle
                                                    cx="10"
                                                    cy={cy}
                                                    r="4.8"
                                                    fill="none"
                                                    stroke={strokeCol}
                                                    strokeWidth="1"
                                                  />
                                                  <circle cx="8.1" cy={cy} r="1.1" fill={pinCol} />
                                                  <circle cx="11.9" cy={cy} r="1.1" fill={pinCol} />
                                                </g>
                                              );
                                            })}
                                          </svg>
                                        ) : (
                                          <svg
                                            viewBox={`0 0 ${item.gangs === 3 ? 44 : item.gangs === 2 ? 32 : 20} 20`}
                                            className="h-5 max-w-full"
                                          >
                                            <rect
                                              x="1"
                                              y="1"
                                              width={(item.gangs === 3 ? 44 : item.gangs === 2 ? 32 : 20) - 2}
                                              height="18"
                                              rx="1.5"
                                              fill={electricalDefaultColor}
                                              stroke={strokeCol}
                                              strokeWidth="1.2"
                                            />
                                            {Array.from({ length: item.gangs }).map((_, idx) => {
                                              const cx = 10 + idx * 12;
                                              return (
                                                <g key={idx}>
                                                  <circle
                                                    cx={cx}
                                                    cy="10"
                                                    r="4.8"
                                                    fill="none"
                                                    stroke={strokeCol}
                                                    strokeWidth="1"
                                                  />
                                                  <circle cx={cx - 1.9} cy="10" r="1.1" fill={pinCol} />
                                                  <circle cx={cx + 1.9} cy="10" r="1.1" fill={pinCol} />
                                                </g>
                                              );
                                            })}
                                          </svg>
                                        )
                                      ) : (
                                        <svg viewBox="0 0 20 20" className="h-5 w-5">
                                          <rect
                                            x="1"
                                            y="1"
                                            width="18"
                                            height="18"
                                            rx="1.5"
                                            fill={electricalDefaultColor}
                                            stroke={strokeCol}
                                            strokeWidth="1.2"
                                          />
                                          {item.kind === 'switch_1' ? (
                                            <rect
                                              x="4.5"
                                              y="4.5"
                                              width="11"
                                              height="11"
                                              rx="0.8"
                                              fill="none"
                                              stroke={strokeCol}
                                              strokeWidth="1.1"
                                            />
                                          ) : (
                                            <>
                                              <rect
                                                x="4.2"
                                                y="4.5"
                                                width="5.2"
                                                height="11"
                                                rx="0.6"
                                                fill="none"
                                                stroke={strokeCol}
                                                strokeWidth="1"
                                              />
                                              <rect
                                                x="10.6"
                                                y="4.5"
                                                width="5.2"
                                                height="11"
                                                rx="0.6"
                                                fill="none"
                                                stroke={strokeCol}
                                                strokeWidth="1"
                                              />
                                            </>
                                          )}
                                        </svg>
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-[10.5px] leading-tight font-semibold">
                                        {item.shortLabel}
                                      </div>
                                      <div className="truncate text-[8.5px] leading-tight text-[#8f948f]">
                                        {dimSubtitle}
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>

                            <p className="mt-1.5 text-[9.5px] leading-snug text-[#99a39c]">
                              Перетяните на стену — появится рулетка от центра. Двойной клик по
                              розетке или выключателю меняет цвет и отступы.
                            </p>

                            {electricalItemsCount > 0 && (
                              <button
                                type="button"
                                onClick={onClearAllElectricalItems}
                                className="mt-1.5 flex w-full items-center justify-center gap-1.5 border border-white/10 bg-[#1a1d1c] px-2 py-1 text-[10px] font-medium text-[#c5bbb7] transition-colors hover:border-[#c97e7e]/50 hover:bg-[#2a1d1d] hover:text-[#f2c8c8]"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Удалить всю электрику ({electricalItemsCount})</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </section>

                    {/* Group 2: Base Surfaces (Walls, Floor, Ceiling — Clean Collapsible Accordions) */}
                    <section aria-label="Базовые поверхности" className="flex flex-col gap-1.5">
                      <div className="px-0.5 text-[10.5px] font-medium text-[#9c9a93]">
                        Базовые поверхности
                      </div>

                      <div className="divide-y divide-white/8 border border-white/10 bg-[#181b1a]">
                        {/* Accordion 1: Base Wall Finishes (10) */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSurfaceSection((cur) => (cur === 'walls' ? null : 'walls'))
                            }
                            aria-expanded={openSurfaceSection === 'walls'}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-5 w-5 shrink-0 border border-white/20"
                                style={{ backgroundColor: activeWallOption.swatchHex }}
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] leading-tight font-medium text-[#eceae3]">
                                  Стены
                                </div>
                                <div className="truncate text-[9.5px] leading-tight text-[#8f9992]">
                                  {wallSummaryLabel} · {editingWallOption.code}
                                </div>
                              </div>
                            </div>
                            {openSurfaceSection === 'walls' ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8f9490]" />
                            )}
                          </button>

                          {openSurfaceSection === 'walls' && (
                            <div className="border-t border-white/8 bg-[#141715] p-2">
                              {/* Per-Room Wall Zone Switcher */}
                              <div className="mb-1.5 grid grid-cols-2 border border-white/10 bg-[#111412] p-0.5">
                                <button
                                  type="button"
                                  onClick={() => onChangeWallZoneTab('main')}
                                  className={`flex items-center justify-center gap-1.5 px-2 py-1 text-[10.5px] font-medium transition-colors ${
                                    wallZoneTab === 'main'
                                      ? 'bg-[#2a312c] text-[#f0efec]'
                                      : 'text-[#9a9890] hover:text-[#dfddd6]'
                                  }`}
                                >
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 border border-white/25"
                                    style={{ backgroundColor: activeWallOption.swatchHex }}
                                  />
                                  <span className="truncate">Гостиная / Кухня</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onChangeWallZoneTab('bedroom')}
                                  className={`flex items-center justify-center gap-1.5 px-2 py-1 text-[10.5px] font-medium transition-colors ${
                                    wallZoneTab === 'bedroom'
                                      ? 'bg-[#2a312c] text-[#f0efec]'
                                      : 'text-[#9a9890] hover:text-[#dfddd6]'
                                  }`}
                                >
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 border border-white/25"
                                    style={{ backgroundColor: activeBedroomWallOption.swatchHex }}
                                  />
                                  <span className="truncate">Спальня</span>
                                </button>
                              </div>

                              {/* Quick sync option when editing Bedroom walls */}
                              {wallZoneTab === 'bedroom' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateDesign({
                                      bedroomWallFinish:
                                        designConfig.bedroomWallFinish === 'same'
                                          ? activeBedroomWallOption.id
                                          : 'same',
                                    })
                                  }
                                  className={`mb-1.5 flex w-full items-center justify-between border px-2 py-1 text-[10px] transition-colors ${
                                    designConfig.bedroomWallFinish === 'same'
                                      ? 'border-[#7a9181]/70 bg-[#1e2621] text-[#d5e3d8]'
                                      : 'border-white/10 bg-[#1a1d1c] text-[#a3a19a] hover:border-white/20 hover:text-[#e5e3dc]'
                                  }`}
                                >
                                  <span>Как в гостиной ({activeWallOption.shortLabel})</span>
                                  {designConfig.bedroomWallFinish === 'same' && (
                                    <Check className="h-3 w-3 shrink-0 text-[#9cb8a4]" />
                                  )}
                                </button>
                              )}

                              <div
                                className="grid grid-cols-2 gap-1"
                                role="radiogroup"
                                aria-label={
                                  wallZoneTab === 'main'
                                    ? 'Отделка стен гостиной и кухни'
                                    : 'Отделка стен спальни'
                                }
                              >
                                {WALL_FINISHES.map((opt) => {
                                  const isActive =
                                    wallZoneTab === 'main'
                                      ? designConfig.wallFinish === opt.id
                                      : resolvedBedroomWallId === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      role="radio"
                                      aria-checked={isActive}
                                      onClick={() =>
                                        wallZoneTab === 'main'
                                          ? onUpdateDesign({ wallFinish: opt.id })
                                          : onUpdateDesign({ bedroomWallFinish: opt.id })
                                      }
                                      className={`flex items-center gap-2 border px-1.5 py-1.5 text-left transition-colors ${
                                        isActive
                                          ? 'border-[#7a9181] bg-[#222a24]'
                                          : 'border-white/8 bg-[#1d201f] hover:border-white/20 hover:bg-[#242826]'
                                      }`}
                                    >
                                      <div
                                        className="relative h-6 w-6 shrink-0 overflow-hidden border border-white/18"
                                        style={
                                          opt.finishType === 'limewash' && opt.accentHex
                                            ? {
                                                background: `linear-gradient(135deg, ${opt.swatchHex} 0%, ${opt.accentHex} 55%, ${opt.swatchHex} 100%)`,
                                              }
                                            : { backgroundColor: opt.swatchHex }
                                        }
                                      >
                                        {opt.finishType === 'accent' && opt.accentHex && (
                                          <span
                                            className="absolute inset-y-0 right-0 w-1/2"
                                            style={{ backgroundColor: opt.accentHex }}
                                          />
                                        )}
                                        {opt.finishType === 'molding' && (
                                          <span className="absolute inset-[3px] border border-[#8e887d]/70" />
                                        )}
                                      </div>

                                      <div className="min-w-0 flex-1">
                                        <div
                                          className={`truncate text-[10.5px] leading-tight font-medium ${
                                            isActive ? 'text-[#f0efec]' : 'text-[#d4d2cb]'
                                          }`}
                                        >
                                          {opt.label}
                                        </div>
                                        <div className="font-mono-nums truncate text-[9.5px] text-[#8f8d86]">
                                          {opt.code}
                                        </div>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>

                              <p className="mt-1.5 text-[10px] leading-snug text-[#9ea6a0]">
                                {editingWallOption.note}
                              </p>
                            </div>
                          )}
                        </div>

                        {/* Accordion 2: Floor Finish (5) */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSurfaceSection((cur) => (cur === 'floor' ? null : 'floor'))
                            }
                            aria-expanded={openSurfaceSection === 'floor'}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-5 w-5 shrink-0 border border-white/20"
                                style={{ backgroundColor: activeFinishOption.swatchColor }}
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] leading-tight font-medium text-[#eceae3]">
                                  Пол
                                </div>
                                <div className="truncate text-[9.5px] leading-tight text-[#8f9992]">
                                  {activeFinishOption.label}
                                </div>
                              </div>
                            </div>
                            {openSurfaceSection === 'floor' ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8f9490]" />
                            )}
                          </button>

                          {openSurfaceSection === 'floor' && (
                            <div
                              className="flex flex-col gap-1 border-t border-white/8 bg-[#141715] p-2"
                              role="radiogroup"
                              aria-label="Покрытие пола"
                            >
                              {FLOOR_FINISHES.map((opt, idx) => {
                                const isActive = floorFinish === opt.id;
                                const isDisabled = !opt.ready;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={isActive}
                                    disabled={isDisabled}
                                    onClick={() => onChangeFloorFinish(opt.id)}
                                    className={`group flex w-full items-center gap-2.5 border px-2 py-1.5 text-left transition-colors ${
                                      isActive
                                        ? 'border-[#7a9181] bg-[#222a24]'
                                        : isDisabled
                                          ? 'cursor-not-allowed border-white/5 bg-[#1b1d1c]/70 opacity-55'
                                          : 'border-white/8 bg-[#1d201f] hover:border-white/20 hover:bg-[#242826]'
                                    }`}
                                  >
                                    <div
                                      className="relative h-7 w-7 shrink-0 overflow-hidden border border-white/15"
                                      style={{ backgroundColor: opt.swatchColor }}
                                    >
                                      {opt.swatchSrc ? (
                                        <>
                                          <img
                                            src={opt.swatchSrc}
                                            alt={opt.label}
                                            referrerPolicy="no-referrer"
                                            className="h-full w-full object-cover grayscale-[0.55] contrast-[0.95] brightness-[1.06]"
                                          />
                                          <div
                                            className="pointer-events-none absolute inset-0 opacity-85 mix-blend-color"
                                            style={{ backgroundColor: opt.swatchColor }}
                                          />
                                        </>
                                      ) : (
                                        <div className="font-mono-nums flex h-full w-full items-center justify-center text-[10px] text-white/50">
                                          {idx < 2 ? `${idx + 1}` : '0'}
                                        </div>
                                      )}
                                    </div>

                                    <div className="min-w-0 flex-1">
                                      <div
                                        className={`truncate text-[10.5px] leading-tight font-medium ${
                                          isActive ? 'text-[#f0efec]' : 'text-[#d4d2cb]'
                                        }`}
                                      >
                                        {opt.label}
                                      </div>
                                      <div className="mt-0.5 truncate text-[9.5px] leading-tight text-[#96948d]">
                                        {opt.subtitle}
                                      </div>
                                    </div>

                                    {isActive && (
                                      <Check className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Accordion 3: Stretch Ceiling (3) */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSurfaceSection((cur) => (cur === 'ceiling' ? null : 'ceiling'))
                            }
                            aria-expanded={openSurfaceSection === 'ceiling'}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center border border-white/15 bg-[#1e2321] text-[#9eb0a3]">
                                <Lamp className="h-3 w-3" />
                              </span>
                              <div className="min-w-0">
                                <div className="text-[11px] leading-tight font-medium text-[#eceae3]">
                                  Натяжной потолок
                                </div>
                                <div className="truncate text-[9.5px] leading-tight text-[#8f9992]">
                                  {activeCeilingOption.label} · {activeCeilingOption.subtitle}
                                </div>
                              </div>
                            </div>
                            {openSurfaceSection === 'ceiling' ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8f9490]" />
                            )}
                          </button>

                          {openSurfaceSection === 'ceiling' && (
                            <div
                              className="grid grid-cols-3 gap-1 border-t border-white/8 bg-[#141715] p-2"
                              role="radiogroup"
                              aria-label="Сценарий натяжного потолка"
                            >
                              {CEILING_STYLES.map((opt) => {
                                const isActive = designConfig.ceilingStyle === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={isActive}
                                    onClick={() => onUpdateDesign({ ceilingStyle: opt.id })}
                                    className={`flex flex-col border px-1.5 py-1.5 text-left transition-colors ${
                                      isActive
                                        ? 'border-[#7a9181] bg-[#222a24]'
                                        : 'border-white/8 bg-[#1d201f] hover:border-white/20 hover:bg-[#242826]'
                                    }`}
                                  >
                                    <span
                                      className={`text-[10.5px] leading-tight font-medium ${
                                        isActive ? 'text-[#f0efec]' : 'text-[#d4d2cb]'
                                      }`}
                                    >
                                      {opt.label}
                                    </span>
                                    <span className="mt-0.5 text-[9px] leading-tight text-[#8f8d86]">
                                      {opt.subtitle}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </section>
                  </div>
                ) : isCustomApartment ? (
                  <div className="flex flex-col gap-3">
                    {/* Custom Catalog & 3D Generation Launcher */}
                    <section aria-label="Свой каталог предметов">
                      <button
                        type="button"
                        onClick={() => onOpenCatalogModal()}
                        className="flex w-full items-center justify-between gap-2 border border-[#7a9181]/45 bg-[#1c2620] px-2.5 py-2 text-left transition-colors hover:border-[#8fa896] hover:bg-[#243229]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#e6f0e9]">
                            <Plus className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            <span className="truncate">Свой каталог и 3D-генерация</span>
                          </div>
                          <div className="truncate text-[9.5px] text-[#9eb0a3]">
                            Фото + размеры → GLB (сервер) или Gemini
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {customPendingCount > 0 && (
                            <span className="font-mono-nums border border-[#c4a163]/50 bg-[#2d2619] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#ecd099]">
                              +{customPendingCount}
                            </span>
                          )}
                          {customSyncedCount > 0 && (
                            <span className="font-mono-nums border border-[#7a9181]/45 bg-[#223227] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#b3d4bd]">
                              {customSyncedCount}
                            </span>
                          )}
                        </div>
                      </button>
                    </section>

                    {/* Quick 1-Click Furniture Placement Picker */}
                    <section aria-label="Добавить мебель на план">
                      <h2 className="mb-1.5 text-[10px] font-semibold tracking-wide text-[#b5b3ac] uppercase">
                        Добавить мебель в комнату
                      </h2>
                      {(() => {
                        const availableCats = EDITABLE_TYPE_ORDER.filter(
                          (typeKey) =>
                            getVariantsForType(typeKey, {
                              standaloneOnly: true,
                              preferCustomOnly: true,
                            }).length > 0
                        );
                        const activeCat = availableCats.includes(customFurnitureCat)
                          ? customFurnitureCat
                          : (availableCats[0] ?? customFurnitureCat);
                        const activeVariants = getVariantsForType(activeCat, {
                          standaloneOnly: true,
                          preferCustomOnly: true,
                        });
                        return (
                          <>
                            <div className="mb-2 flex flex-wrap gap-1">
                              {availableCats.map((typeKey) => {
                                const info = EDITABLE_TYPE_META[typeKey];
                                const isSel = activeCat === typeKey;
                                return (
                                  <button
                                    key={typeKey}
                                    type="button"
                                    onClick={() => setCustomFurnitureCat(typeKey)}
                                    className={`border px-1.5 py-1 text-[10px] font-medium transition-colors ${
                                      isSel
                                        ? 'border-[#7a9181] bg-[#232d26] text-white'
                                        : 'border-white/8 bg-[#1b1e1d] text-[#b9b7b0] hover:border-white/20 hover:text-white'
                                    }`}
                                  >
                                    {info.shortLabel}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              {activeVariants.map((variant) => {
                          const thumb = getVariantThumbnail(variant, variant.id);
                          return (
                            <button
                              key={variant.id}
                              type="button"
                              onClick={() => onPlaceVariantInScene(variant)}
                              className="group overflow-hidden border border-white/10 bg-[#1a1e1c] text-left transition-colors hover:border-[#7a9181] hover:bg-[#222c25]"
                              title={`Поставить «${variant.label}» перед камерой`}
                            >
                              <div className="relative h-14 w-full overflow-hidden border-b border-white/8 bg-[#141715]">
                                {thumb && (
                                  <img
                                    src={thumb}
                                    alt={variant.label}
                                    className="h-full w-full object-cover"
                                  />
                                )}
                                <span className="absolute right-1 bottom-1 border border-white/15 bg-[#171918]/90 px-1 py-0.5 text-[8.5px] font-medium text-[#cfe2d4] opacity-90 group-hover:bg-[#7a9181] group-hover:text-[#111412]">
                                  + В комнату
                                </span>
                              </div>
                              <div className="px-1.5 py-1">
                                <div className="truncate text-[10px] font-medium text-[#e7e5de]">
                                  {variant.label}
                                </div>
                                {variant.subtitle && (
                                  <div className="truncate text-[9px] text-[#8f928d]">
                                    {variant.subtitle}
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                            </div>
                          </>
                        );
                      })()}
                    </section>

                    {/* Placed Furniture List */}
                    {placedEntries.length > 0 && (
                      <section
                        aria-label="Установленная мебель"
                        className="border border-white/10 bg-[#141715] p-2"
                      >
                        <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold tracking-wide text-[#9db0a2] uppercase">
                          <span>На этом плане ({placedEntries.length})</span>
                          <button
                            type="button"
                            onClick={() => onResetObjects(placedEntries.map(([id]) => id))}
                            className="text-[9.5px] font-normal text-[#c8a3a3] normal-case hover:text-white"
                          >
                            Очистить
                          </button>
                        </div>
                        <div className="max-h-40 space-y-1 overflow-y-auto">
                          {placedEntries.map(([id, edit]) => {
                            const spec = getVariantById(edit.variant);
                            return (
                              <div
                                key={id}
                                className="flex items-center justify-between gap-2 border border-white/8 bg-[#1a1e1c] px-2 py-1"
                              >
                                <span className="truncate text-[10.5px] text-[#e5e3dc]">
                                  {spec?.label ?? getEditableLabel(id)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onResetObjects([id])}
                                  className="shrink-0 p-0.5 text-[#a69090] hover:text-[#f0c0c0]"
                                  title="Удалить предмет"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    <p className="border-t border-white/8 pt-2 text-[10px] leading-snug text-[#8f8d86]">
                      Двойной клик по предмету в 3D — переместить, повернуть, заменить или удалить.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {/* Quick Bulk Furniture Staging Actions */}
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={handleStageAllFurniture}
                        className="border border-[#7a9181]/45 bg-[#202822] px-2 py-1.5 text-[10.5px] font-medium text-[#d6e4da] transition-colors hover:bg-[#29342c] hover:text-white"
                      >
                        Обставить по плану
                      </button>
                      <button
                        type="button"
                        onClick={handleClearFurniture}
                        disabled={!isFurnished}
                        className="border border-white/10 bg-[#1d201f] px-2 py-1.5 text-[10.5px] font-medium text-[#b5b3ac] transition-colors hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        Убрать мебель
                      </button>
                    </div>

                    {/* Custom Catalog & Sync Launcher */}
                    <section aria-label="Свой каталог предметов">
                      <button
                        type="button"
                        onClick={() => onOpenCatalogModal()}
                        className="flex w-full items-center justify-between gap-2 border border-[#7a9181]/45 bg-[#1c2620] px-2.5 py-2 text-left transition-colors hover:border-[#8fa896] hover:bg-[#243229]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#e6f0e9]">
                            <Plus className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            <span className="truncate">Свой каталог и 3D-генерация</span>
                          </div>
                          <div className="truncate text-[9.5px] text-[#9eb0a3]">
                            Фото + размеры → GLB (сервер) или Gemini
                          </div>
                        </div>
                        {(customPendingCount > 0 || customSyncedCount > 0) && (
                          <div className="font-mono-nums flex shrink-0 items-center gap-1.5 text-[10px]">
                            {customPendingCount > 0 && (
                              <span className="text-[#ecd099]">+{customPendingCount}</span>
                            )}
                            {customSyncedCount > 0 && (
                              <span className="text-[#b3d4bd]">{customSyncedCount}</span>
                            )}
                          </div>
                        )}
                      </button>
                    </section>

                    {/* Collapsible Room Furniture Accordions (Шторки по комнатам) */}
                    <section aria-label="Комплекты по комнатам" className="flex flex-col gap-1.5">
                      <div className="px-0.5 text-[10.5px] font-medium text-[#9c9a93]">
                        Комплекты по комнатам
                      </div>

                      <div className="divide-y divide-white/8 border border-white/10 bg-[#181b1a]">
                        {/* Room 1: Living Room (TV Zone + Sofa) */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenFurnitureZone((cur) => (cur === 'living' ? null : 'living'))
                            }
                            aria-expanded={openFurnitureZone === 'living'}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="flex h-5 w-5 shrink-0 overflow-hidden border border-white/20">
                                <span
                                  className="h-full flex-1"
                                  style={{ backgroundColor: activeTvOption.swatchHex }}
                                />
                                <span
                                  className="h-full flex-1"
                                  style={{ backgroundColor: activeSofaOption.swatchHex }}
                                />
                              </span>
                              <div className="min-w-0">
                                <div className="text-[11px] leading-tight font-medium text-[#eceae3]">
                                  Гостиная · ТВ и диван
                                </div>
                                <div className="truncate text-[9.5px] leading-tight text-[#8f9992]">
                                  {livingSummary}
                                </div>
                              </div>
                            </div>
                            {openFurnitureZone === 'living' ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8f9490]" />
                            )}
                          </button>

                          {openFurnitureZone === 'living' && (
                            <div className="flex flex-col gap-2.5 border-t border-white/8 bg-[#141715] p-2">
                              <div>
                                <div className="mb-1 text-[10px] font-medium text-[#9e9c95]">
                                  ТВ-зона и консоль
                                </div>
                                <div className="grid grid-cols-2 gap-1">
                                  {TV_ZONE_STYLES.map((opt) => {
                                    const isActive = designConfig.tvZone === opt.id;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => onUpdateDesign({ tvZone: opt.id })}
                                        className={`flex items-center gap-2 border px-2 py-1.5 text-left transition-colors ${
                                          isActive
                                            ? 'border-[#7a9181] bg-[#222a24]'
                                            : 'border-white/8 bg-[#1d201f] hover:border-white/20 hover:bg-[#242826]'
                                        }`}
                                      >
                                        <span
                                          className="h-3.5 w-3.5 shrink-0 border border-white/20"
                                          style={{ backgroundColor: opt.swatchHex }}
                                        />
                                        <span
                                          className={`truncate text-[10.5px] font-medium ${
                                            isActive ? 'text-[#f0efec]' : 'text-[#d4d2cb]'
                                          }`}
                                        >
                                          {opt.label}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div>
                                <div className="mb-1 text-[10px] font-medium text-[#9e9c95]">
                                  Диван 306×172 и столик
                                </div>
                                <div className="grid grid-cols-2 gap-1">
                                  {SOFA_STYLES.map((opt) => {
                                    const isActive = designConfig.sofa === opt.id;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => onUpdateDesign({ sofa: opt.id })}
                                        className={`flex items-center gap-2 border px-2 py-1.5 text-left transition-colors ${
                                          isActive
                                            ? 'border-[#7a9181] bg-[#222a24]'
                                            : 'border-white/8 bg-[#1d201f] hover:border-white/20 hover:bg-[#242826]'
                                        }`}
                                      >
                                        <span
                                          className="h-3.5 w-3.5 shrink-0 border border-white/20"
                                          style={{ backgroundColor: opt.swatchHex }}
                                        />
                                        <span
                                          className={`truncate text-[10.5px] font-medium ${
                                            isActive ? 'text-[#f0efec]' : 'text-[#d4d2cb]'
                                          }`}
                                        >
                                          {opt.label}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Room 2: Kitchen & Dining */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenFurnitureZone((cur) => (cur === 'kitchen' ? null : 'kitchen'))
                            }
                            aria-expanded={openFurnitureZone === 'kitchen'}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-5 w-5 shrink-0 border border-white/20"
                                style={{ backgroundColor: activeKitchenOption.swatchHex }}
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] leading-tight font-medium text-[#eceae3]">
                                  Кухня и стол Ø86
                                </div>
                                <div className="truncate text-[9.5px] leading-tight text-[#8f9992]">
                                  {designConfig.kitchen === 'none'
                                    ? 'Не выбрано'
                                    : activeKitchenOption.label}
                                </div>
                              </div>
                            </div>
                            {openFurnitureZone === 'kitchen' ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8f9490]" />
                            )}
                          </button>

                          {openFurnitureZone === 'kitchen' && (
                            <div className="grid grid-cols-2 gap-1 border-t border-white/8 bg-[#141715] p-2">
                              {KITCHEN_STYLES.map((opt) => {
                                const isActive = designConfig.kitchen === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => onUpdateDesign({ kitchen: opt.id })}
                                    className={`flex items-center gap-2 border px-2 py-1.5 text-left transition-colors ${
                                      isActive
                                        ? 'border-[#7a9181] bg-[#222a24]'
                                        : 'border-white/8 bg-[#1d201f] hover:border-white/20 hover:bg-[#242826]'
                                    }`}
                                  >
                                    <span
                                      className="h-3.5 w-3.5 shrink-0 border border-white/20"
                                      style={{ backgroundColor: opt.swatchHex }}
                                    />
                                    <span
                                      className={`truncate text-[10.5px] font-medium ${
                                        isActive ? 'text-[#f0efec]' : 'text-[#d4d2cb]'
                                      }`}
                                    >
                                      {opt.label}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Room 3: Bedroom & Walk-in Closet */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenFurnitureZone((cur) => (cur === 'bedroom' ? null : 'bedroom'))
                            }
                            aria-expanded={openFurnitureZone === 'bedroom'}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-5 w-5 shrink-0 border border-white/20"
                                style={{ backgroundColor: activeBedroomOption.swatchHex }}
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] leading-tight font-medium text-[#eceae3]">
                                  Спальня и гардеробная
                                </div>
                                <div className="truncate text-[9.5px] leading-tight text-[#8f9992]">
                                  {designConfig.bedroom === 'none'
                                    ? 'Не выбрано'
                                    : activeBedroomOption.label}
                                </div>
                              </div>
                            </div>
                            {openFurnitureZone === 'bedroom' ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8f9490]" />
                            )}
                          </button>

                          {openFurnitureZone === 'bedroom' && (
                            <div className="grid grid-cols-2 gap-1 border-t border-white/8 bg-[#141715] p-2">
                              {BEDROOM_STYLES.map((opt) => {
                                const isActive = designConfig.bedroom === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => onUpdateDesign({ bedroom: opt.id })}
                                    className={`flex items-center gap-2 border px-2 py-1.5 text-left transition-colors ${
                                      isActive
                                        ? 'border-[#7a9181] bg-[#222a24]'
                                        : 'border-white/8 bg-[#1d201f] hover:border-white/20 hover:bg-[#242826]'
                                    }`}
                                  >
                                    <span
                                      className="h-3.5 w-3.5 shrink-0 border border-white/20"
                                      style={{ backgroundColor: opt.swatchHex }}
                                    />
                                    <span
                                      className={`truncate text-[10.5px] font-medium ${
                                        isActive ? 'text-[#f0efec]' : 'text-[#d4d2cb]'
                                      }`}
                                    >
                                      {opt.label}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Room 4: Entry & Floor-to-Ceiling Curtains */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenFurnitureZone((cur) => (cur === 'extras' ? null : 'extras'))
                            }
                            aria-expanded={openFurnitureZone === 'extras'}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] leading-tight font-medium text-[#eceae3]">
                                Прихожая и шторы
                              </div>
                              <div className="truncate text-[9.5px] leading-tight text-[#8f9992]">
                                {extrasSummary}
                              </div>
                            </div>
                            {openFurnitureZone === 'extras' ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8f9490]" />
                            )}
                          </button>

                          {openFurnitureZone === 'extras' && (
                            <div className="flex flex-col gap-1 border-t border-white/8 bg-[#141715] p-2">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={designConfig.entryFurniture}
                                onClick={() =>
                                  onUpdateDesign({ entryFurniture: !designConfig.entryFurniture })
                                }
                                className={`flex items-center justify-between gap-2 border px-2.5 py-2 text-left transition-colors ${
                                  designConfig.entryFurniture
                                    ? 'border-[#7a9181] bg-[#222a24]'
                                    : 'border-white/8 bg-[#1d201f] hover:border-white/20'
                                }`}
                              >
                                <div>
                                  <div className="text-[11px] font-medium text-[#e9e7e0]">
                                    Прихожая (шкаф, зеркало, пуф)
                                  </div>
                                  <div className="text-[9.5px] text-[#96948d]">
                                    Шкаф 60 см, консоль 70 см и зеркало с подсветкой
                                  </div>
                                </div>
                                <span
                                  className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                                    designConfig.entryFurniture
                                      ? 'border-[#7a9181] bg-[#7a9181] text-[#111412]'
                                      : 'border-white/25 bg-transparent'
                                  }`}
                                >
                                  {designConfig.entryFurniture && <Check className="h-3 w-3" />}
                                </span>
                              </button>

                              <button
                                type="button"
                                role="switch"
                                aria-checked={designConfig.curtains}
                                onClick={() => onUpdateDesign({ curtains: !designConfig.curtains })}
                                className={`flex items-center justify-between gap-2 border px-2.5 py-2 text-left transition-colors ${
                                  designConfig.curtains
                                    ? 'border-[#7a9181] bg-[#222a24]'
                                    : 'border-white/8 bg-[#1d201f] hover:border-white/20'
                                }`}
                              >
                                <div>
                                  <div className="text-[11px] font-medium text-[#e9e7e0]">
                                    Шторы и тюль в пол
                                  </div>
                                  <div className="text-[9.5px] text-[#96948d]">
                                    Скрытый карниз натяжного потолка
                                  </div>
                                </div>
                                <span
                                  className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                                    designConfig.curtains
                                      ? 'border-[#7a9181] bg-[#7a9181] text-[#111412]'
                                      : 'border-white/25 bg-transparent'
                                  }`}
                                >
                                  {designConfig.curtains && <Check className="h-3 w-3" />}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </section>

                    {/* All Editable Objects Grouped by Type with Inline Mini-Photo Replacement */}
                    <section
                      aria-label="Редактируемые предметы по типам"
                      className="border border-white/10 bg-[#191d1b]"
                    >
                      <button
                        type="button"
                        onClick={() => setCatalogGroupsOpen((v) => !v)}
                        aria-expanded={catalogGroupsOpen}
                        className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-[#212724]"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#e9e7e0]">
                            <RefreshCw className="h-3.5 w-3.5 text-[#9cb8a4]" />
                            <span>Предметы по типам ({ALL_EDITABLE_IDS.length})</span>
                          </div>
                          <div className="text-[9.5px] text-[#96948d]">
                            Группировка и замена с мини-фото по типу предмета
                          </div>
                        </div>
                        {catalogGroupsOpen ? (
                          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                        )}
                      </button>

                      {catalogGroupsOpen && (
                        <div className="divide-y divide-white/8 border-t border-white/10 bg-[#141715]">
                          {groupEditableIdsByType(ALL_EDITABLE_IDS).map((grp) => {
                            const isOpen = openTypeGroup === grp.type;
                            const replacedInGroup = grp.ids.filter((id) =>
                              Boolean(objectEdits[id]?.variant)
                            ).length;

                            return (
                              <div key={grp.type}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenTypeGroup((cur) => (cur === grp.type ? null : grp.type))
                                  }
                                  className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-[#1e2320]"
                                >
                                  <span className="truncate text-[10.5px] font-semibold text-[#d9ddd9]">
                                    {grp.info.label}
                                  </span>
                                  <span className="flex shrink-0 items-center gap-1.5">
                                    {replacedInGroup > 0 && (
                                      <span className="font-mono-nums bg-[#243228] px-1 py-0.5 text-[9px] font-semibold text-[#a5c6af]">
                                        {replacedInGroup} зам.
                                      </span>
                                    )}
                                    <span className="font-mono-nums text-[9.5px] text-[#838b85]">
                                      {grp.ids.length}
                                    </span>
                                    {isOpen ? (
                                      <ChevronUp className="h-3 w-3 text-[#9cb8a4]" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3 text-[#7f8781]" />
                                    )}
                                  </span>
                                </button>

                                {isOpen && (
                                  <div className="space-y-1 bg-[#121514] px-2 py-1.5">
                                    {grp.ids.map((id) => {
                                      const edit = objectEdits[id];
                                      const activeVar = getVariantById(edit?.variant);
                                      const isInScene = isEditableObjectEnabledInDesign(
                                        id,
                                        designConfig
                                      );
                                        const isItemExpanded = activeCatalogItemId === id;
                                        const itemVariants = isItemExpanded
                                          ? getVariantsForType(grp.type, {
                                              preferCustomOnly: true,
                                              objectId: id,
                                            })
                                          : [];
                                        const activeThumb = activeVar
                                          ? getVariantThumbnail(activeVar, id)
                                          : '';

                                        return (
                                          <div
                                            key={id}
                                            className="border border-white/8 bg-[#191d1b]"
                                          >
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setActiveCatalogItemId((cur) =>
                                                  cur === id ? null : id
                                                )
                                              }
                                              className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left transition-colors hover:bg-[#212724]"
                                            >
                                              <div className="flex min-w-0 items-center gap-2">
                                                {activeThumb ? (
                                                  <img
                                                    src={activeThumb}
                                                    alt={activeVar?.label ?? ''}
                                                    className="h-6 w-8 shrink-0 border border-white/15 object-cover"
                                                  />
                                                ) : (
                                                  <span className="flex h-6 w-8 shrink-0 items-center justify-center border border-white/10 bg-[#202422] text-[8.5px] text-[#838a85]">
                                                    База
                                                  </span>
                                                )}
                                                <div className="min-w-0">
                                                  <div className="truncate text-[10.5px] leading-tight font-medium text-[#e9e7e0]">
                                                    {getEditableLabel(id)}
                                                  </div>
                                                  <div className="truncate text-[9px] leading-tight text-[#8f9d93]">
                                                    {edit?.deleted
                                                      ? 'Удалён (нажмите вариант, чтобы вернуть)'
                                                      : !isInScene
                                                        ? 'Скрыт (включится при замене)'
                                                        : activeVar
                                                          ? activeVar.label
                                                          : 'Оригинал'}
                                                  </div>
                                                </div>
                                              </div>
                                              <span className="shrink-0 text-[9.5px] font-medium text-[#9cb8a4]">
                                                {isItemExpanded ? 'Скрыть' : 'Заменить'}
                                              </span>
                                            </button>

                                            {isItemExpanded && itemVariants.length > 0 && (
                                              <div className="border-t border-white/8 bg-[#141715] p-1.5">
                                                <div className="mb-1 flex items-center justify-between">
                                                  <span className="text-[9px] text-[#8b938d]">
                                                    Выберите замену ({grp.info.shortLabel})
                                                  </span>
                                                  {activeVar && (
                                                    <button
                                                      type="button"
                                                      onClick={() => onReplaceObject(id, null)}
                                                      className="text-[9px] font-medium text-[#9cb8a4] hover:text-white"
                                                    >
                                                      Оригинал
                                                    </button>
                                                  )}
                                                </div>
                                                <div className="grid grid-cols-2 gap-1">
                                                  {itemVariants.map((opt) => {
                                                  const isCur = edit?.variant === opt.id;
                                                  const thumb = getVariantThumbnail(opt, id);
                                                  return (
                                                    <button
                                                      key={opt.id}
                                                      type="button"
                                                      onClick={() => onReplaceObject(id, opt.id)}
                                                      className={`overflow-hidden border text-left transition-colors ${
                                                        isCur
                                                          ? 'border-[#7a9181] bg-[#222c25]'
                                                          : 'border-white/8 bg-[#1b1f1d] hover:border-white/25'
                                                      }`}
                                                    >
                                                      <div className="relative h-12 w-full overflow-hidden border-b border-white/8">
                                                        {thumb && (
                                                          <img
                                                            src={thumb}
                                                            alt={opt.label}
                                                            className="h-full w-full object-cover"
                                                          />
                                                        )}
                                                        {isCur && (
                                                          <span className="absolute top-0.5 right-0.5 flex h-3.5 w-3.5 items-center justify-center bg-[#7a9181] text-[#111412]">
                                                            <Check className="h-2.5 w-2.5" />
                                                          </span>
                                                        )}
                                                      </div>
                                                      <div className="truncate px-1.5 py-1 text-[9.5px] font-medium text-[#e4e2db]">
                                                        {opt.label}
                                                      </div>
                                                    </button>
                                                  );
                                                })}
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    <p className="border-t border-white/8 pt-2 text-[10px] leading-snug text-[#8f8d86]">
                      Двойной клик по любому предмету в 3D — переместить, заменить или удалить.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Unified Collapsible Bottom Control Dock — centered strictly with inset-x-0 + flex justify-center (never shifts left) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-2.5 z-20 flex justify-center px-2 sm:bottom-4 sm:px-4">
        <div
          className="pointer-events-auto flex w-full max-w-[1180px] flex-col items-center transition-transform duration-300 ease-out"
          style={{
            transform: dockCollapsed
              ? 'translateY(calc(100% - 28px))'
              : 'translateY(0)',
          }}
        >
          {/* Share Link Popover anchored cleanly above bottom dock */}
          {(shareState.status === 'ready' || shareState.status === 'error') && !dockCollapsed && (
            <div
              className="mb-2 w-full max-w-[460px] border border-white/14 bg-[#171918]/96 p-3 shadow-2xl"
              role="dialog"
              aria-label="Поделиться сценой"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {shareState.status === 'ready' ? (
                    <Check className="h-3.5 w-3.5 text-[#9cb8a4]" />
                  ) : (
                    <Share2 className="h-3.5 w-3.5 text-[#d99494]" />
                  )}
                  <span className="text-xs font-semibold text-[#f0efec]">
                    {shareState.status === 'ready'
                      ? shareState.copied
                        ? 'Ссылка скопирована'
                        : 'Ссылка на сцену готова'
                      : 'Не удалось создать ссылку'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onCloseSharePanel}
                  className="p-0.5 text-[#9c9a93] transition-colors hover:text-[#f0efec]"
                  aria-label="Закрыть окно ссылки"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {shareState.status === 'ready' ? (
                <>
                  <p className="mt-1 text-[10.5px] leading-snug text-[#a3a19a]">
                    Сохранены отделка, мебель, освещение, позиции объектов и текущий ракурс камеры.
                  </p>
                  <div className="mt-2 flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={shareState.url}
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      className="font-mono-nums min-w-0 flex-1 border border-white/12 bg-[#121413] px-2 py-1.5 text-[11px] text-[#e7e5de] outline-none focus:border-[#7a9181]"
                      aria-label="Короткая ссылка на 3D сцену"
                    />
                    <button
                      type="button"
                      onClick={onCopyShareUrl}
                      className="flex shrink-0 items-center gap-1.5 border border-[#7a9181]/60 bg-[#253129] px-2.5 py-1.5 text-[11px] font-medium text-[#e6f0e9] transition-colors hover:bg-[#314236] hover:text-white"
                    >
                      {shareState.copied ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Скопировано</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Копировать</span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <p className="mt-1.5 text-[11px] leading-snug text-[#e0a8a8]">
                  {shareState.error}
                </p>
              )}
            </div>
          )}

          {/* VR 360° Panoramic Strip (Oculus Quest 2 WebXR + Gyroscope + Room Teleport Points) */}
          {vrPanoMode && !dockCollapsed && (
            <div
              className="mb-1.5 w-full max-w-[920px] border border-[#7a9181]/40 bg-[#171918]/96 px-2.5 py-2 shadow-2xl sm:px-3"
              role="region"
              aria-label="VR панорамный режим"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Standing Room Panoramic Points */}
                <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto sm:flex-wrap">
                  {vrViewpoints.map((vp) => {
                    const active = vrViewpoint === vp.id;
                    return (
                      <button
                        key={vp.id}
                        type="button"
                        onClick={() => onSelectVrViewpoint(vp.id)}
                        className={`shrink-0 px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-[#7a9181] text-[#111412]'
                            : 'bg-[#222624] text-[#d1cfc8] hover:bg-[#2c312f] hover:text-white'
                        }`}
                      >
                        {vp.label}
                      </button>
                    );
                  })}
                </div>

                {/* Gyroscope Status + Avatar Height/Figure + Recenter + Quest 2 WebXR + Fullscreen + Exit */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <div
                    className="flex items-center bg-[#202422] p-0.5"
                    role="group"
                    aria-label="Рост VR-аватара и уровня глаз"
                  >
                    <span className="px-1.5 text-[10px] font-medium text-[#9eb0a3]">Рост</span>
                    {AVATAR_HEIGHT_PRESETS.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => onChangeAvatarHeightCm(h)}
                        className={`font-mono-nums px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                          avatarHeightCm === h
                            ? 'bg-[#7a9181] text-[#111412]'
                            : 'text-[#c4c2bb] hover:text-white'
                        }`}
                        title={`Установить рост ${h} см (высота глаз и фигуры)`}
                      >
                        {h}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={onToggleAvatar}
                    title="Показать или скрыть масштабную фигуру гостя в комнате"
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] font-medium transition-colors ${
                      avatarVisible
                        ? 'border-[#7a9181]/70 bg-[#253129] text-[#e6f0e9]'
                        : 'border-white/12 bg-[#222524] text-[#d8d6cf] hover:bg-[#2d312f] hover:text-white'
                    }`}
                  >
                    <User className="h-3.5 w-3.5 text-[#9cb8a4]" />
                    <span>Фигура</span>
                  </button>

                  {avatarVisible && (
                    <button
                      type="button"
                      onClick={onPlaceAvatarBeforeView}
                      title="Переставить масштабную фигуру прямо перед текущим взглядом"
                      className="border border-white/12 bg-[#222524] px-2 py-1 text-[10.5px] font-medium text-[#d8d6cf] transition-colors hover:bg-[#2d312f] hover:text-white"
                    >
                      Сюда
                    </button>
                  )}

                  <span className="border border-white/10 bg-[#1d201f] px-2 py-1 text-[10.5px] text-[#b9c6bd]">
                    {vrGyroStatus === 'active'
                      ? 'Гироскоп активен'
                      : vrGyroStatus === 'denied'
                        ? 'Доступ к гироскопу запрещён · свайп'
                        : 'Поворот головой / мышью'}
                  </span>

                  <button
                    type="button"
                    onClick={onRecenterVr}
                    title="Выровнять центр обзора по комнате"
                    className="flex items-center gap-1 border border-white/12 bg-[#222524] px-2 py-1 text-[11px] font-medium text-[#d8d6cf] transition-colors hover:bg-[#2d312f] hover:text-white"
                  >
                    <Compass className="h-3.5 w-3.5 text-[#9cb8a4]" />
                    <span>Центр</span>
                  </button>

                  {xrSupported && (
                    <button
                      type="button"
                      onClick={onEnterWebXR}
                      disabled={xrSessionActive}
                      title="Запустить стерео VR-режим в шлеме Oculus Quest 2 (WebXR)"
                      className="flex items-center gap-1.5 bg-[#7a9181] px-2.5 py-1 text-[11px] font-semibold text-[#111412] transition-colors hover:bg-[#8da694] disabled:opacity-60"
                    >
                      <Glasses className="h-3.5 w-3.5" />
                      <span>{xrSessionActive ? 'В шлеме VR' : 'Открыть в Quest 2 (VR)'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onToggleFullscreen}
                    title={isFullscreen ? 'Выйти из полноэкранного режима' : 'Во весь экран'}
                    className="flex items-center gap-1 border border-white/12 bg-[#222524] px-2 py-1 text-[11px] font-medium text-[#d8d6cf] transition-colors hover:bg-[#2d312f] hover:text-white"
                    aria-label={isFullscreen ? 'Выйти из полноэкранного режима' : 'Во весь экран'}
                  >
                    {isFullscreen ? (
                      <Minimize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onToggleVrPanoMode}
                    title="Выйти из VR панорамы (Esc)"
                    className="flex items-center gap-1 border border-white/12 bg-[#222524] px-2 py-1 text-[11px] font-medium text-[#c8c6bf] transition-colors hover:bg-[#312626] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Выход</span>
                  </button>
                </div>
              </div>
              {xrSupported && (
                <div className="mt-1.5 border-t border-white/8 pt-1 text-[10px] text-[#9eb0a3]">
                  Quest 2: VR-руки и контур на полу активны · левый стик — ходьба · правый вверх — телепорт · правый влево/вправо — 30° · A/X — комнаты
                </div>
              )}
            </div>
          )}

          {/* Scale Avatar Strip (Height & Quick Placement) */}
          {avatarVisible && !vrPanoMode && !dockCollapsed && (
            <div
              className="mb-1.5 flex max-w-full flex-wrap items-center justify-center gap-2 border border-[#7a9181]/38 bg-[#171918]/96 px-2.5 py-1.5 shadow-xl"
              role="region"
              aria-label="Настройки масштабного аватара"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#d9e5dc]">
                <User className="h-3.5 w-3.5 text-[#9cb8a4]" />
                <span>Аватар</span>
              </div>

              <div
                className="flex items-center bg-[#202422] p-0.5"
                role="group"
                aria-label="Рост аватара в сантиметрах"
              >
                {AVATAR_HEIGHT_PRESETS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => onChangeAvatarHeightCm(h)}
                    className={`font-mono-nums px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                      avatarHeightCm === h
                        ? 'bg-[#7a9181] text-[#111412]'
                        : 'text-[#c4c2bb] hover:text-white'
                    }`}
                  >
                    {h} см
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onPlaceAvatarBeforeView}
                className="border border-[#7a9181]/45 bg-[#202822] px-2 py-0.5 text-[10.5px] font-medium text-[#d6e4da] transition-colors hover:bg-[#2a362d] hover:text-white"
                title="Переместить фигуру в центр текущего вида перед камерой"
              >
                Поставить перед собой
              </button>

              <span className="hidden text-[10px] text-[#9c9a93] md:inline">
                2× клик по фигуре — переместить и повернуть
              </span>

              <button
                type="button"
                onClick={onToggleAvatar}
                className="flex h-5 w-5 items-center justify-center text-[#9c9a93] transition-colors hover:bg-white/[0.08] hover:text-white"
                title="Скрыть аватара"
                aria-label="Скрыть аватара"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Minimal Walk Mode Navigation Hint Strip */}
          {walkMode && !vrPanoMode && !dockCollapsed && (
            <div className="mb-1.5 max-w-full border border-white/10 bg-[#171918]/94 px-3 py-1 text-center text-[10px] text-[#c5c3bc] shadow-lg sm:px-3.5 sm:text-[11px]">
              <span className="sm:hidden">
                Свайп — осмотр · Тап по полу — идти
              </span>
              <span className="hidden sm:inline">
                WASD / стрелки — идти
                <span className="mx-2 text-[#696863]" aria-hidden="true">·</span>
                Мышь — осмотр
                <span className="mx-2 text-[#696863]" aria-hidden="true">·</span>
                Клик по полу — подойти
                <span className="mx-2 text-[#696863]" aria-hidden="true">·</span>
                Shift — быстрее
                <span className="mx-2 text-[#696863]" aria-hidden="true">·</span>
                Esc — выход
              </span>
            </div>
          )}

          {/* Collapse / Expand Drawer Handle */}
          <button
            type="button"
            onClick={onToggleDock}
            className="flex h-7 items-center gap-1.5 border border-b-0 border-white/12 bg-[#171918]/94 px-3.5 text-[11px] font-medium text-[#b9b7b0] transition-colors hover:text-[#f0efec]"
            aria-expanded={!dockCollapsed}
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>Показать панель</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>Скрыть панель</span>
              </>
            )}
          </button>

          {/* Main Dock Body: compact horizontally-scrollable rows on mobile, clean flex layout on desktop */}
          <div className="w-full overflow-hidden border border-white/12 bg-[#171918]/95 px-2 py-2 shadow-2xl sm:px-3 sm:py-2.5">
            <div className="flex flex-col gap-1.5 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-2.5">
              {/* Zone 1: Walk Mode Toggle + Camera Presets */}
              <div
                className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto sm:flex-wrap"
                role="group"
                aria-label="Режим прогулки и ракурсы камеры"
              >
                <button
                  type="button"
                  onClick={onToggleWalkMode}
                  className={`flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors sm:text-xs ${
                    walkMode
                      ? 'bg-[#7a9181] text-[#111412]'
                      : 'border border-[#7a9181]/45 bg-[#202722] text-[#d6e4da] hover:bg-[#2a342d] hover:text-white'
                  }`}
                  title="Ходить от первого лица (F)"
                >
                  <Footprints className="h-3.5 w-3.5" />
                  <span>Прогулка</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleVrPanoMode}
                  className={`flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors sm:text-xs ${
                    vrPanoMode
                      ? 'bg-[#7a9181] text-[#111412]'
                      : 'border border-[#7a9181]/45 bg-[#202722] text-[#d6e4da] hover:bg-[#2a342d] hover:text-white'
                  }`}
                  title="VR 360° панорамный обзор через гироскоп и Oculus Quest 2 (V)"
                >
                  <Glasses className="h-3.5 w-3.5" />
                  <span>VR 360°</span>
                </button>

                <div className="mx-0.5 h-5 w-px shrink-0 bg-white/10" aria-hidden="true" />

                {cameraPresets.map((preset) => {
                  const isActive = !walkMode && !vrPanoMode && activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectPreset(preset.id)}
                      className={`flex shrink-0 items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                        isActive
                          ? 'bg-[#7a9181] text-[#111412]'
                          : 'bg-[#222524] text-[#d1cfc8] hover:bg-[#2c302e] hover:text-white'
                      }`}
                    >
                      <span
                        className={`font-mono-nums hidden text-[10px] sm:inline ${
                          isActive ? 'text-[#111412]/70' : 'text-[#8c8a83]'
                        }`}
                      >
                        {preset.shortKey}
                      </span>
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Subtle vertical separator on wide viewports */}
              <div className="hidden h-5 w-px bg-white/10 lg:block" aria-hidden="true" />

              {/* Zone 2: Wall Cutaway + Finish Stage + Lighting + Utilities */}
              <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto sm:flex-wrap sm:gap-2">
                {/* View mode: Cutaway vs Interior */}
                <div className="flex shrink-0 items-center bg-[#222524] p-0.5">
                  <button
                    type="button"
                    onClick={() => onChangeViewMode('cutaway')}
                    className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                      !walkMode && !vrPanoMode && viewMode === 'cutaway'
                        ? 'bg-[#363b39] text-white'
                        : 'text-[#a3a19a] hover:text-[#e5e4de]'
                    }`}
                  >
                    Разрез
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeViewMode('interior')}
                    className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                      walkMode || vrPanoMode || viewMode === 'interior'
                        ? 'bg-[#363b39] text-white'
                        : 'text-[#a3a19a] hover:text-[#e5e4de]'
                    }`}
                  >
                    Внутри
                  </button>
                </div>

                {/* Architectural 3-Scenario Lighting Switcher (Daylight / Evening 3000K / Cozy 2700K) */}
                <div
                  className="flex shrink-0 items-center bg-[#222524] p-0.5"
                  role="group"
                  aria-label="Сценарий освещения"
                >
                  <button
                    type="button"
                    onClick={() => onChangeLightingMode('daylight')}
                    title="Естественный дневной свет (5200K)"
                    className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                      lightingMode === 'daylight'
                        ? 'bg-[#363b39] text-white'
                        : 'text-[#a3a19a] hover:text-[#e5e4de]'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5 text-[#e6d3a7]" />
                    <span>День</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLightingMode('warm3000')}
                    title="Реальный вечерний свет 3000K (верхний + подсветка)"
                    className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                      lightingMode === 'warm3000'
                        ? 'bg-[#3d372d] text-[#ffebd1]'
                        : 'text-[#a3a19a] hover:text-[#e5e4de]'
                    }`}
                  >
                    <Lamp className="h-3.5 w-3.5 text-[#f0c588]" />
                    <span className="font-mono-nums">3000K</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLightingMode('cozy2700')}
                    title="Камерный уют 2700K (только бра, подвес, торшер и LED-подсветка)"
                    className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                      lightingMode === 'cozy2700'
                        ? 'bg-[#3a3026] text-[#ffdfb3]'
                        : 'text-[#a3a19a] hover:text-[#e5e4de]'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5 text-[#e5a866]" />
                    <span className="font-mono-nums">2700K</span>
                  </button>
                </div>

                {/* 3D Dimensions 2-State Toggle (Off / On: basic lines + interactive wall hover) */}
                <button
                  type="button"
                  onClick={onCycleDimensions}
                  aria-pressed={dimensionMode !== 'off'}
                  title="Размеры: вкл/выкл (основные линейки и замер стен при наведении)"
                  className={`flex shrink-0 items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                    dimensionMode !== 'off'
                      ? 'bg-[#7a9181] text-[#111412]'
                      : 'bg-[#222524] text-[#d1cfc8] hover:bg-[#2c302e] hover:text-white'
                  }`}
                >
                  <Ruler className="h-3.5 w-3.5" />
                  <span>Размеры</span>
                </button>

                {/* Straight-line Tape Measure Tool (works in Walk Mode, 3/4 view, and Top-Down Plan) */}
                <button
                  type="button"
                  onClick={onToggleMeasureTool}
                  aria-pressed={measureToolActive}
                  title="Рулетка (M): измерить прямую линию между двумя точками в прогулке, 3/4 и на плане сверху"
                  className={`flex shrink-0 items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                    measureToolActive
                      ? 'bg-[#e4b468] text-[#141716]'
                      : 'bg-[#222524] text-[#d1cfc8] hover:bg-[#2c302e] hover:text-white'
                  }`}
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="h-3.5 w-3.5 shrink-0"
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
                  <span>Рулетка</span>
                </button>

                {/* Scale Human Avatar Toggle (160-190 cm + VR hands/footprint) */}
                <button
                  type="button"
                  onClick={onToggleAvatar}
                  title="Масштабный аватар человека в интерьере (160–190 см) + калибровка уровня глаз"
                  className={`flex shrink-0 items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                    avatarVisible
                      ? 'bg-[#7a9181] text-[#111412]'
                      : 'bg-[#222524] text-[#d1cfc8] hover:bg-[#2c302e] hover:text-white'
                  }`}
                >
                  <User className="h-3.5 w-3.5" />
                  <span>Аватар</span>
                </button>

                {/* Export Printable Architectural Plan (with all wall/opening dimensions & room areas) */}
                <button
                  type="button"
                  onClick={onOpenPrintPlan}
                  title="Экспорт обмерного плана для печати (PDF / PNG / SVG): размеры всех стен, окон, проёмов и площади помещений"
                  className="flex shrink-0 items-center gap-1.5 border border-white/14 bg-[#222524] px-2 py-1.5 text-[11px] font-medium whitespace-nowrap text-[#d6e4da] transition-colors hover:border-[#7a9181]/50 hover:bg-[#2a342d] hover:text-white sm:px-2.5 sm:text-xs"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Печать плана</span>
                </button>

                {/* Share Current Environment (Demo) OR Edit 2D Plan (Custom Apartment) */}
                {isCustomApartment && activeApartment ? (
                  <button
                    type="button"
                    onClick={() => onEditApartment(activeApartment)}
                    title="Открыть редактор 2D-плана: комнаты, размеры, двери и окна"
                    className="flex shrink-0 items-center gap-1.5 border border-[#7a9181]/45 bg-[#202722] px-2 py-1.5 text-[11px] font-medium whitespace-nowrap text-[#d6e4da] transition-colors hover:bg-[#2a342d] hover:text-white sm:px-2.5 sm:text-xs"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>План 2D</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onShareScene}
                    disabled={shareState.status === 'saving'}
                    title="Сохранить окружение, отделку, мебель, позиции и камеру в короткую ссылку"
                    className={`flex shrink-0 items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs ${
                      shareState.status === 'ready'
                        ? 'bg-[#7a9181] text-[#111412]'
                        : 'border border-[#7a9181]/40 bg-[#202722] text-[#d6e4da] hover:bg-[#2a342d] hover:text-white disabled:opacity-65'
                    }`}
                  >
                    {shareState.status === 'saving' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Share2 className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {shareState.status === 'saving' ? 'Сохранение…' : 'Поделиться'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
