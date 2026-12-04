import { ChangeEvent, DragEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Box,
  Check,
  Clock,
  Cloud,
  CloudUpload,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  Loader2,
  MessageSquareText,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  EDITABLE_TYPE_META,
  EDITABLE_TYPE_ORDER,
  EditableObjectType,
  getBuiltInLibraryProducts,
  getBuiltInVariantOverride,
  ObjectVariantSpec,
  setBuiltInVariantOverride,
} from '../scene/objectCatalog';
import {
  checkFurniture3DHealth,
  compressCatalogPhoto,
  createCustomCatalogItem,
  CustomCatalogItem,
  CustomCatalogSpec,
  deleteCustomCatalogItem,
  Furniture3DHealthStatus,
  generateFurniture3DItem,
  generateThumbnailFromDataUrl,
  syncCustomCatalogItem,
  updateCustomCatalogItem,
} from '../state/customCatalog';
import {
  isFirebaseStorageGlbUrl,
  subscribeGlbBackgroundSyncState,
  syncCatalogModelWithCloudFunction,
} from '../state/glbBackgroundSync';

export interface TargetSceneObjectInfo {
  id: string;
  label: string;
  type: EditableObjectType;
}

interface CatalogManagerModalProps {
  open: boolean;
  initialType?: EditableObjectType | null;
  targetSceneObject?: TargetSceneObjectInfo | null;
  items: CustomCatalogItem[];
  loading: boolean;
  loadError: string;
  onItemsChange: (nextItems: CustomCatalogItem[]) => void;
  onPlaceInScene: (item: CustomCatalogItem) => void;
  onPlaceVariantInScene?: (variant: ObjectVariantSpec) => void;
  onReplaceSceneVariant?: (objectId: string, variant: ObjectVariantSpec) => void;
  onBuiltInCatalogChange?: () => void;
  onReplaceSceneObject?: (objectId: string, item: CustomCatalogItem) => void;
  onClose: () => void;
}

interface DraftPhoto {
  photoDataUrl: string;
  thumbnailDataUrl: string;
}

type GenerationEngine = 'glb' | 'gemini';


