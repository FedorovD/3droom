import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  DoorOpen,
  Eye,
  EyeOff,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Ruler,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeApartmentBounds,
  createDefaultOpeningId,
  createDefaultRoomId,
  CustomApartmentProject,
  DEFAULT_APARTMENT_DESIGN_STATE,
  DEFAULT_UNDERLAY_CONFIG,
  getWallLengthM,
  normalizeApartmentGeometry,
  OPENING_KIND_META,
  OpeningKind,
  OpeningWall,
  PlanOpening,
  PlanRoom,
  PlanUnderlayConfig,
  ROOM_KIND_META,
  RoomFloorKind,
  RoomKind,
  roundPlanMeters,
  scaleApartmentGeometry,
  snapPlanMeters,
  STARTER_TEMPLATES,
  StarterTemplate,
  WALL_LABEL_RU,
} from '../scene/apartmentPlan';
import {
  analyzeFloorplanImage,
  generateApartmentId,
  prepareFloorplanImage,
} from '../state/apartments';

interface ApartmentStudioModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialProject: CustomApartmentProject | null;
  onSave: (project: CustomApartmentProject) => Promise<void> | void;
  onDelete?: (apartmentId: string) => Promise<void> | void;
  onClose: () => void;
}

type StudioStep = 'upload' | 'edit';
type InspectorTab = 'room' | 'openings' | 'plan';

interface DragSession {
  mode: 'move' | 'resize-e' | 'resize-w' | 'resize-s' | 'resize-n';
  roomId: string;
  startClientX: number;
  startClientY: number;
  origRoom: PlanRoom;
}

const ROOM_KINDS: RoomKind[] = [
  'living',
  'bedroom',
  'kitchen',
  'bathroom',
  'hallway',
  'balcony',
  'office',
  'closet',
];

const OPENING_KINDS: OpeningKind[] = [
  'window',
  'door',
  'arch',
  'balcony_door',
  'entry_door',
];

const OPENING_WALLS: OpeningWall[] = ['north', 'south', 'west', 'east'];

const BASE_PX_PER_M = 58;
const SNAP_EDGE_TOL_M = 0.14;