function formatFileSizeRu(bytes: number): string {
  if (bytes >= 1_048_576) {
    return `${(bytes / 1_048_576).toFixed(2)} МБ`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

function formatDimensionsCm(dims: [number, number, number]): string {
  const [w, h, d] = dims;
  return `${Math.round(w * 100)}×${Math.round(d * 100)}×${Math.round(h * 100)} см`;
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

const BUILTIN_METAL_FINISH_PRESETS = [
  {
    id: 'chrome',
    label: 'Хром',
    hex: '#e6ebef',
    roughness: 0.11,
    metalness: 0.97,
  },
  {
    id: 'matte_black',
    label: 'Чёрный матовый',
    hex: '#1c1f22',
    roughness: 0.52,
    metalness: 0.3,
  },
  {
    id: 'brushed_brass',
    label: 'Матовая латунь',
    hex: '#d4a94f',
    roughness: 0.24,
    metalness: 0.92,
  },
] as const;

type ColorSlotTarget =
  | { kind: 'glb' }
  | { kind: 'channel'; channel: 'primary' | 'secondary' | 'metal' | 'glass' }
  | { kind: 'partIndices'; indices: number[] };

interface EditableColorSlot {
  id: string;
  label: string;
  hex: string;
  target: ColorSlotTarget;
}

function normalizeColorHex(hex: string | undefined, fallback = '#cfc7ba'): string {
  const trimmed = (hex ?? '').trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

/**
 * Computes the real color slots actually rendered on the 3D model so every swatch
 * matches the visible 3D mesh and can be edited live via colorpicker.
 */
function getModelColorSlots(spec: CustomCatalogSpec): EditableColorSlot[] {
  if (spec.modelId) {
    const activeHex = normalizeColorHex(spec.glbStyle?.colorHex ?? spec.primaryHex);
    const label =
      spec.glbStyle?.colorMode === 'solid'
        ? 'Сплошной цвет GLB'
        : spec.glbStyle?.colorMode === 'tint'
          ? 'Тонировка GLB'
          : 'Цвет GLB (текстура фото — кликните для перекраски)';
    return [
      {
        id: 'glb_main',
        label,
        hex: activeHex,
        target: { kind: 'glb' },
      },
    ];
  }

  // Gemini procedural model with explicit custom parts
  if (spec.parts && spec.parts.length > 0) {
    const slots: EditableColorSlot[] = [];
    const usesPrimary = spec.parts.some((p) => p.mat === 'primary' && !p.colorHex);
    const usesSecondary = spec.parts.some((p) => p.mat === 'secondary' && !p.colorHex);
    const usesMetal = spec.parts.some((p) => p.mat === 'metal' && !p.colorHex);
    const usesGlass = spec.parts.some((p) => p.mat === 'glass' && !p.colorHex);

    if (usesPrimary) {
      slots.push({
        id: 'ch_primary',
        label: 'Основной цвет',
        hex: normalizeColorHex(spec.primaryHex),
        target: { kind: 'channel', channel: 'primary' },
      });
    }
    if (usesSecondary) {
      slots.push({
        id: 'ch_secondary',
        label: 'Второй цвет',
        hex: normalizeColorHex(spec.secondaryHex),
        target: { kind: 'channel', channel: 'secondary' },
      });
    }
    if (usesMetal) {
      slots.push({
        id: 'ch_metal',
        label: 'Металл / фурнитура',
        hex: normalizeColorHex(spec.metalHex, '#333638'),
        target: { kind: 'channel', channel: 'metal' },
      });
    }
    if (usesGlass) {
      slots.push({
        id: 'ch_glass',
        label: 'Стекло',
        hex: normalizeColorHex(spec.glassTintHex, '#9eb8b3'),
        target: { kind: 'channel', channel: 'glass' },
      });
    }

    // Group parts that have explicit per-part colorHex values
    const byHex = new Map<string, number[]>();
    spec.parts.forEach((p, idx) => {
      if (p.colorHex && HEX_COLOR_RE.test(p.colorHex)) {
        const key = p.colorHex.toLowerCase();
        const list = byHex.get(key);
        if (list) list.push(idx);
        else byHex.set(key, [idx]);
      }
    });

    let groupNum = 1;
    for (const [hex, indices] of byHex.entries()) {
      if (slots.length >= 6) break;
      slots.push({
        id: `part_grp_${indices[0]}`,
        label: `Цвет детали ${groupNum}`,
        hex,
        target: { kind: 'partIndices', indices },
      });
      groupNum += 1;
    }

    if (slots.length > 0) return slots;
  }

  // Standard architectural procedural Gemini model
  const slots: EditableColorSlot[] = [
    {
      id: 'ch_primary',
      label: 'Основной цвет',
      hex: normalizeColorHex(spec.primaryHex),
      target: { kind: 'channel', channel: 'primary' },
    },
    {
      id: 'ch_secondary',
      label: 'Второй цвет / отделка',
      hex: normalizeColorHex(spec.secondaryHex),
      target: { kind: 'channel', channel: 'secondary' },
    },
    {
      id: 'ch_metal',
      label: 'Металл / фурнитура',
      hex: normalizeColorHex(spec.metalHex, '#333638'),
      target: { kind: 'channel', channel: 'metal' },
    },
  ];
  if (spec.glassTintHex && HEX_COLOR_RE.test(spec.glassTintHex)) {
    slots.push({
      id: 'ch_glass',
      label: 'Стекло',
      hex: spec.glassTintHex.toLowerCase(),
      target: { kind: 'channel', channel: 'glass' },
    });
  }
  return slots;
}

function applyModelColorEdit(
  item: CustomCatalogItem,
  target: ColorSlotTarget,
  rawHex: string
): CustomCatalogItem {
  if (!item.spec || !HEX_COLOR_RE.test(rawHex)) return item;
  const nextHex = rawHex.toLowerCase();
  const prevSpec = item.spec;

  if (target.kind === 'glb') {
    const mode = prevSpec.glbStyle?.colorMode === 'tint' ? 'tint' : 'solid';
    return {
      ...item,
      spec: {
        ...prevSpec,
        glbStyle: {
          ...prevSpec.glbStyle,
          colorMode: mode,
          colorHex: nextHex,
        },
      },
      updatedAt: Date.now(),
    };
  }

  if (target.kind === 'channel') {
    const nextSpec: CustomCatalogSpec = { ...prevSpec };
    if (target.channel === 'primary') nextSpec.primaryHex = nextHex;
    else if (target.channel === 'secondary') nextSpec.secondaryHex = nextHex;
    else if (target.channel === 'metal') nextSpec.metalHex = nextHex;
    else if (target.channel === 'glass') nextSpec.glassTintHex = nextHex;
    return {
      ...item,
      spec: nextSpec,
      updatedAt: Date.now(),
    };
  }

  if (target.kind === 'partIndices' && prevSpec.parts) {
    const idxSet = new Set(target.indices);
    const nextParts = prevSpec.parts.map((part, idx) =>
      idxSet.has(idx) ? { ...part, colorHex: nextHex } : part
    );
    return {
      ...item,
      spec: {
        ...prevSpec,
        parts: nextParts,
      },
      updatedAt: Date.now(),
    };
  }

  return item;
}

function resetGlbColorOverride(item: CustomCatalogItem): CustomCatalogItem {
  if (!item.spec?.glbStyle) return item;
  const { glbStyle: _removed, ...restSpec } = item.spec;
  void _removed;
  return {
    ...item,
    spec: restSpec,
    updatedAt: Date.now(),
  };
}

const SILHOUETTE_LABELS_RU: Record<string, string> = {
  vitrine_cabinet: 'шкаф-витрина',
  sideboard_doors: 'тумба с дверцами',
  chest_drawers: 'комод с ящиками',
  open_shelving: 'стеллаж с полками',
  wardrobe_tall: 'высокий шкаф',
  floating_console: 'подвесная консоль',
  rect_legs: 'прямоугольный стол',
  round_pedestal: 'круглый стол на опоре',
  oval_glass: 'стеклянный стол',
  nesting_plinth: 'двухуровневый столик',
  dining_upholstered: 'обеденный стул',
  lounge_armchair: 'кресло',
  round_pouf: 'круглый пуф',
  straight_legs: 'прямой диван',
  l_sectional: 'угловой диван',
  low_modular: 'модульный диван',
  upholstered_panel: 'мягкое изголовье',
  wood_frame_bed: 'деревянный каркас',
  tall_winged_bed: 'высокое изголовье',
  arc_floor_lamp: 'арочный торшер',
  tripod_shade: 'торшер с абажуром',
  linear_pendant: 'линейный подвес',
  globe_pendant: 'подвес-шар',
  wall_sconce: 'настенное бра',
  framed_art: 'рама',
  arch_mirror: 'арочное зеркало',
  round_mirror: 'круглое зеркало',
};

const GLASS_ZONE_LABELS_RU: Record<string, string> = {
  top: 'стекло сверху',
  left: 'стекло слева',
  right: 'стекло справа',
  full: 'стекло во всю высоту',
  center: 'стекло по центру',
};

const LEG_STYLE_LABELS_RU: Record<string, string> = {
  straight: 'прямые ножки',
  tapered: 'конусные ножки',
  sled: 'метал. рама',
  plinth: 'цоколь',
  floating: 'подвесной',
};

const BAY_KIND_LABELS_RU: Record<string, string> = {
  door: 'дверца',
  open_shelves: 'полки',
  drawers: 'ящики',
  glass_door: 'витрина',
  glass_top_door: 'верх-стекло',
  open_top_door: 'ниша+дверца',
};

const HANDLE_STYLE_LABELS_RU: Record<string, string> = {
  edge_pull: 'торц. ручки сверху',
  horizontal_bar: 'гориз. ручки',
  vertical_bar: 'верт. ручки',
  knob: 'ручки-кнопки',
  none: 'без ручек',
};

function formatShapeSummary(spec?: CustomCatalogSpec): string {
  if (spec?.parts && spec.parts.length >= 2) {
    return `3D-сборка · ${spec.parts.length} дет.`;
  }
  const sh = spec?.shape;
  if (!sh) return '';
  const parts: string[] = [];
  if (sh.bays && sh.bays.length > 0) {
    parts.push(sh.bays.map((b) => BAY_KIND_LABELS_RU[b] ?? b).join(' + '));
  } else {
    parts.push(SILHOUETTE_LABELS_RU[sh.silhouette] ?? sh.silhouette);
    if (sh.columns > 1) parts.push(`${sh.columns} секц.`);
    const glassLabel = GLASS_ZONE_LABELS_RU[sh.glassZone];
    if (glassLabel) parts.push(glassLabel);
  }
  if (sh.glassFrameStyle === 'metal') {
    parts.push('тёмн. рама стекла');
  } else if (sh.glassFrameStyle === 'secondary') {
    parts.push('контраст. рама стекла');
  }
  if (
    sh.upperSectionRatio !== undefined &&
    (sh.bays?.some((b) => b === 'glass_top_door' || b === 'open_top_door') ||
      sh.glassZone === 'top')
  ) {
    parts.push(`верх ${Math.round(sh.upperSectionRatio * 100)}%`);
  }
  const handleLabel = HANDLE_STYLE_LABELS_RU[sh.handleStyle];
  if (handleLabel) parts.push(handleLabel);
  const legLabel = LEG_STYLE_LABELS_RU[sh.legStyle];
  if (legLabel) {
    parts.push(
      sh.legStyle === 'floating' || sh.legHeightM <= 0.01
        ? legLabel
        : `${legLabel} ${Math.round(sh.legHeightM * 100)} см`
    );
  }
  if (sh.hasFluting) parts.push('рифление');
  if (sh.hasBacklight) parts.push('подсветка');
  return parts.join(' · ');
}

export function CatalogManagerModal({
  open,
  initialType,
  targetSceneObject,
  items,
  loading,
  loadError,
  onItemsChange,
  onPlaceInScene,
  onPlaceVariantInScene,
  onReplaceSceneVariant,
  onBuiltInCatalogChange,
  onReplaceSceneObject,
  onClose,
}: CatalogManagerModalProps) {
  const [formType, setFormType] = useState<EditableObjectType>(initialType ?? 'sofa');
  const [formEngine, setFormEngine] = useState<GenerationEngine>('glb');
  const [title, setTitle] = useState('');
  const [specsText, setSpecsText] = useState('');
  const [draftPhotos, setDraftPhotos] = useState<DraftPhoto[]>([]);
  const [draftPreferredIdx, setDraftPreferredIdx] = useState<number | undefined>(undefined);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [filterType, setFilterType] = useState<EditableObjectType | 'all'>('all');
  const [syncingAllEngine, setSyncingAllEngine] = useState<GenerationEngine | null>(null);
  const [syncingItemId, setSyncingItemId] = useState<string | null>(null);
  const [generatingGlbItemId, setGeneratingGlbItemId] = useState<string | null>(null);
  const [syncingCloudAll, setSyncingCloudAll] = useState(false);
  const [syncingCloudItemId, setSyncingCloudItemId] = useState<string | null>(null);
  const [bgSyncingItemIds, setBgSyncingItemIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [cardPreferredIdx, setCardPreferredIdx] = useState<Record<string, number | undefined>>({});
  const [builtInRev, setBuiltInRev] = useState(0);
  const [cloningBuiltInId, setCloningBuiltInId] = useState<string | null>(null);
  const [retryCountdownSec, setRetryCountdownSec] = useState<number>(0);
  const [syncProgress, setSyncProgress] = useState('');
  const [syncNotice, setSyncNotice] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refiningItemId, setRefiningItemId] = useState<string | null>(null);
  const [refinementDrafts, setRefinementDrafts] = useState<Record<string, string>>({});

  const [health, setHealth] = useState<Furniture3DHealthStatus | null>(null);
  const [healthChecking, setHealthChecking] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const latestItemsRef = useRef<CustomCatalogItem[]>(items);
  latestItemsRef.current = items;
  const colorSaveTimersRef = useRef<Map<string, number>>(new Map());
  const colorSceneTimersRef = useRef<Map<string, number>>(new Map());
  const [draftSwatchColors, setDraftSwatchColors] = useState<Record<string, string>>({});

  useEffect(() => {
    const saveTimers = colorSaveTimersRef.current;
    const sceneTimers = colorSceneTimersRef.current;
    return () => {
      for (const id of saveTimers.values()) window.clearTimeout(id);
      for (const id of sceneTimers.values()) window.clearTimeout(id);
      saveTimers.clear();
      sceneTimers.clear();
    };
  }, []);

  const handleColorSlotChange = useCallback(
    (itemId: string, slotId: string, target: ColorSlotTarget, nextHex: string) => {
      if (!HEX_COLOR_RE.test(nextHex)) return;
      const cleanHex = nextHex.toLowerCase();
      const draftKey = `${itemId}:${slotId}`;
      setDraftSwatchColors((prev) => ({ ...prev, [draftKey]: cleanHex }));

      const commitSceneUpdate = () => {
        const curList = latestItemsRef.current;
        const currentItem = curList.find((it) => it.id === itemId);
        if (!currentItem || !currentItem.spec) return;
        const updated = applyModelColorEdit(currentItem, target, cleanHex);
        const nextList = curList.map((it) => (it.id === itemId ? updated : it));
        latestItemsRef.current = nextList;
        onItemsChange(nextList);
        setDraftSwatchColors((prev) => {
          if (!(draftKey in prev)) return prev;
          const next = { ...prev };
          delete next[draftKey];
          return next;
        });
      };

      // Procedural Gemini meshes update synchronously; async GLB reloads are lightly debounced during drag
      if (target.kind === 'glb') {
        const prevSceneTimer = colorSceneTimersRef.current.get(itemId);
        if (prevSceneTimer !== undefined) window.clearTimeout(prevSceneTimer);
        const sceneTimerId = window.setTimeout(() => {
          colorSceneTimersRef.current.delete(itemId);
          commitSceneUpdate();
        }, 120);
        colorSceneTimersRef.current.set(itemId, sceneTimerId);
      } else {
        commitSceneUpdate();
      }

      const prevTimer = colorSaveTimersRef.current.get(itemId);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }
      const timerId = window.setTimeout(() => {
        colorSaveTimersRef.current.delete(itemId);
        const latestToSave = latestItemsRef.current.find((it) => it.id === itemId);
        if (latestToSave) {
          void updateCustomCatalogItem(latestToSave).catch(() => {});
        }
      }, 320);
      colorSaveTimersRef.current.set(itemId, timerId);
    },
    [onItemsChange]
  );

  const handleResetGlbColor = useCallback(
    (itemId: string) => {
      const curList = latestItemsRef.current;
      const currentItem = curList.find((it) => it.id === itemId);
      if (!currentItem || !currentItem.spec?.glbStyle) return;

      const prevSceneTimer = colorSceneTimersRef.current.get(itemId);
      if (prevSceneTimer !== undefined) {
        window.clearTimeout(prevSceneTimer);
        colorSceneTimersRef.current.delete(itemId);
      }
      setDraftSwatchColors((prev) => {
        const draftKey = `${itemId}:glb_main`;
        if (!(draftKey in prev)) return prev;
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });

      const updated = resetGlbColorOverride(currentItem);
      const nextList = curList.map((it) => (it.id === itemId ? updated : it));
      latestItemsRef.current = nextList;
      onItemsChange(nextList);

      const prevTimer = colorSaveTimersRef.current.get(itemId);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
        colorSaveTimersRef.current.delete(itemId);
      }
      void updateCustomCatalogItem(updated).catch(() => {});
    },
    [onItemsChange]
  );

  const refreshHealth = useCallback(async () => {
    setHealthChecking(true);
    try {
      const next = await checkFurniture3DHealth();
      setHealth(next);
    } finally {
      setHealthChecking(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void refreshHealth();
    }
  }, [open, refreshHealth]);

  useEffect(() => {
    return subscribeGlbBackgroundSyncState(setBgSyncingItemIds);
  }, []);

  useEffect(() => {
    if (open && (targetSceneObject?.type || initialType)) {
      const t = targetSceneObject?.type ?? initialType ?? 'sofa';
      setFormType(t);
      setFilterType(t);
    }
  }, [open, initialType, targetSceneObject]);

  // Live Retry-After countdown for HTTP 429 queue-full responses
  useEffect(() => {
    if (retryCountdownSec <= 0) return;
    const timer = window.setInterval(() => {
      setRetryCountdownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryCountdownSec]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [open, onClose]);

  const unsyncedItems = useMemo(
    () => items.filter((item) => item.status !== 'synced'),
    [items]
  );

  const unsyncedGlbCloudItems = useMemo(
    () => items.filter((item) => Boolean(item.spec?.modelId && !item.spec.glbStoredInCloud)),
    [items]
  );

  const anyBusy =
    Boolean(syncingAllEngine) ||
    Boolean(syncingItemId) ||
    Boolean(generatingGlbItemId) ||
    Boolean(cloningBuiltInId) ||
    syncingCloudAll ||
    Boolean(syncingCloudItemId);

  const builtInProducts = useMemo(
    () => getBuiltInLibraryProducts(false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [builtInRev]
  );

  const hiddenBuiltInProducts = useMemo(
    () =>
      getBuiltInLibraryProducts(true).filter((v) =>
        Boolean(getBuiltInVariantOverride(v.id)?.hidden)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [builtInRev]
  );

  const totalCatalogCount = items.length + builtInProducts.length;

  const countByType = useMemo(() => {
    const counts = new Map<EditableObjectType, number>();
    for (const t of EDITABLE_TYPE_ORDER) counts.set(t, 0);
    for (const item of items) {
      counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
    }
    for (const variant of builtInProducts) {
      counts.set(variant.type, (counts.get(variant.type) ?? 0) + 1);
    }
    return counts;
  }, [items, builtInProducts]);

  const filteredGroups = useMemo(() => {
    const visible =
      filterType === 'all' ? items : items.filter((i) => i.type === filterType);
    const visibleBuiltIns =
      filterType === 'all'
        ? builtInProducts
        : builtInProducts.filter((v) => v.type === filterType);
    const groups: Array<{
      type: EditableObjectType;
      label: string;
      entries: CustomCatalogItem[];
      builtInEntries: ObjectVariantSpec[];
    }> = [];
    for (const t of EDITABLE_TYPE_ORDER) {
      const entries = visible.filter((i) => i.type === t);
      const builtInEntries = visibleBuiltIns.filter((v) => v.type === t);
      if (entries.length > 0 || builtInEntries.length > 0) {
        groups.push({
          type: t,
          label: EDITABLE_TYPE_META[t].label,
          entries,
          builtInEntries,
        });
      }
    }
    return groups;
  }, [items, builtInProducts, filterType]);

  if (!open) return null;

  const processFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) {
      setFormError('Выберите изображения в формате JPG, PNG или WebP.');
      return;
    }

    const remainingSlots = Math.max(0, 4 - draftPhotos.length);
    if (remainingSlots === 0) {
      setFormError('Можно загрузить максимум 4 фото для одного предмета.');
      return;
    }

    setFormError('');
    setIsCompressing(true);
    try {
      const next: DraftPhoto[] = [];
      for (const file of incoming.slice(0, remainingSlots)) {
        const compressed = await compressCatalogPhoto(file);
        next.push(compressed);
      }
      setDraftPhotos((prev) => [...prev, ...next].slice(0, 4));
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Не удалось обработать фото.'
      );
    } finally {
      setIsCompressing(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void processFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const handleToggleFrontalPhoto = (idx: number) => {
    setDraftPreferredIdx((prev) => (prev === idx ? undefined : idx));
  };

  const handleRemoveDraftPhoto = (idx: number) => {
    setDraftPhotos((prev) => prev.filter((_, i) => i !== idx));
    setDraftPreferredIdx((prev) => {
      if (prev === undefined) return undefined;
      if (prev === idx) return undefined;
      return prev > idx ? prev - 1 : prev;
    });
  };

  const createDraftCatalogItem = async (): Promise<CustomCatalogItem | null> => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError('Укажите название предмета.');
      return null;
    }
    if (draftPhotos.length === 0) {
      setFormError('Добавьте хотя бы 1 фото предмета.');
      return null;
    }

    setFormError('');
    setSyncNotice(null);
    setIsSaving(true);
    try {
      const thumbSource = draftPhotos[draftPreferredIdx ?? 0] ?? draftPhotos[0];
      const primaryThumb =
        thumbSource.thumbnailDataUrl ||
        (await generateThumbnailFromDataUrl(thumbSource.photoDataUrl));
      const created = await createCustomCatalogItem({
        type: formType,
        title: cleanTitle,
        specsText: specsText.trim(),
        photos: draftPhotos.map((p) => p.photoDataUrl),
        thumbnailUrl: primaryThumb,
        ...(draftPreferredIdx !== undefined ? { preferredPhotoIndex: draftPreferredIdx } : {}),
      });
      setTitle('');
      setSpecsText('');
      setDraftPhotos([]);
      setDraftPreferredIdx(undefined);
      return created;
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      setFormError(
        raw.includes('permission') || raw.includes('PERMISSION_DENIED')
          ? 'База отклонила запись. Проверьте размер фото или обновите страницу.'
          : 'Не удалось сохранить предмет в базу. Проверьте соединение.'
      );
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddOnlySubmit = async () => {
    if (isSaving || isCompressing || anyBusy) return;
    const created = await createDraftCatalogItem();
    if (!created) return;
    onItemsChange([created, ...items]);
    setSyncNotice({
      kind: 'ok',
      text: `«${created.title}» добавлен в список. Нажмите «GLB» или «Gemini» на карточке предмета.`,
    });
  };

  const runGlbGenerationForItem = async (
    target: CustomCatalogItem,
    currentList: CustomCatalogItem[],
    preferredIdxOverride?: number | null,
    autoReplaceTarget?: TargetSceneObjectInfo | null,
    feedbackOverride?: string,
    regenOpts?: { regenerate?: boolean; forceMeshRegen?: boolean }
  ) => {
    setGeneratingGlbItemId(target.id);
    const hasFeedback = Boolean(feedbackOverride?.trim());
    const isRegen = Boolean(regenOpts?.regenerate);
    setSyncProgress(
      hasFeedback
        ? `Перегенерация 3D (GLB) с учётом правок: ${target.title}…`
        : isRegen
          ? `Перегенерация 3D (GLB) — новая вариация: ${target.title}…`
          : `Генерация 3D (GLB): ${target.title}… Первый запрос может занять больше времени из-за загрузки весов.`
    );
    setSyncNotice(null);
    try {
      const result = await generateFurniture3DItem(target, {
        ...(preferredIdxOverride !== undefined
          ? { preferredPhotoIndex: preferredIdxOverride }
          : {}),
        ...(feedbackOverride !== undefined ? { feedbackText: feedbackOverride } : {}),
        ...(regenOpts?.regenerate ? { regenerate: true } : {}),
        ...(regenOpts?.forceMeshRegen ? { forceMeshRegen: true } : {}),
        onProgress: (elapsedSec) => {
          setSyncProgress(
            hasFeedback
              ? `Перегенерация 3D (GLB) с учётом правок: ${target.title} · ${elapsedSec} с…`
              : isRegen
                ? `Перегенерация 3D (GLB) — новая вариация: ${target.title} · ${elapsedSec} с…`
                : `Генерация 3D (GLB): ${target.title} · ${elapsedSec} с…`
          );
        },
      });
      const nextList = currentList.map((it) => (it.id === result.item.id ? result.item : it));
      onItemsChange(nextList);

      if (result.ok && result.item.spec?.modelId) {
        setRefiningItemId((cur) => (cur === target.id ? null : cur));
        setRefinementDrafts((prev) => ({
          ...prev,
          [target.id]: result.item.refinementNotes ?? '',
        }));
        const s = result.item.spec;
        const stats = [
          s.dimensionsM ? formatDimensionsCm(s.dimensionsM) : null,
          s.triangleCount !== undefined
            ? `${s.triangleCount.toLocaleString('ru-RU')} треуг.`
            : null,
          s.fileSizeBytes !== undefined ? formatFileSizeRu(s.fileSizeBytes) : null,
          s.generationTimeSec !== undefined ? `${s.generationTimeSec} с` : null,
          s.glbStoredInCloud ? 'сохранена в Firebase' : null,
        ]
          .filter(Boolean)
          .join(' · ');

        if (
          autoReplaceTarget &&
          autoReplaceTarget.type === result.item.type &&
          onReplaceSceneObject
        ) {
          onReplaceSceneObject(autoReplaceTarget.id, result.item);
        } else {
          const detailParts = [
            result.appliedSummary ? result.appliedSummary : null,
            stats || 'загружена',
          ].filter(Boolean);
          const geoSuffix = result.geometryNote ? ` ${result.geometryNote}` : '';
          setSyncNotice({
            kind: 'ok',
            text: hasFeedback
              ? `GLB-модель «${result.item.title}» обновлена (${detailParts.join(' · ')}).${geoSuffix}`
              : `GLB-модель «${result.item.title}» готова (${stats || 'загружена'}).`,
          });
        }
      } else {
        if (result.statusCode === 429 && result.retryAfterSec) {
          setRetryCountdownSec(result.retryAfterSec);
        }
        setSyncNotice({
          kind: 'error',
          text: result.error || 'Не удалось сгенерировать 3D-модель.',
        });
      }
      void refreshHealth();
    } catch {
      setSyncNotice({
        kind: 'error',
        text: 'Не удалось сохранить сгенерированную GLB-модель. Текущая модель в сцене сохранена.',
      });
    } finally {
      setGeneratingGlbItemId(null);
      setSyncProgress('');
    }
  };

  const runGeminiGenerationForItem = async (
    target: CustomCatalogItem,
    currentList: CustomCatalogItem[],
    feedbackOverride?: string,
    autoReplaceTarget?: TargetSceneObjectInfo | null
  ) => {
    setSyncingItemId(target.id);
    setSyncProgress(
      feedbackOverride?.trim()
        ? `Перегенерация в Gemini с учётом правок: ${target.title}…`
        : `Генерация 3D (Gemini): ${target.title}…`
    );
    setSyncNotice(null);
    try {
      const updated = await syncCustomCatalogItem(target, feedbackOverride);
      const nextList = currentList.map((it) => (it.id === updated.id ? updated : it));
      onItemsChange(nextList);

      if (updated.status === 'synced' && !updated.errorMessage) {
        setRefiningItemId((cur) => (cur === target.id ? null : cur));
        setRefinementDrafts((prev) => ({
          ...prev,
          [target.id]: updated.refinementNotes ?? '',
        }));
        if (
          autoReplaceTarget &&
          autoReplaceTarget.type === updated.type &&
          onReplaceSceneObject
        ) {
          onReplaceSceneObject(autoReplaceTarget.id, updated);
        } else {
          setSyncNotice({
            kind: 'ok',
            text: feedbackOverride?.trim()
              ? `Gemini: «${updated.title}» перегенерирован с учётом правок и обновлён в 3D-сцене.`
              : `Gemini: модель «${updated.title}» готова и доступна в 3D-сцене.`,
          });
        }
      } else {
        setSyncNotice({
          kind: 'error',
          text: updated.errorMessage || 'Не удалось сгенерировать модель через Gemini.',
        });
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      setSyncNotice({
        kind: 'error',
        text:
          raw.includes('permission') || raw.includes('PERMISSION_DENIED')
            ? 'База данных отклонила сохранение 3D-параметров. Обновите страницу и повторите.'
            : 'Не удалось сохранить модель Gemini. Проверьте соединение и повторите.',
      });
    } finally {
      setSyncingItemId(null);
      setSyncProgress('');
    }
  };

  const handleCreateAndGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (isSaving || isCompressing || anyBusy) return;
    if (formEngine === 'glb' && retryCountdownSec > 0) return;

    const created = await createDraftCatalogItem();
    if (!created) return;
    const nextList = [created, ...items];
    onItemsChange(nextList);

    if (formEngine === 'glb') {
      await runGlbGenerationForItem(
        created,
        nextList,
        created.preferredPhotoIndex ?? null,
        targetSceneObject
      );
    } else {
      await runGeminiGenerationForItem(created, nextList, undefined, targetSceneObject);
    }
  };

  const handleGenerateGlbExisting = async (
    item: CustomCatalogItem,
    feedbackOverride?: string
  ) => {
    if (anyBusy || deletingId || retryCountdownSec > 0) return;
    const hasOverride = Object.prototype.hasOwnProperty.call(cardPreferredIdx, item.id);
    const chosenIdx = hasOverride
      ? (cardPreferredIdx[item.id] ?? null)
      : (item.preferredPhotoIndex ?? null);
    const isExistingGlb = Boolean(item.spec?.modelId);
    const feedbackChanged =
      feedbackOverride !== undefined &&
      feedbackOverride.trim() !== (item.refinementNotes ?? '').trim();
    await runGlbGenerationForItem(item, items, chosenIdx, null, feedbackOverride, {
      regenerate: isExistingGlb,
      // Clicking GLB / Перегенерировать without changing the style note launches a fresh Hunyuan variation
      forceMeshRegen: isExistingGlb && !feedbackChanged,
    });
  };

  const handleResetBuiltInFinish = (variantId: string) => {
    const existing = getBuiltInVariantOverride(variantId);
    setBuiltInVariantOverride(variantId, null);
    if (existing?.hidden) {
      setBuiltInVariantOverride(variantId, { hidden: true });
    }
    setBuiltInRev((r) => r + 1);
    onBuiltInCatalogChange?.();
  };

  const handleBuiltInFinishPreset = (
    variantId: string,
    preset: (typeof BUILTIN_METAL_FINISH_PRESETS)[number]
  ) => {
    if (preset.id === 'chrome') {
      handleResetBuiltInFinish(variantId);
      return;
    }
    setBuiltInVariantOverride(variantId, {
      metalHex: preset.hex,
      primaryHex: preset.hex,
      metalRoughness: preset.roughness,
      metalMetalness: preset.metalness,
      finishLabel: preset.label,
    });
    setBuiltInRev((r) => r + 1);
    onBuiltInCatalogChange?.();
  };

  const handleBuiltInCustomColor = (variantId: string, hex: string) => {
    const cleanHex = normalizeColorHex(hex, '#e6ebef');
    setBuiltInVariantOverride(variantId, {
      metalHex: cleanHex,
      primaryHex: cleanHex,
      metalRoughness: 0.34,
      metalMetalness: 0.65,
      finishLabel: cleanHex.toUpperCase(),
    });
    setBuiltInRev((r) => r + 1);
    onBuiltInCatalogChange?.();
  };

  const handleHideBuiltIn = (variantId: string) => {
    setBuiltInVariantOverride(variantId, { hidden: true });
    setBuiltInRev((r) => r + 1);
    onBuiltInCatalogChange?.();
  };

  const handleRestoreAllHiddenBuiltIns = () => {
    for (const variant of hiddenBuiltInProducts) {
      setBuiltInVariantOverride(variant.id, { hidden: false });
    }
    setBuiltInRev((r) => r + 1);
    onBuiltInCatalogChange?.();
  };

  const handleCloneBuiltInToGlb = async (variant: ObjectVariantSpec) => {
    if (anyBusy || deletingId || retryCountdownSec > 0) return;
    const urls =
      variant.galleryPhotos && variant.galleryPhotos.length > 0
        ? variant.galleryPhotos
        : variant.thumbnailUrl
          ? [variant.thumbnailUrl]
          : [];
    if (urls.length === 0) {
      setSyncNotice({
        kind: 'error',
        text: 'У встроенного предмета нет исходных фото для генерации GLB.',
      });
      return;
    }

    setCloningBuiltInId(variant.id);
    setSyncNotice(null);
    try {
      const compressedPhotos: { photoDataUrl: string; thumbnailDataUrl: string }[] = [];
      for (let i = 0; i < urls.length; i++) {
        const res = await fetch(urls[i]);
        if (!res.ok) continue;
        const blob = await res.blob();
        const ext = blob.type.includes('png') ? 'png' : 'jpg';
        const file = new File([blob], `${variant.id}_${i}.${ext}`, {
          type: blob.type || 'image/png',
        });
        const compressed = await compressCatalogPhoto(file);
        compressedPhotos.push(compressed);
      }

      if (compressedPhotos.length === 0) {
        setSyncNotice({
          kind: 'error',
          text: 'Не удалось загрузить фото предмета для генерации GLB.',
        });
        return;
      }

      const rawPref = cardPreferredIdx[variant.id];
      const prefIdx =
        typeof rawPref === 'number' && rawPref >= 0 && rawPref < compressedPhotos.length
          ? rawPref
          : 0;
      const primaryThumb =
        compressedPhotos[prefIdx]?.thumbnailDataUrl ||
        compressedPhotos[0].thumbnailDataUrl ||
        (await generateThumbnailFromDataUrl(compressedPhotos[0].photoDataUrl));

      const created = await createCustomCatalogItem({
        type: variant.type,
        title: `${variant.label} (GLB)`,
        specsText: variant.specsText ?? variant.subtitle,
        photos: compressedPhotos.map((p) => p.photoDataUrl),
        thumbnailUrl: primaryThumb,
        preferredPhotoIndex: prefIdx,
      });

      const nextList = [created, ...items];
      latestItemsRef.current = nextList;
      onItemsChange(nextList);

      await runGlbGenerationForItem(created, nextList, prefIdx, null);
    } catch {
      setSyncNotice({
        kind: 'error',
        text: 'Не удалось создать GLB-копию встроенного предмета.',
      });
    } finally {
      setCloningBuiltInId(null);
    }
  };

  const handleBatchGeneratePending = async (engine: GenerationEngine) => {
    if (anyBusy) return;
    if (engine === 'glb' && retryCountdownSec > 0) return;
    const queue = items.filter((item) => item.status !== 'synced');
    if (queue.length === 0) {
      setSyncNotice({
        kind: 'ok',
        text: 'Все предметы из списка уже имеют 3D-модель. Для перегенерации используйте кнопки «GLB» или «Gemini» на карточке.',
      });
      return;
    }

    setSyncingAllEngine(engine);
    setSyncNotice(null);
    let working = [...items];
    let okCount = 0;
    let errCount = 0;
    let lastError = '';

    for (let i = 0; i < queue.length; i++) {
      const target = queue[i];
      if (engine === 'glb') {
        setGeneratingGlbItemId(target.id);
        setSyncProgress(`GLB ${i + 1} из ${queue.length}: ${target.title}…`);
        try {
          const hasOverride = Object.prototype.hasOwnProperty.call(cardPreferredIdx, target.id);
          const chosenIdx = hasOverride
            ? (cardPreferredIdx[target.id] ?? null)
            : (target.preferredPhotoIndex ?? null);
          const result = await generateFurniture3DItem(target, {
            preferredPhotoIndex: chosenIdx,
          });
          working = working.map((it) => (it.id === result.item.id ? result.item : it));
          onItemsChange(working);

          if (result.ok) {
            okCount += 1;
          } else {
            errCount += 1;
            lastError = result.error || 'Ошибка генерации GLB.';
            if (result.statusCode === 429 && result.retryAfterSec) {
              setRetryCountdownSec(result.retryAfterSec);
            }
            // Never hammer GPU server on auth, queue-full, or unavailable errors
            if (
              result.statusCode === 401 ||
              result.statusCode === 429 ||
              result.statusCode === 503
            ) {
              break;
            }
          }
        } catch {
          errCount += 1;
          lastError = 'Не удалось сохранить GLB-модель. Проверьте соединение.';
          break;
        }
      } else {
        setSyncingItemId(target.id);
        setSyncProgress(`Gemini ${i + 1} из ${queue.length}: ${target.title}…`);
        try {
          const updated = await syncCustomCatalogItem(target);
          working = working.map((it) => (it.id === updated.id ? updated : it));
          onItemsChange(working);

          if (updated.status === 'synced' && !updated.errorMessage) {
            okCount += 1;
          } else {
            errCount += 1;
            lastError = updated.errorMessage || 'Неизвестная ошибка анализа.';
            if (lastError.includes('GEMINI_API_KEY') || lastError.includes('лимит')) {
              break;
            }
          }
        } catch (err) {
          errCount += 1;
          const raw = err instanceof Error ? err.message : '';
          lastError =
            raw.includes('permission') || raw.includes('PERMISSION_DENIED')
              ? 'База данных отклонила сохранение 3D-параметров. Попробуйте обновить страницу.'
              : 'Не удалось сохранить результат генерации в базу. Попробуйте ещё раз.';
        }
      }
    }

    setSyncingAllEngine(null);
    setSyncingItemId(null);
    setGeneratingGlbItemId(null);
    setSyncProgress('');
    if (engine === 'glb') {
      void refreshHealth();
    }

    const engineLabel = engine === 'glb' ? 'GLB' : 'Gemini';
    if (errCount === 0) {
      setSyncNotice({
        kind: 'ok',
        text: `${engineLabel}: сгенерировано ${okCount} ${okCount === 1 ? 'предмет' : okCount < 5 ? 'предмета' : 'предметов'}. Доступны в меню «Заменить».`,
      });
    } else if (okCount > 0) {
      setSyncNotice({
        kind: 'error',
        text: `${engineLabel}: готово ${okCount}, с ошибкой ${errCount}. ${lastError}`,
      });
    } else {
      setSyncNotice({
        kind: 'error',
        text: lastError,
      });
    }
  };

  const openRefinementEditor = (item: CustomCatalogItem) => {
    setRefiningItemId((cur) => {
      if (cur === item.id) return null;
      setRefinementDrafts((prev) =>
        prev[item.id] !== undefined
          ? prev
          : { ...prev, [item.id]: item.refinementNotes ?? '' }
      );
      return item.id;
    });
  };

  const handleResyncSingle = async (item: CustomCatalogItem, feedbackOverride?: string) => {
    if (anyBusy || deletingId) return;
    await runGeminiGenerationForItem(item, items, feedbackOverride, null);
  };

  const handleSyncSingleGlbToCloud = async (item: CustomCatalogItem) => {
    if (anyBusy || deletingId || !item.spec?.modelId) return;
    setSyncingCloudItemId(item.id);
    setSyncProgress(`Сохранение GLB в Firebase: ${item.title}…`);
    setSyncNotice(null);
    try {
      const result = await syncCatalogModelWithCloudFunction(item, {
        forceRetryUnavailable: true,
      });
      if (result.item !== item) {
        const nextList = latestItemsRef.current.map((it) =>
          it.id === result.item.id ? result.item : it
        );
        onItemsChange(nextList);
      }
      if (result.ok) {
        const viaStorage =
          result.via === 'cloud_function' || result.via === 'firebase_storage';
        setSyncNotice({
          kind: 'ok',
          text: result.alreadySynced
            ? `GLB «${item.title}» уже есть в Firebase и доступен без локального сервера.`
            : viaStorage
              ? `GLB «${item.title}» загружен в Firebase Storage — постоянная ссылка обновлена.`
              : `GLB «${item.title}» сохранён в Firebase — теперь модель работает без вашего сервера.`,
        });
      } else {
        setSyncNotice({
          kind: 'error',
          text: result.error || `Не удалось перенести GLB «${item.title}» в Firebase.`,
        });
      }
    } finally {
      setSyncingCloudItemId(null);
      setSyncProgress('');
    }
  };

  const handleBatchSyncGlbToCloud = async () => {
    if (anyBusy || deletingId) return;
    const queue = items.filter((it) => Boolean(it.spec?.modelId && !it.spec.glbStoredInCloud));
    if (queue.length === 0) {
      setSyncNotice({
        kind: 'ok',
        text: 'Все GLB-модели уже сохранены в Firebase.',
      });
      return;
    }

    setSyncingCloudAll(true);
    setSyncNotice(null);
    let working = [...latestItemsRef.current];
    let okCount = 0;
    let errCount = 0;
    let lastError = '';

    for (let i = 0; i < queue.length; i++) {
      const target = queue[i];
      setSyncingCloudItemId(target.id);
      setSyncProgress(`Firebase ${i + 1} из ${queue.length}: ${target.title}…`);
      const result = await syncCatalogModelWithCloudFunction(target, {
        forceRetryUnavailable: i === 0,
      });
      if (result.item !== target) {
        working = working.map((it) => (it.id === result.item.id ? result.item : it));
        onItemsChange(working);
      }
      if (result.ok) {
        okCount += 1;
      } else {
        errCount += 1;
        lastError = result.error || `Ошибка загрузки «${target.title}» в Firebase.`;
      }
    }

    setSyncingCloudAll(false);
    setSyncingCloudItemId(null);
    setSyncProgress('');

    if (errCount === 0) {
      setSyncNotice({
        kind: 'ok',
        text: `В Firebase сохранено ${okCount} ${okCount === 1 ? 'GLB-модель' : okCount < 5 ? 'GLB-модели' : 'GLB-моделей'}. Теперь они открываются без локального сервера.`,
      });
    } else if (okCount > 0) {
      setSyncNotice({
        kind: 'error',
        text: `В Firebase сохранено ${okCount}, не удалось ${errCount}. ${lastError}`,
      });
    } else {
      setSyncNotice({
        kind: 'error',
        text: lastError,
      });
    }
  };

  const handleDelete = async (item: CustomCatalogItem) => {
    if (deletingId || anyBusy) return;
    setDeletingId(item.id);
    try {
      await deleteCustomCatalogItem(item.id, item.spec?.modelId);
      onItemsChange(items.filter((it) => it.id !== item.id));
    } catch {
      setSyncNotice({
        kind: 'error',
        text: 'Не удалось удалить предмет. Проверьте соединение.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const syncedCount = items.length - unsyncedItems.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Каталог своих предметов интерьера"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-[1040px] flex-col border border-white/15 bg-[#161918] text-[#ecebe5] shadow-2xl"
      >
        {/* Top Header + Dual Batch Generation Actions */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-white/10 bg-[#131615] px-3.5 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-[#f3f2ed] sm:text-[15px]">
              {targetSceneObject
                ? `3D-замена предмета: ${targetSceneObject.label}`
                : 'Свой каталог и генерация 3D'}
            </h2>
            <p className="mt-0.5 text-[11px] text-[#9b9a92]">
              Для любого предмета можно выбрать генерацию через локальный 3D-сервер (GLB) или облачный Gemini (процедурная 3D-модель)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleBatchGeneratePending('glb')}
              disabled={anyBusy || loading || unsyncedItems.length === 0 || retryCountdownSec > 0}
              className={`flex items-center gap-1.5 whitespace-nowrap border px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                unsyncedItems.length > 0
                  ? 'border-[#89a692] bg-[#26382c] text-[#f0f7f2] hover:bg-[#314839]'
                  : 'border-white/12 bg-[#1e2220] text-[#b4c2b8]'
              }`}
              title="Сгенерировать все ожидающие предметы через локальный 3D-сервер (GLB)"
            >
              {syncingAllEngine === 'glb' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#a8cbb3]" />
              ) : (
                <Box className="h-3.5 w-3.5 text-[#a8cbb3]" />
              )}
              <span>
                {syncingAllEngine === 'glb'
                  ? 'GLB…'
                  : unsyncedItems.length > 0
                    ? `Новые → GLB (${unsyncedItems.length})`
                    : 'Новые → GLB'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleBatchGeneratePending('gemini')}
              disabled={anyBusy || loading || unsyncedItems.length === 0}
              className={`flex items-center gap-1.5 whitespace-nowrap border px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                unsyncedItems.length > 0
                  ? 'border-[#7c94a8] bg-[#1f2c36] text-[#eef5fa] hover:bg-[#293a47]'
                  : 'border-white/12 bg-[#1e2220] text-[#b4c2b8]'
              }`}
              title="Сгенерировать все ожидающие предметы через Gemini (процедурная 3D-модель)"
            >
              {syncingAllEngine === 'gemini' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#a6c4db]" />
              ) : (
                <Layers className="h-3.5 w-3.5 text-[#a6c4db]" />
              )}
              <span>
                {syncingAllEngine === 'gemini'
                  ? 'Gemini…'
                  : unsyncedItems.length > 0
                    ? `Новые → Gemini (${unsyncedItems.length})`
                    : 'Новые → Gemini'}
              </span>
            </button>

            {unsyncedGlbCloudItems.length > 0 && (
              <button
                type="button"
                onClick={() => void handleBatchSyncGlbToCloud()}
                disabled={anyBusy || loading}
                className="flex items-center gap-1.5 whitespace-nowrap border border-[#7c9d89] bg-[#1e2f26] px-2.5 py-1.5 text-[11px] font-semibold text-[#e7f6ec] transition-colors hover:bg-[#283e32] disabled:cursor-not-allowed disabled:opacity-45"
                title="Скопировать готовые GLB-модели в Firebase, чтобы они открывались без локального 3D-сервера"
              >
                {syncingCloudAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#a3d4b5]" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5 text-[#a3d4b5]" />
                )}
                <span>
                  {syncingCloudAll
                    ? 'В Firebase…'
                    : `В Firebase (${unsyncedGlbCloudItems.length})`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center border border-white/10 bg-[#1c201e] text-[#a7a59d] transition-colors hover:border-white/25 hover:text-white"
              aria-label="Закрыть окно каталога"
              title="Закрыть (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Furniture 3D GPU Server Health Strip */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#151917] px-3.5 py-1.5 text-[11px] sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 ${
                healthChecking
                  ? 'bg-[#b7b4a8]'
                  : health?.ok
                    ? health.busy
                      ? 'bg-[#e4b468]'
                      : 'bg-[#7dc094]'
                    : 'bg-[#c97a7a]'
              }`}
            />
            <span className="truncate text-[#d5dad6]">
              {healthChecking && !health
                ? 'Проверка 3D-сервера (Furniture 3D API)…'
                : health?.ok
                  ? [
                      health.busy
                        ? '3D-сервер занят задачей (следующий запрос встанет в очередь)'
                        : '3D-сервер готов',
                      health.gpu || null,
                      health.vramFreeMb !== undefined
                        ? `свободно ${health.vramFreeMb} МБ VRAM`
                        : null,
                      health.backend || null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : health?.error ||
                    '3D-сервер не настроен (укажите FURNITURE_3D_API_URL и FURNITURE_3D_API_TOKEN в настройках сервера).'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void refreshHealth()}
            disabled={healthChecking}
            className="flex shrink-0 items-center gap-1 border border-white/10 bg-[#1d211f] px-2 py-0.5 text-[10px] text-[#b8c4bc] transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-2.5 w-2.5 ${healthChecking ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
        </div>

        {/* Live Progress / Result / 429 Retry-After Banner */}
        {(syncProgress || syncNotice || loadError || retryCountdownSec > 0) && (
          <div
            className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2 text-[11.5px] ${
              loadError || syncNotice?.kind === 'error'
                ? 'border-[#b86f6f]/35 bg-[#261919] text-[#f2c8c8]'
                : 'border-[#7a9181]/35 bg-[#1b241e] text-[#d5e7da]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {syncProgress ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#9cb8a4]" />
              ) : loadError || syncNotice?.kind === 'error' ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#e09393]" />
              ) : (
                <Check className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
              )}
              <span className="min-w-0 leading-snug">
                {syncProgress || loadError || syncNotice?.text}
                {retryCountdownSec > 0 && !syncProgress && (
                  <span className="font-mono-nums ml-2 text-[#f0d095]">
                    (повтор через {retryCountdownSec} с)
                  </span>
                )}
              </span>
            </div>
            {syncNotice && !syncProgress && (
              <button
                type="button"
                onClick={() => setSyncNotice(null)}
                className="shrink-0 text-[10.5px] opacity-75 hover:opacity-100"
              >
                Скрыть
              </button>
            )}
          </div>
        )}

        {/* Main 2-Column Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain lg:grid lg:grid-cols-[378px_1fr] lg:overflow-hidden">
          {/* LEFT: Add New Custom Item + Engine Choice (GLB or Gemini) */}
          <form
            onSubmit={handleCreateAndGenerate}
            className="flex shrink-0 flex-col gap-3 border-b border-white/10 bg-[#151817] p-4 lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-b-0"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold tracking-wide text-[#aebcb2] uppercase">
                {targetSceneObject ? `Новая модель для «${targetSceneObject.label}»` : 'Новый предмет'}
              </h3>
              <span className="text-[10px] text-[#7f8781]">
                Сохраняется в облако
              </span>
            </div>

            {/* Object Type Selector (All 11 Types) */}
            <div>
              <label
                htmlFor="catalog-item-type"
                className="mb-1 block text-[11px] font-medium text-[#c9c7bf]"
              >
                Тип предмета
              </label>
              <select
                id="catalog-item-type"
                value={formType}
                onChange={(e) => setFormType(e.target.value as EditableObjectType)}
                className="w-full border border-white/15 bg-[#1c201e] px-2.5 py-2 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
              >
                {EDITABLE_TYPE_ORDER.map((t) => (
                  <option key={t} value={t} className="bg-[#1c201e] text-[#f0efec]">
                    {EDITABLE_TYPE_META[t].label}
                  </option>
                ))}
              </select>
            </div>

            {/* Item Name */}
            <div>
              <label
                htmlFor="catalog-item-title"
                className="mb-1 block text-[11px] font-medium text-[#c9c7bf]"
              >
                Название
              </label>
              <input
                id="catalog-item-title"
                type="text"
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Например: Диван Милан светлое букле"
                className="w-full border border-white/15 bg-[#1c201e] px-2.5 py-2 text-xs text-[#f0efec] placeholder-[#727672] outline-none focus:border-[#7a9181]"
              />
            </div>

            {/* Free-Text Dimensions & Extra Parameters */}
            <div>
              <label
                htmlFor="catalog-item-specs"
                className="mb-1 block text-[11px] font-medium text-[#c9c7bf]"
              >
                Размеры и доп. параметры (свободный текст)
              </label>
              <textarea
                id="catalog-item-specs"
                rows={4}
                maxLength={1200}
                value={specsText}
                onChange={(e) => setSpecsText(e.target.value)}
                placeholder="Например: 230×105×82 см, высота сиденья 44 см, ткань молочное букле, тонкие чёрные ножки 14 см, модульный..."
                className="w-full resize-y border border-white/15 bg-[#1c201e] px-2.5 py-2 text-xs leading-relaxed text-[#f0efec] placeholder-[#727672] outline-none focus:border-[#7a9181]"
              />
              <p className="mt-1 text-[10px] text-[#838b85]">
                ИИ сам распознает габариты (см/мм/м), фактуру, цвет фурнитуры и любые пометки.
              </p>
            </div>

            {/* Multi-Photo Uploader (1–4 images) */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#c9c7bf]">
                  Фотографии предмета ({draftPhotos.length}/4)
                </span>
                {draftPhotos.length > 0 && (
                  <span className="text-[10px] text-[#8d9d92]">
                    Клик — выбрать фронтальное фото
                  </span>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFiles(true);
                }}
                onDragLeave={() => setIsDraggingFiles(false)}
                onDrop={handleDrop}
                onClick={() => draftPhotos.length < 4 && fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 border border-dashed px-3 py-4 text-center transition-colors ${
                  draftPhotos.length >= 4
                    ? 'cursor-default border-white/10 bg-[#191c1b] opacity-60'
                    : isDraggingFiles
                      ? 'border-[#89a692] bg-[#212c25]'
                      : 'border-white/20 bg-[#1a1e1c] hover:border-[#7a9181] hover:bg-[#1f2421]'
                }`}
              >
                {isCompressing ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[#9cb8a4]" />
                ) : (
                  <ImagePlus className="h-5 w-5 text-[#9cb8a4]" />
                )}
                <div className="text-[11px] font-medium text-[#e4e2db]">
                  {isCompressing
                    ? 'Сжатие фотографий…'
                    : draftPhotos.length >= 4
                      ? 'Загружено максимум 4 фото'
                      : 'Нажмите или перетащите фото сюда'}
                </div>
                <div className="text-[10px] text-[#838b85]">
                  JPEG, PNG, WebP · автопроверка лимита 15 МБ
                </div>
              </div>

              {draftPhotos.length > 0 && (
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {draftPhotos.map((photo, idx) => {
                    const isFrontal = draftPreferredIdx === idx;
                    return (
                      <div
                        key={idx}
                        className={`group relative aspect-[4/3] overflow-hidden border ${
                          isFrontal
                            ? 'border-[#89b597]'
                            : 'border-white/12 hover:border-white/30'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleFrontalPhoto(idx)}
                          className="h-full w-full"
                          title={
                            isFrontal
                              ? 'Фронтальное фото (нажмите, чтобы снять выбор)'
                              : 'Выбрать как фронтальное фото для 3D-генерации'
                          }
                        >
                          <img
                            src={photo.thumbnailDataUrl}
                            alt={`Фото ${idx + 1}`}
                            className="h-full w-full object-cover"
                          />
                        </button>
                        {isFrontal && (
                          <span className="pointer-events-none absolute top-0.5 left-0.5 bg-[#18281e]/92 px-1 py-0.5 text-[8.5px] font-semibold text-[#b9e2c5]">
                            Фронт
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveDraftPhoto(idx)}
                          className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center bg-black/80 text-white/80 hover:bg-[#5c2525] hover:text-white"
                          aria-label="Удалить фото"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {formError && (
              <div className="border border-[#c47c7c]/40 bg-[#261919] px-2.5 py-1.5 text-[11px] text-[#f0c5c5]">
                {formError}
              </div>
            )}

            {/* Generation Engine Selector (Always Explicit) */}
            <div>
              <span className="mb-1 block text-[11px] font-medium text-[#c9c7bf]">
                Способ генерации 3D
              </span>
              <div
                className="grid grid-cols-2 gap-1 bg-[#111413] p-1 border border-white/10"
                role="radiogroup"
                aria-label="Способ генерации 3D"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={formEngine === 'glb'}
                  onClick={() => setFormEngine('glb')}
                  disabled={anyBusy || isSaving}
                  className={`flex items-center justify-center gap-1.5 whitespace-nowrap px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                    formEngine === 'glb'
                      ? 'border border-[#89a692] bg-[#25362b] text-[#f2faf5]'
                      : 'border border-transparent text-[#9ea6a0] hover:text-white'
                  }`}
                >
                  <Box className="h-3.5 w-3.5 shrink-0" />
                  <span>GLB (сервер)</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={formEngine === 'gemini'}
                  onClick={() => setFormEngine('gemini')}
                  disabled={anyBusy || isSaving}
                  className={`flex items-center justify-center gap-1.5 whitespace-nowrap px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                    formEngine === 'gemini'
                      ? 'border border-[#7c94a8] bg-[#1f2c36] text-[#eff6fc]'
                      : 'border border-transparent text-[#9ea6a0] hover:text-white'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  <span>Gemini (3D)</span>
                </button>
              </div>
              <p className="mt-1 text-[10px] leading-snug text-[#848d87]">
                {formEngine === 'glb'
                  ? 'Локальный GPU-сервер: строит реальный 3D-меш GLB по фото, размерам и правкам.'
                  : 'Облачный Gemini: собирает процедурную 3D-модель по фото, размерам и правкам.'}
              </p>
            </div>

            <div className="mt-auto flex flex-col gap-1.5">
              <button
                type="submit"
                disabled={
                  isSaving ||
                  isCompressing ||
                  anyBusy ||
                  (formEngine === 'glb' && retryCountdownSec > 0)
                }
                className={`flex items-center justify-center gap-2 border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                  formEngine === 'glb'
                    ? 'border-[#89a692] bg-[#283b2f] text-[#eef7f1] hover:bg-[#334d3d] hover:text-white'
                    : 'border-[#7c94a8] bg-[#20303b] text-[#eef5fa] hover:bg-[#2a3f4d] hover:text-white'
                }`}
              >
                {isSaving || Boolean(generatingGlbItemId) || Boolean(syncingItemId) ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : formEngine === 'glb' ? (
                  <Box className="h-3.5 w-3.5" />
                ) : (
                  <Layers className="h-3.5 w-3.5" />
                )}
                <span>
                  {generatingGlbItemId
                    ? 'Генерация GLB…'
                    : syncingItemId
                      ? 'Генерация Gemini…'
                      : isSaving
                        ? 'Сохранение…'
                        : targetSceneObject
                          ? formEngine === 'glb'
                            ? 'Сгенерировать GLB и заменить'
                            : 'Сгенерировать в Gemini и заменить'
                          : formEngine === 'glb'
                            ? 'Создать и сгенерировать (GLB)'
                            : 'Создать и сгенерировать (Gemini)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleAddOnlySubmit()}
                disabled={isSaving || isCompressing || anyBusy}
                className="flex items-center justify-center gap-1.5 border border-white/12 bg-[#1c211f] px-3 py-1.5 text-[11px] font-medium text-[#c8cfc9] transition-colors hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-55"
              >
                <Plus className="h-3 w-3" />
                <span>Только добавить в список</span>
              </button>
            </div>
          </form>

          {/* RIGHT: All 11 Types Filter + List of Added Items */}
          <div className="flex shrink-0 flex-col bg-[#141715] lg:min-h-0 lg:overflow-hidden">
            {/* Type Filter Strip (All 11 Types Always Visible) */}
            <div className="shrink-0 border-b border-white/10 bg-[#161918] px-3.5 py-2.5">
              <div className="mb-2 flex items-center justify-between gap-2 text-[10.5px]">
                <span className="font-semibold tracking-wide text-[#aebcb2] uppercase">
                  Все типы ({EDITABLE_TYPE_ORDER.length}) · Предметов: {totalCatalogCount}
                </span>
                <div className="flex items-center gap-2">
                  {hiddenBuiltInProducts.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRestoreAllHiddenBuiltIns}
                      className="inline-flex items-center gap-1 border border-white/15 bg-[#1b201e] px-1.5 py-0.5 text-[9.5px] font-medium text-[#b9cfc0] transition-colors hover:border-[#7a9181] hover:text-white"
                      title="Вернуть скрытые эталонные модели обратно в список"
                    >
                      <Eye className="h-2.5 w-2.5" />
                      <span>Скрытые ({hiddenBuiltInProducts.length})</span>
                    </button>
                  )}
                  <span className="text-[#8d9d92]">
                    В 3D: {syncedCount + builtInProducts.length} · Ожидают: {unsyncedItems.length}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setFilterType('all')}
                  className={`border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                    filterType === 'all'
                      ? 'border-[#7a9181] bg-[#243028] text-white'
                      : 'border-white/10 bg-[#1b1f1d] text-[#a9a79f] hover:border-white/25 hover:text-white'
                  }`}
                >
                  Все ({totalCatalogCount})
                </button>
                {EDITABLE_TYPE_ORDER.map((t) => {
                  const count = countByType.get(t) ?? 0;
                  const active = filterType === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setFilterType(t)}
                      className={`border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                        active
                          ? 'border-[#7a9181] bg-[#243028] text-white'
                          : count > 0
                            ? 'border-white/14 bg-[#1c211e] text-[#d6dcd7] hover:border-white/30 hover:text-white'
                            : 'border-white/8 bg-[#181b1a] text-[#7c7e7a] hover:border-white/20 hover:text-[#b5b4ad]'
                      }`}
                    >
                      {EDITABLE_TYPE_META[t].shortLabel}
                      {count > 0 && (
                        <span className="font-mono-nums ml-1 text-[#9cb8a4]">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Catalog List */}
            <div className="p-3.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
              {loading ? (
                <div className="flex h-48 items-center justify-center gap-2 text-xs text-[#9b9a92]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#9cb8a4]" />
                  <span>Загрузка списка предметов…</span>
                </div>
              ) : filteredGroups.length === 0 ? (
                <div className="flex h-52 flex-col items-center justify-center border border-dashed border-white/10 bg-[#171a19] px-6 text-center">
                  <p className="text-xs font-medium text-[#d4d2cb]">
                    {filterType === 'all'
                      ? 'Пока нет добавленных предметов'
                      : `В категории «${EDITABLE_TYPE_META[filterType].label}» пока нет своих предметов`}
                  </p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-[#868b86]">
                    Загрузите 1–4 фото, укажите размеры и выберите способ генерации (GLB или Gemini) в форме слева — предмет сразу появится в 3D-меню «Заменить».
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredGroups.map((grp) => (
                    <section key={grp.type} className="space-y-2">
                      <div className="flex items-center justify-between border-b border-white/8 pb-1">
                        <h4 className="text-[11px] font-semibold tracking-wide text-[#9db4a4] uppercase">
                          {grp.label}
                        </h4>
                        <span className="font-mono-nums text-[10px] text-[#7e8781]">
                          {grp.entries.length + grp.builtInEntries.length}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {grp.builtInEntries.map((variant) => {
                          const photos =
                            variant.galleryPhotos && variant.galleryPhotos.length > 0
                              ? variant.galleryPhotos
                              : variant.thumbnailUrl
                                ? [variant.thumbnailUrl]
                                : [];
                          const activePhotoIdx = cardPreferredIdx[variant.id] ?? 0;
                          const mainPhoto = photos[activePhotoIdx] ?? photos[0] ?? '';
                          const override = getBuiltInVariantOverride(variant.id);
                          const hasCustomFinish = Boolean(
                            override && (override.metalHex || override.primaryHex)
                          );
                          const activeHex = normalizeColorHex(variant.metalHex, '#e6ebef');
                          const isCloning = cloningBuiltInId === variant.id;
                          const canReplaceTarget = Boolean(
                            targetSceneObject &&
                              targetSceneObject.type === variant.type &&
                              onReplaceSceneVariant
                          );

                          return (
                            <article
                              key={variant.id}
                              className="flex flex-col border border-white/10 bg-[#191d1b] transition-colors"
                            >
                              <div className="flex flex-col gap-2.5 p-2.5 sm:flex-row">
                                {/* Thumbnail + photo strip (identical geometry to custom catalog cards) */}
                                <div className="flex shrink-0 flex-col gap-1 sm:w-[114px]">
                                  <div className="relative h-24 w-full overflow-hidden border border-white/12 bg-white sm:h-[78px]">
                                    {mainPhoto && (
                                      <img
                                        src={mainPhoto}
                                        alt={variant.label}
                                        className="h-full w-full object-contain p-1"
                                      />
                                    )}
                                    {photos.length > 1 && (
                                      <span className="font-mono-nums absolute right-1 bottom-1 bg-black/80 px-1.5 py-0.5 text-[9.5px] font-medium text-[#e4e2db]">
                                        {photos.length} фото
                                      </span>
                                    )}
                                  </div>
                                  {photos.length > 1 && (
                                    <div className="grid grid-cols-4 gap-0.5">
                                      {photos.map((pUrl, pIdx) => {
                                        const isFront = cardPreferredIdx[variant.id] === pIdx;
                                        return (
                                          <button
                                            key={pIdx}
                                            type="button"
                                            disabled={anyBusy}
                                            onClick={() =>
                                              setCardPreferredIdx((prev) => ({
                                                ...prev,
                                                [variant.id]: isFront ? undefined : pIdx,
                                              }))
                                            }
                                            className={`relative aspect-square overflow-hidden border bg-white ${
                                              isFront
                                                ? 'border-[#89b597]'
                                                : 'border-white/10 opacity-80 hover:opacity-100'
                                            }`}
                                            title={
                                              isFront
                                                ? `Фото ${pIdx + 1} выбрано фронтальным (клик — снять)`
                                                : `Просмотреть / сделать фото ${pIdx + 1} фронтальным для GLB`
                                            }
                                          >
                                            <img
                                              src={pUrl}
                                              alt={`Ракурс ${pIdx + 1}`}
                                              className="h-full w-full object-contain p-0.5"
                                            />
                                            {isFront && (
                                              <span className="absolute inset-x-0 bottom-0 bg-[#1a2d21]/90 text-center text-[7px] font-bold text-[#b8e2c5]">
                                                ФР
                                              </span>
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>

                                {/* Content (1:1 unified layout with custom items) */}
                                <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
                                  <div>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <h5 className="truncate text-xs font-semibold text-[#f2f1ec]">
                                        {variant.label}
                                      </h5>

                                      {isCloning ? (
                                        <span className="flex items-center gap-1 text-[10px] font-semibold text-[#c0e4ca]">
                                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                          Генерация GLB…
                                        </span>
                                      ) : (
                                        <span
                                          className="flex items-center gap-1 text-[10px] font-semibold text-[#9fd0ae]"
                                          title="Встроенная эталонная 3D-модель с точными инженерными размерами"
                                        >
                                          <Layers className="h-2.5 w-2.5" />
                                          Эталон · В 3D
                                        </span>
                                      )}
                                    </div>

                                    {variant.specsText && (
                                      <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#aaa9a1]">
                                        {variant.specsText}
                                      </p>
                                    )}
                                  </div>

                                  {/* Finish/Color Swatches + Unified Dimensions + Actions */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                    <div className="flex min-w-0 items-center gap-2">
                                      <div className="flex shrink-0 items-center gap-1">
                                        {BUILTIN_METAL_FINISH_PRESETS.map((preset) => {
                                          const isActive =
                                            preset.id === 'chrome'
                                              ? !hasCustomFinish
                                              : activeHex === preset.hex;
                                          return (
                                            <button
                                              key={preset.id}
                                              type="button"
                                              disabled={anyBusy}
                                              onClick={() =>
                                                handleBuiltInFinishPreset(variant.id, preset)
                                              }
                                              className={`h-[18px] w-[18px] shrink-0 border transition-transform hover:scale-105 ${
                                                isActive
                                                  ? 'border-white ring-1 ring-[#89b597]'
                                                  : 'border-white/25 hover:border-white/80'
                                              }`}
                                              style={{ backgroundColor: preset.hex }}
                                              title={`Отделка: ${preset.label}`}
                                              aria-label={`${preset.label} (${variant.label})`}
                                            />
                                          );
                                        })}
                                        <label
                                          className="relative h-[18px] w-[18px] shrink-0 cursor-pointer border border-white/25 transition-transform hover:scale-105 hover:border-white/80 focus-within:border-white"
                                          style={{ backgroundColor: activeHex }}
                                          title={`Свой цвет: ${activeHex.toUpperCase()} — кликните, чтобы выбрать оттенок`}
                                        >
                                          <input
                                            type="color"
                                            value={activeHex}
                                            disabled={anyBusy}
                                            onChange={(e) =>
                                              handleBuiltInCustomColor(variant.id, e.target.value)
                                            }
                                            aria-label={`Свой цвет (${variant.label})`}
                                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                                          />
                                        </label>
                                        {hasCustomFinish && (
                                          <button
                                            type="button"
                                            onClick={() => handleResetBuiltInFinish(variant.id)}
                                            disabled={anyBusy}
                                            className="flex h-[18px] w-[18px] shrink-0 items-center justify-center border border-white/15 bg-[#1e2220] text-[#b4c2b8] transition-colors hover:border-white/45 hover:text-white disabled:opacity-45"
                                            title="Сбросить отделку к исходному хрому"
                                            aria-label={`Сбросить отделку для ${variant.label}`}
                                          >
                                            <RotateCcw className="h-2.5 w-2.5" />
                                          </button>
                                        )}
                                      </div>

                                      {variant.dimensionsM && (
                                        <span className="font-mono-nums shrink-0 border border-white/10 bg-[#202422] px-1.5 py-0.5 text-[9.5px] text-[#bfd1c4]">
                                          {formatDimensionsCm(variant.dimensionsM)}
                                        </span>
                                      )}
                                      <span className="truncate text-[10px] text-[#8d9d92]">
                                        {variant.subtitle}
                                      </span>
                                    </div>

                                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                                      {canReplaceTarget && targetSceneObject && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onReplaceSceneVariant?.(targetSceneObject.id, variant)
                                          }
                                          disabled={anyBusy}
                                          className="flex items-center gap-1 whitespace-nowrap border border-[#96bfa3] bg-[#2a4233] px-2 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-[#355541] disabled:opacity-45"
                                          title={`Заменить выбранный предмет «${targetSceneObject.label}»`}
                                        >
                                          <Check className="h-2.5 w-2.5" />
                                          <span>Заменить</span>
                                        </button>
                                      )}
                                      {onPlaceVariantInScene && (
                                        <button
                                          type="button"
                                          onClick={() => onPlaceVariantInScene(variant)}
                                          disabled={anyBusy}
                                          className="flex items-center gap-1 whitespace-nowrap border border-[#73917c] bg-[#223228] px-2 py-1 text-[10px] font-medium text-[#e4f1e8] transition-colors hover:border-[#95b89f] hover:bg-[#2c4234] hover:text-white disabled:opacity-45"
                                          title="Установить этот предмет в 3D-интерьер"
                                        >
                                          <Plus className="h-2.5 w-2.5" />
                                          <span>В интерьер</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => void handleCloneBuiltInToGlb(variant)}
                                        disabled={anyBusy}
                                        className="flex items-center gap-1 whitespace-nowrap border border-white/12 bg-[#202422] px-2 py-1 text-[10px] font-medium text-[#c9d3cc] transition-colors hover:border-[#7a9181] hover:bg-[#26312a] hover:text-white disabled:opacity-45"
                                        title="Создать пользовательскую GLB-копию по этим фото (можно будет править и перегенерировать)"
                                      >
                                        {isCloning ? (
                                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                        ) : (
                                          <Box className="h-2.5 w-2.5" />
                                        )}
                                        <span>GLB</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleHideBuiltIn(variant.id)}
                                        disabled={anyBusy}
                                        className="flex items-center justify-center border border-[#7c4848]/55 bg-[#2a1a1a] px-1.5 py-1 text-[#d79b9b] transition-colors hover:border-[#b06060] hover:bg-[#3a2020] hover:text-[#ffd6d6] disabled:opacity-45"
                                        title="Скрыть встроенный предмет из списка (можно вернуть кнопкой «Скрытые»)"
                                        aria-label={`Скрыть ${variant.label}`}
                                      >
                                        <EyeOff className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                        {grp.entries.map((item) => {
                          const isGeminiBusy = syncingItemId === item.id;
                          const isGlbBusy = generatingGlbItemId === item.id;
                          const isCloudBusy =
                            syncingCloudItemId === item.id || bgSyncingItemIds.has(item.id);
                          const isDeleting = deletingId === item.id;
                          const isRefining = refiningItemId === item.id;
                          const draftNote =
                            refinementDrafts[item.id] ?? item.refinementNotes ?? '';
                          const shapeSummary = formatShapeSummary(item.spec);
                          const hasGlb = Boolean(item.spec?.modelId);
                          const hasStorageUrl = Boolean(
                            item.spec?.modelUrl && isFirebaseStorageGlbUrl(item.spec.modelUrl)
                          );
                          const isGlbInCloud = Boolean(
                            item.spec?.modelId && (item.spec.glbStoredInCloud || hasStorageUrl)
                          );
                          const activeCardPref = Object.prototype.hasOwnProperty.call(
                            cardPreferredIdx,
                            item.id
                          )
                            ? cardPreferredIdx[item.id]
                            : item.preferredPhotoIndex;
                          const canReplaceTarget = Boolean(
                            targetSceneObject &&
                              targetSceneObject.type === item.type &&
                              item.status === 'synced' &&
                              onReplaceSceneObject
                          );

                          return (
                            <article
                              key={item.id}
                              className={`flex flex-col border bg-[#191d1b] transition-colors ${
                                isRefining ? 'border-[#7a9181]/70' : 'border-white/10'
                              }`}
                            >
                              <div className="flex flex-col gap-2.5 p-2.5 sm:flex-row">
                                {/* Thumbnail + photo count */}
                                <div className="flex shrink-0 flex-col gap-1 sm:w-[114px]">
                                  <div className="relative h-24 w-full overflow-hidden border border-white/12 bg-[#131615] sm:h-[78px]">
                                    <img
                                      src={item.thumbnailUrl}
                                      alt={item.title}
                                      className="h-full w-full object-cover"
                                    />
                                    {item.photos.length > 1 && (
                                      <span className="font-mono-nums absolute right-1 bottom-1 bg-black/80 px-1.5 py-0.5 text-[9.5px] font-medium text-[#e4e2db]">
                                        {item.photos.length} фото
                                      </span>
                                    )}
                                  </div>
                                  {item.photos.length > 1 && (
                                    <div className="grid grid-cols-4 gap-0.5">
                                      {item.photos.map((pUrl, pIdx) => {
                                        const isFront = activeCardPref === pIdx;
                                        return (
                                          <button
                                            key={pIdx}
                                            type="button"
                                            disabled={anyBusy}
                                            onClick={() =>
                                              setCardPreferredIdx((prev) => ({
                                                ...prev,
                                                [item.id]: isFront ? undefined : pIdx,
                                              }))
                                            }
                                            className={`relative aspect-square overflow-hidden border ${
                                              isFront
                                                ? 'border-[#89b597]'
                                                : 'border-white/10 opacity-75 hover:opacity-100'
                                            }`}
                                            title={
                                              isFront
                                                ? `Фото ${pIdx + 1} выбрано фронтальным (клик — снять)`
                                                : `Сделать фото ${pIdx + 1} фронтальным для GLB`
                                            }
                                          >
                                            <img
                                              src={pUrl}
                                              alt={`Ракурс ${pIdx + 1}`}
                                              className="h-full w-full object-cover"
                                            />
                                            {isFront && (
                                              <span className="absolute inset-x-0 bottom-0 bg-[#1a2d21]/90 text-center text-[7px] font-bold text-[#b8e2c5]">
                                                ФР
                                              </span>
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>

                                {/* Content */}
                                <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
                                  <div>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <h5 className="truncate text-xs font-semibold text-[#f2f1ec]">
                                        {item.title}
                                      </h5>

                                      {/* Engine & Status Label */}
                                      {isGlbBusy ? (
                                        <span className="flex items-center gap-1 text-[10px] font-semibold text-[#c0e4ca]">
                                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                          Генерация GLB…
                                        </span>
                                      ) : isCloudBusy ? (
                                        <span className="flex items-center gap-1 text-[10px] font-semibold text-[#b4dfbe]">
                                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                          В Firebase…
                                        </span>
                                      ) : isGeminiBusy ? (
                                        <span className="flex items-center gap-1 text-[10px] font-semibold text-[#b8d4ea]">
                                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                          Генерация Gemini…
                                        </span>
                                      ) : item.status === 'synced' ? (
                                        <span
                                          className={`flex items-center gap-1 text-[10px] font-semibold ${
                                            hasGlb
                                              ? isGlbInCloud
                                                ? 'text-[#9fd0ae]'
                                                : 'text-[#d9c38d]'
                                              : 'text-[#9ec2de]'
                                          }`}
                                          title={
                                            hasGlb
                                              ? hasStorageUrl
                                                ? 'GLB хранится в Firebase Storage по постоянной ссылке'
                                                : isGlbInCloud
                                                  ? 'GLB сохранён в Firebase и работает без локального сервера'
                                                  : 'GLB пока только на вашем сервере — нажмите «В Firebase» для облачной копии'
                                              : 'Процедурная 3D-модель Gemini (в Firebase)'
                                          }
                                        >
                                          {hasGlb ? (
                                            isGlbInCloud ? (
                                              <Cloud className="h-2.5 w-2.5" />
                                            ) : (
                                              <Box className="h-2.5 w-2.5" />
                                            )
                                          ) : (
                                            <Layers className="h-2.5 w-2.5" />
                                          )}
                                          {hasGlb
                                            ? hasStorageUrl
                                              ? 'GLB · Storage'
                                              : isGlbInCloud
                                                ? 'GLB · Firebase'
                                                : 'GLB · Сервер'
                                            : 'Gemini · В 3D'}
                                        </span>
                                      ) : item.status === 'error' ? (
                                        <span className="flex items-center gap-1 text-[10px] font-semibold text-[#f0b4b4]">
                                          <AlertCircle className="h-2.5 w-2.5" />
                                          Ошибка
                                        </span>
                                      ) : (
                                        <span className="flex items-center gap-1 text-[10px] font-semibold text-[#e6c88e]">
                                          <Clock className="h-2.5 w-2.5" />
                                          Ожидает
                                        </span>
                                      )}
                                    </div>

                                    {item.specsText && (
                                      <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#aaa9a1]">
                                        {item.specsText}
                                      </p>
                                    )}

                                    {item.refinementNotes && !isRefining && (
                                      <p className="mt-1 line-clamp-1 text-[10.5px] leading-snug text-[#9cb8a4]">
                                        Правка: {item.refinementNotes}
                                      </p>
                                    )}

                                    {item.errorMessage && (
                                      <p className="mt-1 text-[10.5px] leading-snug text-[#e8a3a3]">
                                        {item.errorMessage}
                                      </p>
                                    )}
                                  </div>

                                  {/* GLB Metrics + Zero-Inference Yaw Controls */}
                                  {item.spec?.modelId && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#151817] px-2 py-1">
                                      <div className="font-mono-nums flex flex-wrap items-center gap-1.5 text-[9.5px] text-[#b4c7ba]">
                                        {item.spec.dimensionsM && (
                                          <span>{formatDimensionsCm(item.spec.dimensionsM)}</span>
                                        )}
                                        {item.spec.triangleCount !== undefined && (
                                          <span>
                                            · {item.spec.triangleCount.toLocaleString('ru-RU')} треуг.
                                          </span>
                                        )}
                                        {item.spec.fileSizeBytes !== undefined && (
                                          <span>· {formatFileSizeRu(item.spec.fileSizeBytes)}</span>
                                        )}
                                        {item.spec.generationTimeSec !== undefined && (
                                          <span className="text-[#85948a]">
                                            · {item.spec.generationTimeSec} с
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  {/* Synced 3D Recipe Swatches + Actions */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                    {item.spec ? (
                                      <div className="flex min-w-0 items-center gap-2">
                                        <div className="flex shrink-0 items-center gap-1">
                                          {getModelColorSlots(item.spec).map((slot) => {
                                            const liveHex =
                                              draftSwatchColors[`${item.id}:${slot.id}`] ?? slot.hex;
                                            return (
                                              <label
                                                key={slot.id}
                                                className="relative h-[18px] w-[18px] shrink-0 cursor-pointer border border-white/25 transition-transform hover:scale-105 hover:border-white/80 focus-within:border-white"
                                                style={{ backgroundColor: liveHex }}
                                                title={`${slot.label}: ${liveHex.toUpperCase()} — кликните, чтобы изменить цвет`}
                                              >
                                                <input
                                                  type="color"
                                                  value={liveHex}
                                                  disabled={anyBusy || isDeleting}
                                                  onChange={(e) =>
                                                    handleColorSlotChange(
                                                      item.id,
                                                      slot.id,
                                                      slot.target,
                                                      e.target.value
                                                    )
                                                  }
                                                  aria-label={`${slot.label} (${item.title})`}
                                                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                                                />
                                              </label>
                                            );
                                          })}
                                          {item.spec.modelId && item.spec.glbStyle?.colorHex && (
                                            <button
                                              type="button"
                                              onClick={() => handleResetGlbColor(item.id)}
                                              disabled={anyBusy || isDeleting}
                                              className="flex h-[18px] w-[18px] shrink-0 items-center justify-center border border-white/15 bg-[#1e2220] text-[#b4c2b8] transition-colors hover:border-white/45 hover:text-white disabled:opacity-45"
                                              title="Сбросить цвет и вернуть исходную текстуру с фото"
                                              aria-label={`Сбросить цвет GLB для ${item.title}`}
                                            >
                                              <RotateCcw className="h-2.5 w-2.5" />
                                            </button>
                                          )}
                                        </div>
                                        {!item.spec.modelId && item.spec.dimensionsM && (
                                          <span className="font-mono-nums shrink-0 border border-white/10 bg-[#202422] px-1.5 py-0.5 text-[9.5px] text-[#bfd1c4]">
                                            {formatDimensionsCm(item.spec.dimensionsM)}
                                          </span>
                                        )}
                                        <span className="truncate text-[10px] text-[#8d9d92]">
                                          {item.spec.subtitle}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-[10px] text-[#7c807c]">
                                        Выберите «GLB» или «Gemini» для создания 3D-модели
                                      </span>
                                    )}

                                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                                      {canReplaceTarget && targetSceneObject && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onReplaceSceneObject?.(targetSceneObject.id, item)
                                          }
                                          disabled={anyBusy || isDeleting}
                                          className="flex items-center gap-1 whitespace-nowrap border border-[#96bfa3] bg-[#2a4233] px-2 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-[#355541] disabled:opacity-45"
                                          title={`Заменить выбранный предмет «${targetSceneObject.label}»`}
                                        >
                                          <Check className="h-2.5 w-2.5" />
                                          <span>Заменить</span>
                                        </button>
                                      )}
                                      {item.status === 'synced' && (
                                        <button
                                          type="button"
                                          onClick={() => onPlaceInScene(item)}
                                          disabled={anyBusy || isDeleting}
                                          className="flex items-center gap-1 whitespace-nowrap border border-[#73917c] bg-[#223228] px-2 py-1 text-[10px] font-medium text-[#e4f1e8] transition-colors hover:border-[#95b89f] hover:bg-[#2c4234] hover:text-white disabled:opacity-45"
                                          title="Добавить этот предмет в 3D-интерьер перед камерой"
                                        >
                                          <Plus className="h-2.5 w-2.5" />
                                          <span>В интерьер</span>
                                        </button>
                                      )}
                                      {hasGlb && !isGlbInCloud && (
                                        <button
                                          type="button"
                                          onClick={() => void handleSyncSingleGlbToCloud(item)}
                                          disabled={anyBusy || isDeleting}
                                          className="flex items-center gap-1 whitespace-nowrap border border-[#89a692]/75 bg-[#1e2d24] px-2 py-1 text-[10px] font-semibold text-[#d9f0e1] transition-colors hover:bg-[#293d31] hover:text-white disabled:opacity-45"
                                          title="Сохранить GLB-файл в Firebase, чтобы модель работала без локального сервера"
                                        >
                                          {isCloudBusy ? (
                                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                          ) : (
                                            <CloudUpload className="h-2.5 w-2.5" />
                                          )}
                                          <span>{isCloudBusy ? 'Firebase…' : 'В Firebase'}</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleGenerateGlbExisting(
                                            item,
                                            isRefining ? draftNote : undefined
                                          )
                                        }
                                        disabled={anyBusy || isDeleting || retryCountdownSec > 0}
                                        className={`flex items-center gap-1 whitespace-nowrap border px-2 py-1 text-[10px] font-semibold transition-colors disabled:opacity-45 ${
                                          hasGlb
                                            ? 'border-[#89a692] bg-[#24362a] text-[#e9f7ee] hover:bg-[#2f4737] hover:text-white'
                                            : 'border-white/14 bg-[#1d2320] text-[#c7d6cc] hover:border-[#89a692] hover:bg-[#243429] hover:text-white'
                                        }`}
                                        title={
                                          hasGlb
                                            ? 'Перегенерировать GLB-модель на локальном 3D-сервере (старая модель останется в сцене до загрузки новой)'
                                            : 'Сгенерировать GLB-модель через локальный 3D-сервер'
                                        }
                                      >
                                        {isGlbBusy ? (
                                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                        ) : (
                                          <Box className="h-2.5 w-2.5" />
                                        )}
                                        <span>{isGlbBusy ? 'GLB…' : 'GLB'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleResyncSingle(
                                            item,
                                            isRefining ? draftNote : undefined
                                          )
                                        }
                                        disabled={anyBusy || isDeleting}
                                        className={`flex items-center gap-1 whitespace-nowrap border px-2 py-1 text-[10px] font-semibold transition-colors disabled:opacity-45 ${
                                          item.status === 'synced' && !hasGlb
                                            ? 'border-[#7c94a8] bg-[#1f2d38] text-[#ebf4fc] hover:bg-[#2a3c4b] hover:text-white'
                                            : 'border-white/14 bg-[#1d2124] text-[#c3d0db] hover:border-[#7c94a8] hover:bg-[#1f2c36] hover:text-white'
                                        }`}
                                        title={
                                          item.status === 'synced' && !hasGlb
                                            ? 'Перегенерировать процедурную 3D-модель через Gemini'
                                            : 'Сгенерировать процедурную 3D-модель через Gemini'
                                        }
                                      >
                                        {isGeminiBusy ? (
                                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                        ) : (
                                          <Layers className="h-2.5 w-2.5" />
                                        )}
                                        <span>{isGeminiBusy ? 'Gemini…' : 'Gemini'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openRefinementEditor(item)}
                                        disabled={anyBusy || isDeleting}
                                        className={`flex items-center gap-1 whitespace-nowrap border px-1.5 py-1 text-[10px] font-medium transition-colors disabled:opacity-45 ${
                                          isRefining
                                            ? 'border-[#7c94a8] bg-[#22303b] text-white'
                                            : 'border-white/10 bg-[#1e2220] text-[#aebcb2] hover:border-white/25 hover:text-white'
                                        }`}
                                        title="Написать текстовые правки для перегенерации (GLB или Gemini)"
                                      >
                                        <MessageSquareText className="h-2.5 w-2.5" />
                                        <span>Правка</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDelete(item)}
                                        disabled={anyBusy || isDeleting}
                                        className="flex h-6 w-6 items-center justify-center border border-white/10 bg-[#251b1b] text-[#df9e9e] transition-colors hover:border-[#c47c7c]/60 hover:bg-[#3a2020] hover:text-white disabled:opacity-45"
                                        title="Удалить предмет из каталога"
                                        aria-label={`Удалить ${item.title}`}
                                      >
                                        {isDeleting ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <Trash2 className="h-3 w-3" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Inline Refinement / Regeneration Feedback Drawer */}
                              {isRefining && (
                                <div className="border-t border-white/10 bg-[#131715] px-2.5 py-2.5">
                                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                    <label
                                      htmlFor={`refine-note-${item.id}`}
                                      className="text-[10.5px] font-medium text-[#d5e0d8]"
                                    >
                                      Текстовые правки (что изменить в модели — для GLB и Gemini)
                                    </label>
                                    {shapeSummary && (
                                      <span className="text-[9.5px] text-[#829187]">
                                        Сейчас: {shapeSummary}
                                      </span>
                                    )}
                                  </div>

                                  <textarea
                                    id={`refine-note-${item.id}`}
                                    autoFocus
                                    rows={3}
                                    maxLength={1000}
                                    value={draftNote}
                                    onChange={(e) =>
                                      setRefinementDrafts((prev) => ({
                                        ...prev,
                                        [item.id]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                        e.preventDefault();
                                        if (hasGlb && retryCountdownSec === 0) {
                                          void handleGenerateGlbExisting(item, draftNote);
                                        } else {
                                          void handleResyncSingle(item, draftNote);
                                        }
                                      }
                                    }}
                                    placeholder="Например: добавь круглое чёрное окно барабана и панель управления; сделай 4 ровные ножки, цвет оливковый; или стекло только в верхней половине…"
                                    className="w-full resize-y border border-white/15 bg-[#1b201e] px-2.5 py-2 text-[11.5px] leading-relaxed text-[#f0efec] placeholder-[#727874] outline-none focus:border-[#7c94a8]"
                                  />

                                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[9.5px] text-[#7c847f]">
                                      GLB: цвет, фактура и размеры применяются сразу · Gemini: полная форма · Ctrl+Enter ({hasGlb ? 'GLB' : 'Gemini'})
                                    </span>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {draftNote.trim().length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setRefinementDrafts((prev) => ({
                                              ...prev,
                                              [item.id]: '',
                                            }))
                                          }
                                          disabled={anyBusy}
                                          className="px-1.5 py-1 text-[10px] text-[#8d9690] hover:text-white disabled:opacity-45"
                                        >
                                          Очистить
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setRefiningItemId(null)}
                                        disabled={anyBusy}
                                        className="border border-white/12 bg-[#1c201e] px-2.5 py-1 text-[10.5px] font-medium text-[#b5b4ad] transition-colors hover:border-white/25 hover:text-white disabled:opacity-45"
                                      >
                                        Отмена
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleGenerateGlbExisting(item, draftNote)}
                                        disabled={anyBusy || isDeleting || retryCountdownSec > 0}
                                        className="flex items-center gap-1.5 whitespace-nowrap border border-[#89a692]/70 bg-[#223127] px-2.5 py-1 text-[10.5px] font-semibold text-[#e6f4ea] transition-colors hover:bg-[#2d4134] disabled:opacity-45"
                                      >
                                        {isGlbBusy ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <Box className="h-3 w-3" />
                                        )}
                                        <span>
                                          {isGlbBusy
                                            ? 'Генерация GLB…'
                                            : hasGlb
                                              ? 'Перегенерировать (GLB)'
                                              : 'Сгенерировать (GLB)'}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleResyncSingle(item, draftNote)}
                                        disabled={anyBusy || isDeleting}
                                        className="flex items-center gap-1.5 whitespace-nowrap border border-[#7c94a8] bg-[#20303b] px-2.5 py-1 text-[10.5px] font-semibold text-[#eef5fa] transition-colors hover:bg-[#2a3f4d] disabled:opacity-45"
                                      >
                                        {isGeminiBusy ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <Layers className="h-3 w-3" />
                                        )}
                                        <span>
                                          {isGeminiBusy
                                            ? 'Генерация Gemini…'
                                            : 'Перегенерировать (Gemini)'}
                                        </span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