function snapCoordinateToNeighbors(
  val: number,
  candidates: number[],
  gridStep = 0.05
): number {
  let best = val;
  let bestDist = SNAP_EDGE_TOL_M;
  for (const c of candidates) {
    const d = Math.abs(val - c);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  if (bestDist < SNAP_EDGE_TOL_M) return roundPlanMeters(best);
  return snapPlanMeters(val, gridStep);
}

export function ApartmentStudioModal({
  open,
  mode,
  initialProject,
  onSave,
  onDelete,
  onClose,
}: ApartmentStudioModalProps) {
  const [step, setStep] = useState<StudioStep>(mode === 'edit' ? 'edit' : 'upload');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('room');

  // Upload & AI Recognition state
  const [analysisImageUrl, setAnalysisImageUrl] = useState<string>('');
  const [storageImageUrl, setStorageImageUrl] = useState<string>('');
  const [imageAspect, setImageAspect] = useState<number>(1.35);
  const [notes, setNotes] = useState<string>('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisSummary, setAnalysisSummary] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Editable Plan state
  const [apartmentId, setApartmentId] = useState<string>('');
  const [createdAt, setCreatedAt] = useState<number>(Date.now());
  const [name, setName] = useState<string>('Новый план');
  const [ceilingHeightM, setCeilingHeightM] = useState<number>(2.75);
  const [rooms, setRooms] = useState<PlanRoom[]>([]);
  const [openings, setOpenings] = useState<PlanOpening[]>([]);
  const [underlay, setUnderlay] = useState<PlanUnderlayConfig>(DEFAULT_UNDERLAY_CONFIG);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [selectedOpeningId, setSelectedOpeningId] = useState<string | null>(null);
  const [showAllOpenings, setShowAllOpenings] = useState(false);

  // Calibration & Save/Delete UI state
  const [targetAreaInput, setTargetAreaInput] = useState('');
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceImageInputRef = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  // Initialize state whenever modal opens
  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setAnalysisSummary('');
    setAnalyzing(false);
    setSaving(false);
    setConfirmDelete(false);
    setDeleting(false);
    setZoom(1);
    setSelectedOpeningId(null);

    if (mode === 'edit' && initialProject) {
      setStep('edit');
      setInspectorTab('room');
      setApartmentId(initialProject.id);
      setCreatedAt(initialProject.createdAt);
      setName(initialProject.name);
      setCeilingHeightM(initialProject.ceilingHeightM);
      setRooms(initialProject.rooms.map((r) => ({ ...r })));
      setOpenings(initialProject.openings.map((o) => ({ ...o })));
      setStorageImageUrl(initialProject.planImageUrl ?? '');
      setAnalysisImageUrl(initialProject.planImageUrl ?? '');
      setUnderlay(initialProject.underlay ?? { ...DEFAULT_UNDERLAY_CONFIG });
      setSelectedRoomId(initialProject.rooms[0]?.id ?? null);
      const b = computeApartmentBounds(initialProject.rooms);
      setTargetAreaInput(b.totalAreaM2 > 0 ? String(b.totalAreaM2) : '');
    } else {
      setStep('upload');
      setInspectorTab('room');
      setApartmentId(generateApartmentId());
      setCreatedAt(Date.now());
      setName('Мой план');
      setCeilingHeightM(2.75);
      setRooms([]);
      setOpenings([]);
      setStorageImageUrl('');
      setAnalysisImageUrl('');
      setNotes('');
      setUnderlay({ ...DEFAULT_UNDERLAY_CONFIG });
      setSelectedRoomId(null);
      setTargetAreaInput('');
    }
  }, [open, mode, initialProject]);

  // Measure underlay image aspect ratio whenever storageImageUrl changes
  useEffect(() => {
    if (!storageImageUrl) return;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        setImageAspect(img.naturalWidth / img.naturalHeight);
      }
    };
    img.src = storageImageUrl;
  }, [storageImageUrl]);

  const handleImageFile = useCallback(async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Выберите файл изображения (PNG, JPG или WebP).');
      return;
    }
    setErrorMsg('');
    try {
      const prep = await prepareFloorplanImage(file);
      setAnalysisImageUrl(prep.analysisDataUrl);
      setStorageImageUrl(prep.storageDataUrl);
      setImageAspect(prep.aspectRatio);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось обработать картинку.');
    }
  }, []);

  // Support Ctrl+V paste on the upload step
  useEffect(() => {
    if (!open || step !== 'upload') return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handleImageFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, step, handleImageFile]);

  // Close on Escape unless busy
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !analyzing && !saving && !deleting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, analyzing, saving, deleting, onClose]);

  const bounds = useMemo(() => computeApartmentBounds(rooms), [rooms]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) ?? rooms[0] ?? null,
    [rooms, selectedRoomId]
  );

  const selectedOpening = useMemo(
    () => openings.find((o) => o.id === selectedOpeningId) ?? null,
    [openings, selectedOpeningId]
  );

  const visibleOpeningsList = useMemo(() => {
    if (showAllOpenings || !selectedRoom) return openings;
    return openings.filter((o) => o.roomId === selectedRoom.id);
  }, [openings, selectedRoom, showAllOpenings]);

  const enterEditWithPlan = useCallback(
    (
      nextName: string,
      nextCeiling: number,
      nextRooms: PlanRoom[],
      nextOpenings: PlanOpening[],
      summary?: string
    ) => {
      const norm = normalizeApartmentGeometry(nextRooms, nextOpenings);
      setName(nextName);
      setCeilingHeightM(nextCeiling);
      setRooms(norm.rooms);
      setOpenings(norm.openings);
      setSelectedRoomId(norm.rooms[0]?.id ?? null);
      setSelectedOpeningId(null);
      setAnalysisSummary(summary ?? '');
      const b = computeApartmentBounds(norm.rooms);
      setTargetAreaInput(b.totalAreaM2 > 0 ? String(b.totalAreaM2) : '');
      setUnderlay({ ...DEFAULT_UNDERLAY_CONFIG, visible: Boolean(storageImageUrl) });
      setStep('edit');
      setInspectorTab('room');
    },
    [storageImageUrl]
  );

  const handleAnalyzeImage = useCallback(async () => {
    if (!analysisImageUrl) {
      setErrorMsg('Сначала загрузите картинку плана.');
      return;
    }
    setAnalyzing(true);
    setErrorMsg('');
    try {
      const result = await analyzeFloorplanImage(analysisImageUrl, notes);
      enterEditWithPlan(
        result.suggestedName,
        result.ceilingHeightM,
        result.rooms,
        result.openings,
        result.summary
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось распознать план.');
    } finally {
      setAnalyzing(false);
    }
  }, [analysisImageUrl, notes, enterEditWithPlan]);

  const handleStartFromTemplate = useCallback(
    (tpl: StarterTemplate) => {
      setErrorMsg('');
      enterEditWithPlan(
        tpl.label,
        tpl.ceilingHeightM,
        tpl.rooms.map((r) => ({ ...r })),
        tpl.openings.map((o) => ({ ...o }))
      );
    },
    [enterEditWithPlan]
  );

  const handleStartBlankOverImage = useCallback(() => {
    setErrorMsg('');
    const starterRooms: PlanRoom[] = [
      {
        id: 'r_living',
        name: 'Гостиная',
        kind: 'living',
        x: 0,
        z: 0,
        width: 4.5,
        depth: 3.8,
        floorKind: 'wood',
      },
    ];
    const starterOpenings: PlanOpening[] = [
      {
        id: 'op_win_1',
        roomId: 'r_living',
        wall: 'south',
        kind: 'window',
        offsetM: 2.25,
        widthM: 1.6,
      },
      {
        id: 'op_entry_1',
        roomId: 'r_living',
        wall: 'north',
        kind: 'entry_door',
        offsetM: 1.1,
        widthM: 0.95,
      },
    ];
    enterEditWithPlan('Новый план', 2.75, starterRooms, starterOpenings);
  }, [enterEditWithPlan]);

  // --- Room CRUD ---
  const updateRoom = useCallback((roomId: string, patch: Partial<PlanRoom>) => {
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id !== roomId) return r;
        const next: PlanRoom = { ...r, ...patch };
        next.x = roundPlanMeters(Math.max(0, Math.min(28, next.x)));
        next.z = roundPlanMeters(Math.max(0, Math.min(28, next.z)));
        next.width = roundPlanMeters(Math.max(0.7, Math.min(18, next.width)));
        next.depth = roundPlanMeters(Math.max(0.7, Math.min(18, next.depth)));
        return next;
      })
    );
  }, []);

  const handleAddRoom = useCallback(() => {
    if (rooms.length >= 14) {
      setErrorMsg('Максимум 14 помещений на одном плане.');
      return;
    }
    setErrorMsg('');
    const anchor = selectedRoom ?? rooms[rooms.length - 1];
    const newId = createDefaultRoomId(rooms.length);
    const newRoom: PlanRoom = anchor
      ? {
          id: newId,
          name: `Комната ${rooms.length + 1}`,
          kind: 'bedroom',
          x: roundPlanMeters(anchor.x + anchor.width),
          z: anchor.z,
          width: 3.2,
          depth: Math.max(2.2, Math.min(4.2, anchor.depth)),
          floorKind: 'wood',
        }
      : {
          id: newId,
          name: 'Гостиная',
          kind: 'living',
          x: 0,
          z: 0,
          width: 4.0,
          depth: 3.5,
          floorKind: 'wood',
        };
    setRooms((prev) => [...prev, newRoom]);
    setSelectedRoomId(newId);
    setSelectedOpeningId(null);
    setInspectorTab('room');
  }, [rooms, selectedRoom]);

  const handleDuplicateRoom = useCallback(() => {
    if (!selectedRoom || rooms.length >= 14) return;
    const newId = createDefaultRoomId(rooms.length);
    const copy: PlanRoom = {
      ...selectedRoom,
      id: newId,
      name: `${selectedRoom.name} 2`.slice(0, 40),
      x: roundPlanMeters(selectedRoom.x + selectedRoom.width),
    };
    setRooms((prev) => [...prev, copy]);
    setSelectedRoomId(newId);
  }, [rooms.length, selectedRoom]);

  const handleDeleteRoom = useCallback(
    (roomId: string) => {
      if (rooms.length <= 1) {
        setErrorMsg('На плане должно остаться хотя бы одно помещение.');
        return;
      }
      setErrorMsg('');
      const remaining = rooms.filter((r) => r.id !== roomId);
      setRooms(remaining);
      setOpenings((prev) => prev.filter((o) => o.roomId !== roomId));
      if (selectedRoomId === roomId) {
        setSelectedRoomId(remaining[0]?.id ?? null);
      }
      setSelectedOpeningId(null);
    },
    [rooms, selectedRoomId]
  );

  // --- Opening CRUD ---
  const handleAddOpening = useCallback(
    (kind: OpeningKind, preferredWall?: OpeningWall) => {
      if (!selectedRoom) return;
      if (openings.length >= 40) {
        setErrorMsg('Максимум 40 проёмов на плане.');
        return;
      }
      setErrorMsg('');
      const wall: OpeningWall =
        preferredWall ??
        (kind === 'window' || kind === 'balcony_door'
          ? 'south'
          : kind === 'entry_door'
            ? 'north'
            : 'east');
      const wallLen = getWallLengthM(selectedRoom, wall);
      const meta = OPENING_KIND_META[kind];
      const widthM = roundPlanMeters(Math.min(meta.defaultWidthM, Math.max(0.5, wallLen - 0.2)));
      const newOp: PlanOpening = {
        id: createDefaultOpeningId(openings.length),
        roomId: selectedRoom.id,
        wall,
        kind,
        offsetM: roundPlanMeters(wallLen * 0.5),
        widthM,
      };
      setOpenings((prev) => [...prev, newOp]);
      setSelectedOpeningId(newOp.id);
      setInspectorTab('openings');
    },
    [openings.length, selectedRoom]
  );

  const updateOpening = useCallback(
    (opId: string, patch: Partial<PlanOpening>) => {
      setOpenings((prev) =>
        prev.map((o) => {
          if (o.id !== opId) return o;
          const next = { ...o, ...patch };
          const room = rooms.find((r) => r.id === next.roomId);
          if (room) {
            const wallLen = getWallLengthM(room, next.wall);
            const maxW = Math.max(0.45, wallLen - 0.16);
            next.widthM = roundPlanMeters(Math.max(0.45, Math.min(maxW, next.widthM)));
            const minOff = next.widthM * 0.5 + 0.08;
            const maxOff = Math.max(minOff, wallLen - next.widthM * 0.5 - 0.08);
            next.offsetM = roundPlanMeters(Math.max(minOff, Math.min(maxOff, next.offsetM)));
          }
          return next;
        })
      );
    },
    [rooms]
  );

  const handleDeleteOpening = useCallback((opId: string) => {
    setOpenings((prev) => prev.filter((o) => o.id !== opId));
    setSelectedOpeningId((cur) => (cur === opId ? null : cur));
  }, []);

  // --- Scale Calibration by Target Area ---
  const handleCalibrateByArea = useCallback(() => {
    const parsed = Number(targetAreaInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 6 || parsed > 400 || bounds.totalAreaM2 <= 0) {
      setErrorMsg('Укажите корректную общую площадь (от 6 до 400 м²).');
      return;
    }
    setErrorMsg('');
    const factor = Math.sqrt(parsed / bounds.totalAreaM2);
    const scaled = scaleApartmentGeometry(rooms, openings, factor);
    setRooms(scaled.rooms);
    setOpenings(scaled.openings);
  }, [bounds.totalAreaM2, openings, rooms, targetAreaInput]);

  // --- SVG Blueprint Geometry & Pointer Dragging ---
  const pxPerM = BASE_PX_PER_M * zoom;
  const padM = 1.6;
  const svgWorldW = Math.max(9.5, bounds.maxX + padM * 2);
  const svgWorldH = Math.max(7.5, bounds.maxZ + padM * 2);
  const svgWidthPx = Math.round(svgWorldW * pxPerM);
  const svgHeightPx = Math.round(svgWorldH * pxPerM);

  const toPxX = (m: number) => (m + padM) * pxPerM;
  const toPxY = (m: number) => (m + padM) * pxPerM;

  const startDrag = useCallback(
    (e: React.PointerEvent, modeType: DragSession['mode'], room: PlanRoom) => {
      e.stopPropagation();
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      setSelectedRoomId(room.id);
      setSelectedOpeningId(null);
      dragRef.current = {
        mode: modeType,
        roomId: room.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origRoom: { ...room },
      };
    },
    []
  );

  const handleSvgPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dxM = (e.clientX - drag.startClientX) / pxPerM;
      const dyM = (e.clientY - drag.startClientY) / pxPerM;

      setRooms((prev) => {
        const others = prev.filter((r) => r.id !== drag.roomId);
        const snapXEdges: number[] = [0];
        const snapZEdges: number[] = [0];
        for (const o of others) {
          snapXEdges.push(o.x, roundPlanMeters(o.x + o.width));
          snapZEdges.push(o.z, roundPlanMeters(o.z + o.depth));
        }

        return prev.map((r) => {
          if (r.id !== drag.roomId) return r;
          const orig = drag.origRoom;
          if (drag.mode === 'move') {
            let nx = Math.max(0, orig.x + dxM);
            let nz = Math.max(0, orig.z + dyM);
            // Snap either West or East edge to neighbor edges
            const snappedW = snapCoordinateToNeighbors(nx, snapXEdges);
            const snappedE = snapCoordinateToNeighbors(nx + orig.width, snapXEdges) - orig.width;
            if (Math.abs(snappedW - nx) <= Math.abs(snappedE - nx)) {
              nx = Math.max(0, snappedW);
            } else {
              nx = Math.max(0, snappedE);
            }
            const snappedN = snapCoordinateToNeighbors(nz, snapZEdges);
            const snappedS = snapCoordinateToNeighbors(nz + orig.depth, snapZEdges) - orig.depth;
            if (Math.abs(snappedN - nz) <= Math.abs(snappedS - nz)) {
              nz = Math.max(0, snappedN);
            } else {
              nz = Math.max(0, snappedS);
            }
            return { ...r, x: roundPlanMeters(nx), z: roundPlanMeters(nz) };
          }
          if (drag.mode === 'resize-e') {
            const rawRight = Math.max(orig.x + 0.8, orig.x + orig.width + dxM);
            const snappedRight = snapCoordinateToNeighbors(rawRight, snapXEdges);
            const nextW = Math.max(0.8, Math.min(18, snappedRight - orig.x));
            return { ...r, width: roundPlanMeters(nextW) };
          }
          if (drag.mode === 'resize-s') {
            const rawBot = Math.max(orig.z + 0.8, orig.z + orig.depth + dyM);
            const snappedBot = snapCoordinateToNeighbors(rawBot, snapZEdges);
            const nextD = Math.max(0.8, Math.min(18, snappedBot - orig.z));
            return { ...r, depth: roundPlanMeters(nextD) };
          }
          if (drag.mode === 'resize-w') {
            const origRight = orig.x + orig.width;
            const rawLeft = Math.max(0, Math.min(origRight - 0.8, orig.x + dxM));
            const snappedLeft = Math.max(
              0,
              Math.min(origRight - 0.8, snapCoordinateToNeighbors(rawLeft, snapXEdges))
            );
            return {
              ...r,
              x: roundPlanMeters(snappedLeft),
              width: roundPlanMeters(origRight - snappedLeft),
            };
          }
          if (drag.mode === 'resize-n') {
            const origBot = orig.z + orig.depth;
            const rawTop = Math.max(0, Math.min(origBot - 0.8, orig.z + dyM));
            const snappedTop = Math.max(
              0,
              Math.min(origBot - 0.8, snapCoordinateToNeighbors(rawTop, snapZEdges))
            );
            return {
              ...r,
              z: roundPlanMeters(snappedTop),
              depth: roundPlanMeters(origBot - snappedTop),
            };
          }
          return r;
        });
      });
    },
    [pxPerM]
  );

  const endDrag = useCallback(() => {
    dragRef.current = null;
  }, []);

  // --- Save & Delete ---
  const handleSaveProject = useCallback(async () => {
    if (rooms.length === 0) {
      setErrorMsg('Добавьте хотя бы одну комнату.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const norm = normalizeApartmentGeometry(rooms, openings);
      const project: CustomApartmentProject = {
        id: apartmentId || generateApartmentId(),
        name: name.trim().slice(0, 80) || 'Мой план',
        ceilingHeightM: roundPlanMeters(Math.max(2.2, Math.min(4.2, ceilingHeightM))),
        rooms: norm.rooms,
        openings: norm.openings,
        ...(storageImageUrl ? { planImageUrl: storageImageUrl, underlay } : {}),
        designState: initialProject?.designState ?? { ...DEFAULT_APARTMENT_DESIGN_STATE },
        createdAt,
        updatedAt: Date.now(),
      };
      await onSave(project);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось сохранить планировку.');
    } finally {
      setSaving(false);
    }
  }, [
    apartmentId,
    ceilingHeightM,
    createdAt,
    initialProject?.designState,
    name,
    onSave,
    openings,
    rooms,
    storageImageUrl,
    underlay,
  ]);

  const handleConfirmDeleteProject = useCallback(async () => {
    if (!onDelete || !initialProject) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      await onDelete(initialProject.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось удалить план.');
    } finally {
      setDeleting(false);
    }
  }, [initialProject, onDelete]);

  if (!open) return null;

  // Underlay image dimensions in meters (fit nicely to apartment bounds * scale)
  const underlayBaseW = Math.max(bounds.width, 6.5) * underlay.scale;
  const underlayBaseH = underlayBaseW / Math.max(0.3, imageAspect);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-2 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'create' ? 'Новый план' : 'Редактор 2D-плана'}
    >
      <div className="flex h-[94dvh] w-full max-w-[1220px] flex-col overflow-hidden border border-white/15 bg-[#171918] text-[#eceae3] shadow-2xl">
        {/* Top Modal Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#141615] px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <LayoutGrid className="h-4 w-4 shrink-0 text-[#9cb8a4]" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold tracking-tight text-[#f2f1ed]">
                {step === 'upload'
                  ? 'Новый план — шаг 1: загрузите планировку'
                  : mode === 'edit'
                    ? `Редактор плана · ${name}`
                    : `Шаг 2: проверьте и подправьте план · ${name}`}
              </h2>
              <p className="truncate text-[11px] text-[#9b9991]">
                {step === 'upload'
                  ? 'Загрузите картинку планировки для авто-распознавания или выберите готовый шаблон'
                  : 'Перетаскивайте комнаты и стены мышкой, добавляйте окна и двери — 3D обновится сразу после сохранения'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {step === 'edit' && mode === 'create' && (
              <button
                type="button"
                onClick={() => setStep('upload')}
                disabled={saving}
                className="border border-white/12 bg-[#1f2321] px-2.5 py-1 text-xs font-medium text-[#d2d0c8] transition-colors hover:border-white/25 hover:text-white"
              >
                ← К картинке
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={analyzing || saving || deleting}
              className="flex h-7 w-7 items-center justify-center border border-white/10 bg-[#1f2321] text-[#a5a39b] transition-colors hover:border-white/25 hover:text-white disabled:opacity-40"
              aria-label="Закрыть редактор"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Global Error Strip */}
        {errorMsg && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#c47c7c]/35 bg-[#291b1b] px-4 py-2 text-xs text-[#f0cccc]">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="p-0.5 text-[#f0cccc]/70 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* STEP 1: Upload Floorplan Image OR Pick Starter Template */}
        {step === 'upload' ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mx-auto grid max-w-[960px] grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
              {/* Left: Floorplan Image Upload + AI Recognition */}
              <section className="flex flex-col gap-3 border border-white/10 bg-[#141715] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold tracking-wide text-[#e8e6df] uppercase">
                      1. План с картинки (AI)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#9b9991]">
                      Подойдёт план БТИ, планировка от застройщика, скриншот объявления или эскиз (можно вставить Ctrl+V)
                    </p>
                  </div>
                </div>

                {/* Dropzone / Preview */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const file = e.dataTransfer.files?.[0];
                    void handleImageFile(file);
                  }}
                  className="relative flex min-h-[250px] flex-col items-center justify-center overflow-hidden border border-dashed border-white/20 bg-[#111412] p-4 text-center transition-colors hover:border-[#7a9181]/70"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      void handleImageFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />

                  {storageImageUrl ? (
                    <div className="flex w-full flex-col items-center gap-2.5">
                      <img
                        src={storageImageUrl}
                        alt="Превью плана"
                        className="max-h-[240px] w-auto border border-white/15 bg-white object-contain"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="border border-white/15 bg-[#202422] px-2.5 py-1 text-[11px] font-medium text-[#e0ded7] hover:bg-[#2a302d]"
                        >
                          Заменить картинку
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStorageImageUrl('');
                            setAnalysisImageUrl('');
                          }}
                          className="border border-white/10 bg-[#1a1d1c] px-2.5 py-1 text-[11px] text-[#a5a39b] hover:text-white"
                        >
                          Очистить
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex flex-col items-center gap-2.5 px-6 py-8 text-[#c9c7bf] transition-colors hover:text-white"
                    >
                      <div className="flex h-11 w-11 items-center justify-center border border-[#7a9181]/45 bg-[#1b231e] text-[#9cb8a4]">
                        <Upload className="h-5 w-5" />
                      </div>
                      <div className="text-xs font-semibold text-[#f0efec]">
                        Загрузите картинку планировки или перетащите сюда
                      </div>
                      <div className="text-[11px] text-[#8f8d86]">
                        PNG, JPEG, WebP · также работает вставка из буфера Ctrl+V
                      </div>
                    </button>
                  )}
                </div>

                {/* Optional Hints */}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#b8b6ae]">
                    Подсказка по размерам (необязательно)
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Например: Общая площадь 54 м², потолки 2.8 м, 2 комнаты и лоджия"
                    className="w-full resize-none border border-white/12 bg-[#111412] px-2.5 py-2 text-xs text-[#eceae3] placeholder-[#6f6e68] outline-none focus:border-[#7a9181]"
                  />
                </div>

                {/* Primary AI Recognize CTA */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!analysisImageUrl || analyzing}
                    onClick={() => void handleAnalyzeImage()}
                    className="flex flex-1 items-center justify-center gap-2 bg-[#7a9181] px-4 py-2.5 text-xs font-semibold text-[#111412] transition-colors hover:bg-[#8da694] disabled:cursor-not-allowed disabled:bg-[#2a302c] disabled:text-[#78807b]"
                  >
                    {analyzing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Распознаём комнаты, стены и проёмы…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Распознать план и перейти к редактору</span>
                      </>
                    )}
                  </button>

                  {storageImageUrl && !analyzing && (
                    <button
                      type="button"
                      onClick={handleStartBlankOverImage}
                      className="border border-white/15 bg-[#1e2220] px-3 py-2.5 text-xs font-medium text-[#d8d6cf] transition-colors hover:border-[#7a9181]/60 hover:text-white"
                      title="Пропустить авто-распознавание и разметить комнаты вручную поверх загруженной картинки"
                    >
                      Обвести вручную
                    </button>
                  )}
                </div>
              </section>

              {/* Right: Quick Starter Templates */}
              <section className="flex flex-col gap-3 border border-white/10 bg-[#141715] p-4">
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-[#e8e6df] uppercase">
                    2. Или начать с готового шаблона
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#9b9991]">
                    Если картинки нет под рукой — выберите базу и сразу подгоните комнаты под свои размеры.
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  {STARTER_TEMPLATES.map((tpl) => {
                    const b = computeApartmentBounds(tpl.rooms);
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        disabled={analyzing}
                        onClick={() => handleStartFromTemplate(tpl)}
                        className="group flex items-start justify-between gap-3 border border-white/10 bg-[#1a1e1c] p-3 text-left transition-colors hover:border-[#7a9181]/70 hover:bg-[#212824]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#f0efec] group-hover:text-white">
                            {tpl.label}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#9c9a93]">{tpl.subtitle}</div>
                          <div className="font-mono-nums mt-1.5 text-[10px] text-[#8ea896]">
                            {tpl.rooms.length} пом. · {b.width}×{b.depth} м · H={tpl.ceilingHeightM} м
                          </div>
                        </div>
                        <span className="shrink-0 border border-white/12 bg-[#232826] px-2 py-1 text-[10.5px] font-medium text-[#d5e3d8] group-hover:border-[#7a9181] group-hover:bg-[#7a9181] group-hover:text-[#111412]">
                          Выбрать
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-auto border-t border-white/8 pt-3 text-[11px] leading-relaxed text-[#929088]">
                  Демо-план «Брест · 55.2 м²» всегда остаётся доступным в верхнем меню для сравнения и демонстрации.
                </div>
              </section>
            </div>
          </div>
        ) : (
          /* STEP 2: Interactive 2D Blueprint Editor */
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            {/* Left/Center: Interactive SVG Canvas */}
            <div className="flex min-h-[340px] min-w-0 flex-1 flex-col border-b border-white/10 bg-[#101311] lg:border-r lg:border-b-0">
              {/* Canvas Toolbar */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#141715] px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddRoom}
                    className="flex items-center gap-1 border border-[#7a9181]/50 bg-[#1f2922] px-2.5 py-1 text-[11px] font-medium text-[#dce9df] transition-colors hover:bg-[#2a382e] hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Комната</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedRoom}
                    onClick={() => handleAddOpening('window')}
                    className="flex items-center gap-1 border border-white/12 bg-[#1c201e] px-2 py-1 text-[11px] font-medium text-[#a8d8ee] transition-colors hover:border-[#7cc5e8]/60 hover:bg-[#22292a] disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Окно</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedRoom}
                    onClick={() => handleAddOpening('door')}
                    className="flex items-center gap-1 border border-white/12 bg-[#1c201e] px-2 py-1 text-[11px] font-medium text-[#e4c897] transition-colors hover:border-[#d8b47c]/60 hover:bg-[#26251f] disabled:opacity-40"
                  >
                    <DoorOpen className="h-3 w-3" />
                    <span>Дверь</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedRoom}
                    onClick={() => handleAddOpening('arch')}
                    className="flex items-center gap-1 border border-white/12 bg-[#1c201e] px-2 py-1 text-[11px] font-medium text-[#b5ceb9] transition-colors hover:border-[#9cb8a4]/60 hover:bg-[#212924] disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Проём</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {storageImageUrl && (
                    <button
                      type="button"
                      onClick={() => setUnderlay((u) => ({ ...u, visible: !u.visible }))}
                      className={`flex items-center gap-1 border px-2 py-1 text-[11px] font-medium transition-colors ${
                        underlay.visible
                          ? 'border-[#7a9181]/60 bg-[#212b24] text-[#dce9df]'
                          : 'border-white/10 bg-[#1a1d1c] text-[#9a9890] hover:text-white'
                      }`}
                      title="Показать или скрыть картинку плана под сеткой"
                    >
                      {underlay.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      <span>Подложка</span>
                    </button>
                  )}

                  <div className="flex items-center border border-white/10 bg-[#1a1d1c]">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
                      className="p-1 text-[#b5b3ac] hover:text-white"
                      aria-label="Уменьшить масштаб"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoom(1)}
                      className="font-mono-nums px-1.5 text-[10.5px] text-[#cfcdc6] hover:text-white"
                      title="Сбросить масштаб"
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                      className="p-1 text-[#b5b3ac] hover:text-white"
                      aria-label="Увеличить масштаб"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* AI Recognition Summary Banner */}
              {analysisSummary && (
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#7a9181]/25 bg-[#18211b] px-3 py-1.5 text-[11px] text-[#cbe0d0]">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
                    <span>{analysisSummary}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setAnalysisSummary('')}
                    className="text-[#9cb8a4] hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              {/* Scrollable Interactive SVG Blueprint */}
              <div
                className="relative flex-1 overflow-auto bg-[#0f1210] p-3"
                onClick={() => setSelectedOpeningId(null)}
              >
                <svg
                  ref={svgRef}
                  width={svgWidthPx}
                  height={svgHeightPx}
                  className="block touch-none select-none"
                  onPointerMove={handleSvgPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                >
                  <defs>
                    <pattern
                      id="bp-grid-minor"
                      width={pxPerM * 0.5}
                      height={pxPerM * 0.5}
                      patternUnits="userSpaceOnUse"
                    >
                      <path
                        d={`M ${pxPerM * 0.5} 0 L 0 0 0 ${pxPerM * 0.5}`}
                        fill="none"
                        stroke="rgba(255,255,255,0.045)"
                        strokeWidth="1"
                      />
                    </pattern>
                    <pattern
                      id="bp-grid-major"
                      width={pxPerM}
                      height={pxPerM}
                      patternUnits="userSpaceOnUse"
                    >
                      <rect width={pxPerM} height={pxPerM} fill="url(#bp-grid-minor)" />
                      <path
                        d={`M ${pxPerM} 0 L 0 0 0 ${pxPerM}`}
                        fill="none"
                        stroke="rgba(255,255,255,0.1)"
                        strokeWidth="1"
                      />
                    </pattern>
                  </defs>

                  {/* Blueprint Grid */}
                  <rect width={svgWidthPx} height={svgHeightPx} fill="url(#bp-grid-major)" />

                  {/* Optional Uploaded Floorplan Underlay */}
                  {storageImageUrl && underlay.visible && (
                    <image
                      href={storageImageUrl}
                      x={toPxX(underlay.offsetX)}
                      y={toPxY(underlay.offsetZ)}
                      width={underlayBaseW * pxPerM}
                      height={underlayBaseH * pxPerM}
                      opacity={underlay.opacity}
                      preserveAspectRatio="none"
                      style={{ pointerEvents: 'none' }}
                    />
                  )}

                  {/* Compass Axis Hints */}
                  <text x={toPxX(bounds.centerX)} y={18} textAnchor="middle" fill="#6f7b73" fontSize={10}>
                    ↑ СЕВЕР (Z = 0)
                  </text>
                  <text x={14} y={toPxY(bounds.centerZ)} fill="#6f7b73" fontSize={10}>
                    ← ЗАПАД
                  </text>

                  {/* Rooms */}
                  {rooms.map((room) => {
                    const isSel = selectedRoom?.id === room.id;
                    const rx = toPxX(room.x);
                    const ry = toPxY(room.z);
                    const rw = room.width * pxPerM;
                    const rh = room.depth * pxPerM;
                    const meta = ROOM_KIND_META[room.kind];
                    const area = (room.width * room.depth).toFixed(1);

                    return (
                      <g key={room.id}>
                        <rect
                          x={rx}
                          y={ry}
                          width={rw}
                          height={rh}
                          fill={meta.color}
                          stroke={isSel ? '#b5d6be' : meta.stroke}
                          strokeWidth={isSel ? 2.5 : 1.5}
                          className="cursor-move"
                          onPointerDown={(e) => startDrag(e, 'move', room)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedRoomId(room.id);
                            setSelectedOpeningId(null);
                          }}
                        />

                        {/* Room Label & Dimensions */}
                        <g style={{ pointerEvents: 'none' }}>
                          <text
                            x={rx + rw / 2}
                            y={ry + rh / 2 - 6}
                            textAnchor="middle"
                            fill="#f2f1ed"
                            fontSize={Math.max(10, Math.min(13, rw / 8))}
                            fontWeight={600}
                          >
                            {room.name}
                          </text>
                          <text
                            x={rx + rw / 2}
                            y={ry + rh / 2 + 9}
                            textAnchor="middle"
                            fill="#c4cfc7"
                            fontSize={10}
                            fontFamily="monospace"
                          >
                            {room.width.toFixed(2)}×{room.depth.toFixed(2)} м
                          </text>
                          <text
                            x={rx + rw / 2}
                            y={ry + rh / 2 + 22}
                            textAnchor="middle"
                            fill="#93a99a"
                            fontSize={9.5}
                            fontFamily="monospace"
                          >
                            {area} м²
                          </text>
                        </g>

                        {/* Interactive Edge Resize Handles on Selected Room */}
                        {isSel && (
                          <>
                            {/* East Handle */}
                            <rect
                              x={rx + rw - 5}
                              y={ry + rh * 0.22}
                              width={10}
                              height={Math.max(16, rh * 0.56)}
                              fill="#7a9181"
                              stroke="#101311"
                              strokeWidth={1}
                              className="cursor-ew-resize"
                              onPointerDown={(e) => startDrag(e, 'resize-e', room)}
                            />
                            {/* West Handle */}
                            <rect
                              x={rx - 5}
                              y={ry + rh * 0.22}
                              width={10}
                              height={Math.max(16, rh * 0.56)}
                              fill="#7a9181"
                              stroke="#101311"
                              strokeWidth={1}
                              className="cursor-ew-resize"
                              onPointerDown={(e) => startDrag(e, 'resize-w', room)}
                            />
                            {/* South Handle */}
                            <rect
                              x={rx + rw * 0.22}
                              y={ry + rh - 5}
                              width={Math.max(16, rw * 0.56)}
                              height={10}
                              fill="#7a9181"
                              stroke="#101311"
                              strokeWidth={1}
                              className="cursor-ns-resize"
                              onPointerDown={(e) => startDrag(e, 'resize-s', room)}
                            />
                            {/* North Handle */}
                            <rect
                              x={rx + rw * 0.22}
                              y={ry - 5}
                              width={Math.max(16, rw * 0.56)}
                              height={10}
                              fill="#7a9181"
                              stroke="#101311"
                              strokeWidth={1}
                              className="cursor-ns-resize"
                              onPointerDown={(e) => startDrag(e, 'resize-n', room)}
                            />
                          </>
                        )}
                      </g>
                    );
                  })}

                  {/* Openings (Windows, Doors, Arches, Balcony, Entry) */}
                  {openings.map((op) => {
                    const room = rooms.find((r) => r.id === op.roomId);
                    if (!room) return null;
                    const meta = OPENING_KIND_META[op.kind];
                    const isOpSel = selectedOpeningId === op.id;
                    const isHoriz = op.wall === 'north' || op.wall === 'south';
                    const halfPx = (op.widthM * pxPerM) / 2;

                    let x1 = 0;
                    let y1 = 0;
                    let x2 = 0;
                    let y2 = 0;
                    if (isHoriz) {
                      const cx = toPxX(room.x + op.offsetM);
                      const wy = toPxY(op.wall === 'north' ? room.z : room.z + room.depth);
                      x1 = cx - halfPx;
                      x2 = cx + halfPx;
                      y1 = wy;
                      y2 = wy;
                    } else {
                      const wx = toPxX(op.wall === 'west' ? room.x : room.x + room.width);
                      const cy = toPxY(room.z + op.offsetM);
                      x1 = wx;
                      x2 = wx;
                      y1 = cy - halfPx;
                      y2 = cy + halfPx;
                    }

                    return (
                      <g
                        key={op.id}
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRoomId(room.id);
                          setSelectedOpeningId(op.id);
                          setInspectorTab('openings');
                        }}
                      >
                        {/* Hit target */}
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="transparent"
                          strokeWidth={16}
                        />
                        {/* Dark backing to cut the wall visually */}
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="#101311"
                          strokeWidth={isOpSel ? 9 : 7}
                        />
                        {/* Colored opening line */}
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={isOpSel ? '#ffffff' : meta.color}
                          strokeWidth={isOpSel ? 5 : 4}
                          strokeDasharray={op.kind === 'arch' ? '5 3' : undefined}
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Right: Inspector Panel (3 Tabs: Комната | Проёмы | План) */}
            <aside className="flex w-full shrink-0 flex-col bg-[#161918] lg:w-[356px]">
              {/* Inspector Tabs */}
              <div className="grid shrink-0 grid-cols-3 border-b border-white/10 bg-[#131614] p-1">
                {(
                  [
                    ['room', 'Комната'],
                    ['openings', `Проёмы (${openings.length})`],
                    ['plan', 'План'],
                  ] as const
                ).map(([tabKey, label]) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setInspectorTab(tabKey)}
                    className={`py-1.5 text-[11px] font-medium transition-colors ${
                      inspectorTab === tabKey
                        ? 'bg-[#2a322c] text-[#f0efec]'
                        : 'text-[#9b9991] hover:text-[#dfddd6]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Inspector Body */}
              <div className="flex-1 overflow-y-auto p-3.5">
                {inspectorTab === 'room' && (
                  <div className="flex flex-col gap-3.5">
                    {/* Quick Room Switcher */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[10px] font-semibold tracking-wide text-[#9fa8a2] uppercase">
                          Помещения ({rooms.length})
                        </span>
                        <button
                          type="button"
                          onClick={handleAddRoom}
                          className="text-[10.5px] font-medium text-[#9cb8a4] hover:text-white"
                        >
                          + Добавить
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {rooms.map((r) => {
                          const isSel = selectedRoom?.id === r.id;
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                setSelectedRoomId(r.id);
                                setSelectedOpeningId(null);
                              }}
                              className={`border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                                isSel
                                  ? 'border-[#7a9181] bg-[#232d26] text-white'
                                  : 'border-white/10 bg-[#1b1f1d] text-[#c7c5bd] hover:border-white/25'
                              }`}
                            >
                              {r.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {selectedRoom && (
                      <>
                        <div>
                          <label className="mb-1 block text-[10.5px] font-medium text-[#a9a79f]">
                            Название комнаты
                          </label>
                          <input
                            type="text"
                            maxLength={40}
                            value={selectedRoom.name}
                            onChange={(e) => updateRoom(selectedRoom.id, { name: e.target.value })}
                            className="w-full border border-white/12 bg-[#111412] px-2.5 py-1.5 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-1 block text-[10.5px] font-medium text-[#a9a79f]">
                              Тип помещения
                            </label>
                            <select
                              value={selectedRoom.kind}
                              onChange={(e) => {
                                const nextKind = e.target.value as RoomKind;
                                updateRoom(selectedRoom.id, {
                                  kind: nextKind,
                                  floorKind: ROOM_KIND_META[nextKind].defaultFloor,
                                });
                              }}
                              className="w-full border border-white/12 bg-[#111412] px-2 py-1.5 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                            >
                              {ROOM_KINDS.map((k) => (
                                <option key={k} value={k}>
                                  {ROOM_KIND_META[k].label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-[10.5px] font-medium text-[#a9a79f]">
                              Покрытие пола
                            </label>
                            <select
                              value={
                                selectedRoom.floorKind ??
                                ROOM_KIND_META[selectedRoom.kind].defaultFloor
                              }
                              onChange={(e) =>
                                updateRoom(selectedRoom.id, {
                                  floorKind: e.target.value as RoomFloorKind,
                                })
                              }
                              className="w-full border border-white/12 bg-[#111412] px-2 py-1.5 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                            >
                              <option value="wood">Ламинат / стяжка</option>
                              <option value="tile">Плитка / терраццо</option>
                              <option value="balcony">Балконная плитка</option>
                            </select>
                          </div>
                        </div>

                        {/* Exact Numeric Dimensions */}
                        <div className="border border-white/10 bg-[#131614] p-2.5">
                          <div className="mb-2 flex items-center justify-between">
                            <span className="text-[10px] font-semibold tracking-wide text-[#9fa8a2] uppercase">
                              Размеры и координаты (м)
                            </span>
                            <span className="font-mono-nums text-[11px] font-semibold text-[#9cb8a4]">
                              {(selectedRoom.width * selectedRoom.depth).toFixed(2)} м²
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="flex flex-col gap-1 text-[10.5px] text-[#a9a79f]">
                              <span>Ширина (X)</span>
                              <input
                                type="number"
                                step={0.05}
                                min={0.7}
                                max={18}
                                value={selectedRoom.width}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) updateRoom(selectedRoom.id, { width: v });
                                }}
                                className="font-mono-nums border border-white/12 bg-[#101311] px-2 py-1 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-[10.5px] text-[#a9a79f]">
                              <span>Глубина (Z)</span>
                              <input
                                type="number"
                                step={0.05}
                                min={0.7}
                                max={18}
                                value={selectedRoom.depth}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) updateRoom(selectedRoom.id, { depth: v });
                                }}
                                className="font-mono-nums border border-white/12 bg-[#101311] px-2 py-1 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-[10.5px] text-[#a9a79f]">
                              <span>Позиция X (лево)</span>
                              <input
                                type="number"
                                step={0.05}
                                min={0}
                                max={28}
                                value={selectedRoom.x}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) updateRoom(selectedRoom.id, { x: v });
                                }}
                                className="font-mono-nums border border-white/12 bg-[#101311] px-2 py-1 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-[10.5px] text-[#a9a79f]">
                              <span>Позиция Z (верх)</span>
                              <input
                                type="number"
                                step={0.05}
                                min={0}
                                max={28}
                                value={selectedRoom.z}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) updateRoom(selectedRoom.id, { z: v });
                                }}
                                className="font-mono-nums border border-white/12 bg-[#101311] px-2 py-1 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                              />
                            </label>
                          </div>
                        </div>

                        {/* Room Quick Actions */}
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleDuplicateRoom}
                            disabled={rooms.length >= 14}
                            className="flex flex-1 items-center justify-center gap-1.5 border border-white/12 bg-[#1d211f] px-2.5 py-1.5 text-[11px] font-medium text-[#d8d6cf] transition-colors hover:border-white/25 hover:text-white disabled:opacity-40"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>Дублировать</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRoom(selectedRoom.id)}
                            disabled={rooms.length <= 1}
                            className="flex items-center justify-center gap-1.5 border border-[#c47c7c]/35 bg-[#251a1a] px-2.5 py-1.5 text-[11px] font-medium text-[#e8b4b4] transition-colors hover:bg-[#312020] disabled:opacity-35"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Удалить</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {inspectorTab === 'openings' && (
                  <div className="flex flex-col gap-3">
                    {/* Quick Add Openings to Selected Room */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[10px] font-semibold tracking-wide text-[#9fa8a2] uppercase">
                          Добавить в «{selectedRoom?.name ?? '—'}»
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {OPENING_KINDS.map((kind) => {
                          const meta = OPENING_KIND_META[kind];
                          return (
                            <button
                              key={kind}
                              type="button"
                              disabled={!selectedRoom}
                              onClick={() => handleAddOpening(kind)}
                              className="flex items-center gap-1.5 border border-white/10 bg-[#1b1f1d] px-2 py-1.5 text-left text-[10.5px] font-medium text-[#dcdad2] transition-colors hover:border-[#7a9181]/60 hover:bg-[#222824]"
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0"
                                style={{ backgroundColor: meta.color }}
                              />
                              <span className="truncate">{meta.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Selected Opening Editor */}
                    {selectedOpening && (() => {
                      const hostRoom = rooms.find((r) => r.id === selectedOpening.roomId);
                      const wallLen = hostRoom
                        ? getWallLengthM(hostRoom, selectedOpening.wall)
                        : 4;
                      const maxWidth = Math.max(0.5, roundPlanMeters(wallLen - 0.16));
                      const minOff = roundPlanMeters(selectedOpening.widthM * 0.5 + 0.08);
                      const maxOff = roundPlanMeters(
                        Math.max(minOff, wallLen - selectedOpening.widthM * 0.5 - 0.08)
                      );

                      return (
                        <div className="space-y-2.5 border border-[#7a9181]/45 bg-[#1b221d] p-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-[#e6f0e9]">
                              {OPENING_KIND_META[selectedOpening.kind].label}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteOpening(selectedOpening.id)}
                              className="flex items-center gap-1 text-[10.5px] text-[#e0a2a2] hover:text-white"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Удалить</span>
                            </button>
                          </div>

                          {/* Wall Selector */}
                          <div>
                            <span className="mb-1 block text-[10px] text-[#a9a79f]">
                              Стена комнаты ({hostRoom?.name})
                            </span>
                            <div className="grid grid-cols-2 gap-1">
                              {OPENING_WALLS.map((w) => (
                                <button
                                  key={w}
                                  type="button"
                                  onClick={() => updateOpening(selectedOpening.id, { wall: w })}
                                  className={`border px-2 py-1 text-[10.5px] transition-colors ${
                                    selectedOpening.wall === w
                                      ? 'border-[#7a9181] bg-[#2a372e] text-white'
                                      : 'border-white/10 bg-[#141816] text-[#b8b6ae] hover:text-white'
                                  }`}
                                >
                                  {WALL_LABEL_RU[w]}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Opening Kind */}
                          <div>
                            <span className="mb-1 block text-[10px] text-[#a9a79f]">Тип проёма</span>
                            <select
                              value={selectedOpening.kind}
                              onChange={(e) => {
                                const nextKind = e.target.value as OpeningKind;
                                updateOpening(selectedOpening.id, {
                                  kind: nextKind,
                                  widthM: Math.min(
                                    OPENING_KIND_META[nextKind].defaultWidthM,
                                    maxWidth
                                  ),
                                });
                              }}
                              className="w-full border border-white/12 bg-[#101311] px-2 py-1.5 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                            >
                              {OPENING_KINDS.map((k) => (
                                <option key={k} value={k}>
                                  {OPENING_KIND_META[k].label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Width */}
                          <div>
                            <div className="mb-1 flex justify-between text-[10.5px] text-[#b8b6ae]">
                              <span>Ширина проёма</span>
                              <span className="font-mono-nums text-[#dce9df]">
                                {selectedOpening.widthM.toFixed(2)} м
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.5}
                              max={Math.min(4.2, maxWidth)}
                              step={0.05}
                              value={selectedOpening.widthM}
                              onChange={(e) =>
                                updateOpening(selectedOpening.id, {
                                  widthM: Number(e.target.value),
                                })
                              }
                              className="w-full accent-[#7a9181]"
                            />
                          </div>

                          {/* Offset along Wall */}
                          <div>
                            <div className="mb-1 flex justify-between text-[10.5px] text-[#b8b6ae]">
                              <span>Положение вдоль стены</span>
                              <span className="font-mono-nums text-[#dce9df]">
                                {selectedOpening.offsetM.toFixed(2)} м
                              </span>
                            </div>
                            <input
                              type="range"
                              min={minOff}
                              max={maxOff}
                              step={0.05}
                              value={selectedOpening.offsetM}
                              onChange={(e) =>
                                updateOpening(selectedOpening.id, {
                                  offsetM: Number(e.target.value),
                                })
                              }
                              className="w-full accent-[#7a9181]"
                            />
                          </div>
                        </div>
                      );
                    })()}

                    {/* List of Openings */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[10px] font-semibold tracking-wide text-[#9fa8a2] uppercase">
                          {showAllOpenings
                            ? `Все проёмы (${openings.length})`
                            : `Проёмы комнаты (${visibleOpeningsList.length})`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAllOpenings((v) => !v)}
                          className="text-[10px] text-[#9cb8a4] hover:text-white"
                        >
                          {showAllOpenings ? 'Только комната' : 'Показать все'}
                        </button>
                      </div>

                      {visibleOpeningsList.length === 0 ? (
                        <div className="border border-white/8 bg-[#131614] p-3 text-center text-[11px] text-[#8d8b84]">
                          Нет проёмов — добавьте окно, дверь или проём кнопками выше.
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {visibleOpeningsList.map((op) => {
                            const r = rooms.find((rm) => rm.id === op.roomId);
                            const meta = OPENING_KIND_META[op.kind];
                            const isSel = selectedOpeningId === op.id;
                            return (
                              <button
                                key={op.id}
                                type="button"
                                onClick={() => {
                                  setSelectedRoomId(op.roomId);
                                  setSelectedOpeningId(op.id);
                                }}
                                className={`flex w-full items-center justify-between gap-2 border px-2 py-1.5 text-left transition-colors ${
                                  isSel
                                    ? 'border-[#7a9181] bg-[#222c25]'
                                    : 'border-white/8 bg-[#1a1d1c] hover:border-white/20'
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    className="h-2.5 w-2.5 shrink-0"
                                    style={{ backgroundColor: meta.color }}
                                  />
                                  <div className="min-w-0">
                                    <div className="truncate text-[11px] font-medium text-[#e9e7e0]">
                                      {meta.shortLabel} · {WALL_LABEL_RU[op.wall].split(' ')[0]}
                                    </div>
                                    <div className="font-mono-nums truncate text-[9.5px] text-[#95938c]">
                                      {r?.name} · {op.widthM.toFixed(2)} м
                                    </div>
                                  </div>
                                </div>
                                <span className="font-mono-nums shrink-0 text-[10px] text-[#8fa896]">
                                  @{op.offsetM.toFixed(1)}м
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {inspectorTab === 'plan' && (
                  <div className="flex flex-col gap-3.5">
                    <div>
                      <label className="mb-1 block text-[10.5px] font-medium text-[#a9a79f]">
                        Название плана
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full border border-white/12 bg-[#111412] px-2.5 py-1.5 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[10.5px] text-[#a9a79f]">
                        <span>Высота потолков</span>
                        <span className="font-mono-nums font-semibold text-[#dce9df]">
                          {ceilingHeightM.toFixed(2)} м
                        </span>
                      </div>
                      <input
                        type="range"
                        min={2.2}
                        max={4.0}
                        step={0.05}
                        value={ceilingHeightM}
                        onChange={(e) => setCeilingHeightM(Number(e.target.value))}
                        className="w-full accent-[#7a9181]"
                      />
                    </div>

                    {/* Proportional Area Scale Calibration */}
                    <div className="border border-white/10 bg-[#131614] p-2.5">
                      <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold text-[#e6e4dd]">
                        <Ruler className="h-3.5 w-3.5 text-[#9cb8a4]" />
                        <span>Калибровка масштаба по площади</span>
                      </div>
                      <p className="mb-2 text-[10px] leading-snug text-[#94928b]">
                        Если на плане нет точных длин стен, укажите общую площадь — все помещения масштабируются пропорционально.
                      </p>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step={0.5}
                          min={6}
                          max={400}
                          value={targetAreaInput}
                          onChange={(e) => setTargetAreaInput(e.target.value)}
                          placeholder={String(bounds.totalAreaM2)}
                          className="font-mono-nums min-w-0 flex-1 border border-white/12 bg-[#101311] px-2 py-1.5 text-xs text-[#f0efec] outline-none focus:border-[#7a9181]"
                        />
                        <span className="text-[11px] text-[#9b9991]">м²</span>
                        <button
                          type="button"
                          onClick={handleCalibrateByArea}
                          className="border border-[#7a9181]/55 bg-[#202a23] px-2.5 py-1.5 text-[11px] font-medium text-[#dce9df] hover:bg-[#2a382e]"
                        >
                          Применить
                        </button>
                      </div>
                    </div>

                    {/* Underlay Image Calibration */}
                    <div className="border border-white/10 bg-[#131614] p-2.5">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#e6e4dd]">
                          <ImageIcon className="h-3.5 w-3.5 text-[#9cb8a4]" />
                          <span>Картинка-подложка плана</span>
                        </span>
                        <input
                          ref={replaceImageInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            void handleImageFile(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => replaceImageInputRef.current?.click()}
                          className="text-[10.5px] font-medium text-[#9cb8a4] hover:text-white"
                        >
                          {storageImageUrl ? 'Заменить' : '+ Загрузить'}
                        </button>
                      </div>

                      {storageImageUrl ? (
                        <div className="space-y-2">
                          <label className="flex flex-col gap-0.5 text-[10px] text-[#a9a79f]">
                            <span className="flex justify-between">
                              <span>Прозрачность</span>
                              <span className="font-mono-nums">
                                {Math.round(underlay.opacity * 100)}%
                              </span>
                            </span>
                            <input
                              type="range"
                              min={0.1}
                              max={0.9}
                              step={0.05}
                              value={underlay.opacity}
                              onChange={(e) =>
                                setUnderlay((u) => ({ ...u, opacity: Number(e.target.value) }))
                              }
                              className="w-full accent-[#7a9181]"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-[#a9a79f]">
                            <span className="flex justify-between">
                              <span>Масштаб картинки</span>
                              <span className="font-mono-nums">
                                {Math.round(underlay.scale * 100)}%
                              </span>
                            </span>
                            <input
                              type="range"
                              min={0.4}
                              max={2.2}
                              step={0.02}
                              value={underlay.scale}
                              onChange={(e) =>
                                setUnderlay((u) => ({ ...u, scale: Number(e.target.value) }))
                              }
                              className="w-full accent-[#7a9181]"
                            />
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="flex flex-col gap-0.5 text-[10px] text-[#a9a79f]">
                              <span>Сдвиг X (м)</span>
                              <input
                                type="number"
                                step={0.1}
                                value={underlay.offsetX}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) {
                                    setUnderlay((u) => ({ ...u, offsetX: roundPlanMeters(v) }));
                                  }
                                }}
                                className="font-mono-nums border border-white/12 bg-[#101311] px-2 py-1 text-xs text-[#f0efec]"
                              />
                            </label>
                            <label className="flex flex-col gap-0.5 text-[10px] text-[#a9a79f]">
                              <span>Сдвиг Z (м)</span>
                              <input
                                type="number"
                                step={0.1}
                                value={underlay.offsetZ}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) {
                                    setUnderlay((u) => ({ ...u, offsetZ: roundPlanMeters(v) }));
                                  }
                                }}
                                className="font-mono-nums border border-white/12 bg-[#101311] px-2 py-1 text-xs text-[#f0efec]"
                              />
                            </label>
                          </div>

                          <button
                            type="button"
                            disabled={analyzing}
                            onClick={() => void handleAnalyzeImage()}
                            className="mt-1 flex w-full items-center justify-center gap-1.5 border border-[#7a9181]/45 bg-[#1e2821] px-2.5 py-1.5 text-[11px] font-medium text-[#d5e4d9] hover:bg-[#27352b] disabled:opacity-50"
                          >
                            {analyzing ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            <span>Перераспознать план по картинке (AI)</span>
                          </button>
                        </div>
                      ) : (
                        <p className="text-[10.5px] text-[#8d8b84]">
                          Загрузите картинку планировки, чтобы видеть её фоном под 2D-сеткой.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}

        {/* Footer Action Bar */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#141615] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#a8a69e]">
            {step === 'edit' ? (
              <>
                <span className="font-mono-nums font-semibold text-[#dce9df]">
                  {bounds.totalAreaM2.toFixed(1)} м²
                </span>
                <span className="font-mono-nums">
                  {bounds.width.toFixed(1)} × {bounds.depth.toFixed(1)} м
                </span>
                <span>
                  {rooms.length} пом. · {openings.length} проёмов · H={ceilingHeightM.toFixed(2)} м
                </span>
              </>
            ) : (
              <span>Созданные планы сохраняются автоматически и не меняют Демо-план</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {mode === 'edit' && initialProject && onDelete && (
              confirmDelete ? (
                <div className="flex items-center gap-1.5 border border-[#c47c7c]/50 bg-[#2a1a1a] px-2 py-1">
                  <span className="text-[11px] text-[#f0cccc]">Удалить план?</span>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleConfirmDeleteProject()}
                    className="bg-[#b85a5a] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#c96767]"
                  >
                    {deleting ? 'Удаление…' : 'Да'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="px-1.5 py-0.5 text-[11px] text-[#d4d2cb] hover:text-white"
                  >
                    Нет
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="flex items-center gap-1 border border-white/10 bg-[#1c1f1e] px-2.5 py-1.5 text-xs text-[#d6a3a3] transition-colors hover:border-[#c47c7c]/50 hover:bg-[#2a1c1c]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Удалить</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={onClose}
              disabled={analyzing || saving || deleting}
              className="border border-white/12 bg-[#1f2321] px-3 py-1.5 text-xs font-medium text-[#d2d0c8] transition-colors hover:border-white/25 hover:text-white"
            >
              Отмена
            </button>

            {step === 'edit' && (
              <button
                type="button"
                disabled={saving || rooms.length === 0}
                onClick={() => void handleSaveProject()}
                className="flex items-center gap-1.5 bg-[#7a9181] px-4 py-1.5 text-xs font-semibold text-[#111412] transition-colors hover:bg-[#8da694] disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Сохранение…</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Сохранить и открыть в 3D</span>
                  </>
                )}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
