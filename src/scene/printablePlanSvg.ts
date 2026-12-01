import { APT, ROOM } from './dimensions';
import {
  CustomApartmentProject,
  OPENING_KIND_META,
  OpeningWall,
  PlanOpening,
  PlanRoom,
} from './apartmentPlan';

export type PrintUnit = 'cm' | 'mm';

export interface PrintablePlanOptions {
  unit: PrintUnit;
  showDetailedDims: boolean;
  showFixtures: boolean;
  projectTitle?: string;
}

export interface RoomExplicationRow {
  index: number;
  name: string;
  dimensionsLabel: string;
  areaM2: number;
  isBalcony?: boolean;
  note?: string;
}

export interface PlanExplicationSummary {
  rows: RoomExplicationRow[];
  interiorAreaM2: number;
  balconyAreaM2: number;
  totalWithBalconyM2: number;
  ceilingHeightM: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDim(meters: number, unit: PrintUnit): string {
  const absM = Math.max(0, Math.abs(meters));
  if (unit === 'mm') {
    return String(Math.round(absM * 1000));
  }
  const cm = Math.round(absM * 1000) / 10;
  return Number.isInteger(cm) ? String(cm) : cm.toFixed(1);
}

function fmtArea(m2: number): string {
  return m2.toFixed(2).replace('.', ',');
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function formatDateRu(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

/**
 * Computes exact floor area of every separated room in the built-in Demo apartment
 * directly from live APT & ROOM geometry.
 */
export function computeDemoRoomExplication(unit: PrintUnit = 'cm'): PlanExplicationSummary {
  const closetNorthFace = APT.BED_CLOSET_Z - APT.THIN_T * 0.5;
  const closetSouthFace = APT.BED_CLOSET_Z + APT.THIN_T * 0.5;
  const fridgeBackZ = APT.Z_HALL_S + APT.NICHE_DIVIDER_T;

  const bedW = APT.X1 - APT.X0;
  const bedD = closetNorthFace - APT.Z1;
  const bedArea = round2(bedW * bedD);

  const closetD = APT.Z2 - closetSouthFace;
  const closetArea = round2(bedW * closetD);

  const livW = APT.X3 - APT.X2;
  const livD = APT.Z2 - APT.Z1;
  const livArea = round2(
    livW * livD -
      APT.LIV_RISER_W * APT.LIV_RISER_D -
      APT.LIV_SE_RISER_W * APT.LIV_SE_RISER_D
  );

  const openCorrW = APT.X5 - APT.X3;
  const openCorrD = APT.Z_HALL_CLOSET_N - APT.Z1;
  const washerW = APT.X5 - APT.X4;
  const washerD = APT.Z_HALL_S - APT.Z_HALL_CLOSET_N;
  const corridorArea = round2(openCorrW * openCorrD + washerW * washerD);

  const vestW = APT.X_VEST_E - APT.X_HALL_W;
  const vestD = APT.Z_ARCH_N - APT.Z0;
  const archW = APT.X_ARCH_R - APT.X_ARCH_L;
  const archD = APT.Z1 - APT.Z_ARCH_N;
  const vestArea = round2(vestW * vestD + archW * archD);

  const bathClearLen = ROOM.LEDGE_X; // 2.65 m clear to installation tile
  const bathBoxLen = ROOM.LEDGE_X - ROOM.COL_X0; // 1.07 m protruding Terrazzo wall
  const bathArea = round2(ROOM.D * bathClearLen - bathBoxLen * ROOM.COL_Z);

  const kitW = APT.X7 - APT.X4;
  const kitD = APT.Z2 - APT.Z_KIT_N;
  const fridgeD = Math.max(0, APT.Z_KIT_N - fridgeBackZ);
  const kitArea = round2(kitW * kitD + washerW * fridgeD);

  const balcX0 = APT.WIN_LIV_X0 - 0.3;
  const balcX1 = APT.BALC_DOOR_X1 + 0.28;
  const balcW = Math.max(0.5, balcX1 - balcX0);
  const balcD = APT.BALC_DEPTH;
  const balcArea = round2(balcW * balcD);

  const rows: RoomExplicationRow[] = [
    {
      index: 1,
      name: 'Санузел',
      dimensionsLabel: `${fmtDim(ROOM.D, unit)} × ${fmtDim(bathClearLen, unit)}`,
      areaM2: bathArea,
      note: 'без коробов',
    },
    {
      index: 2,
      name: 'Прихожая (тамбур)',
      dimensionsLabel: `${fmtDim(vestW, unit)} × ${fmtDim(vestD, unit)}`,
      areaM2: vestArea,
      note: 'с аркой',
    },
    {
      index: 3,
      name: 'Коридор и ниша СМ',
      dimensionsLabel: `${fmtDim(washerW, unit)} × ${fmtDim(APT.Z_HALL_S - APT.Z1, unit)}`,
      areaM2: corridorArea,
    },
    {
      index: 4,
      name: 'Кухня',
      dimensionsLabel: `${fmtDim(kitW, unit)} × ${fmtDim(kitD, unit)}`,
      areaM2: kitArea,
      note: 'с нишей хол.',
    },
    {
      index: 5,
      name: 'Гостиная',
      dimensionsLabel: `${fmtDim(livW, unit)} × ${fmtDim(livD, unit)}`,
      areaM2: livArea,
      note: 'без коробов',
    },
    {
      index: 6,
      name: 'Спальня',
      dimensionsLabel: `${fmtDim(bedW, unit)} × ${fmtDim(bedD, unit)}`,
      areaM2: bedArea,
    },
    {
      index: 7,
      name: 'Гардеробная',
      dimensionsLabel: `${fmtDim(bedW, unit)} × ${fmtDim(closetD, unit)}`,
      areaM2: closetArea,
    },
    {
      index: 8,
      name: 'Балкон',
      dimensionsLabel: `${fmtDim(balcW, unit)} × ${fmtDim(balcD, unit)}`,
      areaM2: balcArea,
      isBalcony: true,
    },
  ];

  const interiorAreaM2 = round2(
    rows.filter((r) => !r.isBalcony).reduce((sum, r) => sum + r.areaM2, 0)
  );
  const balconyAreaM2 = round2(
    rows.filter((r) => r.isBalcony).reduce((sum, r) => sum + r.areaM2, 0)
  );

  return {
    rows,
    interiorAreaM2,
    balconyAreaM2,
    totalWithBalconyM2: round2(interiorAreaM2 + balconyAreaM2),
    ceilingHeightM: APT.H,
  };
}

export function computeCustomRoomExplication(
  project: CustomApartmentProject,
  unit: PrintUnit = 'cm'
): PlanExplicationSummary {
  const rows: RoomExplicationRow[] = project.rooms.map((r, i) => ({
    index: i + 1,
    name: r.name,
    dimensionsLabel: `${fmtDim(r.width, unit)} × ${fmtDim(r.depth, unit)}`,
    areaM2: round2(r.width * r.depth),
    isBalcony: r.kind === 'balcony',
  }));

  const interiorAreaM2 = round2(
    rows.filter((r) => !r.isBalcony).reduce((sum, r) => sum + r.areaM2, 0)
  );
  const balconyAreaM2 = round2(
    rows.filter((r) => r.isBalcony).reduce((sum, r) => sum + r.areaM2, 0)
  );

  return {
    rows,
    interiorAreaM2,
    balconyAreaM2,
    totalWithBalconyM2: round2(interiorAreaM2 + balconyAreaM2),
    ceilingHeightM: project.ceilingHeightM,
  };
}

type DimColorKind = 'wall' | 'window' | 'door' | 'total';

const DIM_COLORS: Record<DimColorKind, { line: string; text: string }> = {
  wall: { line: '#3b423f', text: '#1d2220' },
  window: { line: '#226585', text: '#154a63' },
  door: { line: '#9c4e2b', text: '#7d391c' },
  total: { line: '#151817', text: '#111312' },
};

interface SvgBuilderCtx {
  px: (wx: number) => number;
  py: (wz: number) => number;
  scale: number;
  unit: PrintUnit;
  out: string[];
}

function pushRect(
  ctx: SvgBuilderCtx,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  attrs: string
) {
  const left = ctx.px(Math.min(x0, x1));
  const top = ctx.py(Math.min(z0, z1));
  const w = Math.abs(x1 - x0) * ctx.scale;
  const h = Math.abs(z1 - z0) * ctx.scale;
  if (w < 0.2 || h < 0.2) return;
  ctx.out.push(
    `<rect x="${left.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" ${attrs}/>`
  );
}

/**
 * Architectural horizontal dimension line (runs along X at world Z = lineZ)
 * with optional extension lines from anchorZ, 45° architectural tick marks, and clean haloed text.
 */
function pushDimX(
  ctx: SvgBuilderCtx,
  x0: number,
  x1: number,
  lineZ: number,
  opts?: {
    kind?: DimColorKind;
    label?: string;
    anchorZ?: number;
    labelDy?: number;
    fontSize?: number;
    bold?: boolean;
    compact?: boolean;
  }
) {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const spanM = maxX - minX;
  if (spanM < 0.015) return;

  const kind = opts?.kind ?? 'wall';
  const col = DIM_COLORS[kind];
  const p0 = ctx.px(minX);
  const p1 = ctx.px(maxX);
  const py = ctx.py(lineZ);
  const spanPx = p1 - p0;
  const tick = kind === 'total' ? 4.2 : 3.2;
  const label = opts?.label ?? fmtDim(spanM, ctx.unit);
  const fontSize = opts?.fontSize ?? (kind === 'total' ? 11.5 : spanPx < 24 ? 8.2 : 9.4);
  const labelDy = opts?.labelDy ?? -4.5;
  const sw = kind === 'total' ? 1.15 : 0.78;

  // Extension lines
  if (opts?.anchorZ !== undefined) {
    const ay = ctx.py(opts.anchorZ);
    const dir = py >= ay ? 1 : -1;
    const extStart = ay + dir * 2.5;
    const extEnd = py + dir * 4.5;
    ctx.out.push(
      `<line x1="${p0.toFixed(1)}" y1="${extStart.toFixed(1)}" x2="${p0.toFixed(1)}" y2="${extEnd.toFixed(1)}" stroke="${col.line}" stroke-width="0.45" stroke-opacity="0.55"/>`,
      `<line x1="${p1.toFixed(1)}" y1="${extStart.toFixed(1)}" x2="${p1.toFixed(1)}" y2="${extEnd.toFixed(1)}" stroke="${col.line}" stroke-width="0.45" stroke-opacity="0.55"/>`
    );
  }

  // Main dimension line + 45-degree architectural ticks
  ctx.out.push(
    `<line x1="${(p0 - 3).toFixed(1)}" y1="${py.toFixed(1)}" x2="${(p1 + 3).toFixed(1)}" y2="${py.toFixed(1)}" stroke="${col.line}" stroke-width="${sw}"/>`,
    `<line x1="${(p0 - tick).toFixed(1)}" y1="${(py + tick).toFixed(1)}" x2="${(p0 + tick).toFixed(1)}" y2="${(py - tick).toFixed(1)}" stroke="${col.line}" stroke-width="${(sw + 0.3).toFixed(2)}"/>`,
    `<line x1="${(p1 - tick).toFixed(1)}" y1="${(py + tick).toFixed(1)}" x2="${(p1 + tick).toFixed(1)}" y2="${(py - tick).toFixed(1)}" stroke="${col.line}" stroke-width="${(sw + 0.3).toFixed(2)}"/>`
  );

  const midX = (p0 + p1) * 0.5;
  const ty = py + labelDy;
  const fw = opts?.bold || kind === 'total' ? '700' : '600';
  ctx.out.push(
    `<text x="${midX.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="${fontSize}" font-weight="${fw}" fill="${col.text}" stroke="#ffffff" stroke-width="3.6" paint-order="stroke" stroke-linejoin="round">${escapeXml(label)}</text>`
  );
}

/**
 * Architectural vertical dimension line (runs along Z at world X = lineX)
 * with rotated architectural text (-90°).
 */
function pushDimZ(
  ctx: SvgBuilderCtx,
  z0: number,
  z1: number,
  lineX: number,
  opts?: {
    kind?: DimColorKind;
    label?: string;
    anchorX?: number;
    labelDx?: number;
    fontSize?: number;
    bold?: boolean;
    horizontalText?: boolean;
  }
) {
  const minZ = Math.min(z0, z1);
  const maxZ = Math.max(z0, z1);
  const spanM = maxZ - minZ;
  if (spanM < 0.015) return;

  const kind = opts?.kind ?? 'wall';
  const col = DIM_COLORS[kind];
  const p0 = ctx.py(minZ);
  const p1 = ctx.py(maxZ);
  const px = ctx.px(lineX);
  const spanPx = p1 - p0;
  const tick = kind === 'total' ? 4.2 : 3.2;
  const label = opts?.label ?? fmtDim(spanM, ctx.unit);
  const fontSize = opts?.fontSize ?? (kind === 'total' ? 11.5 : spanPx < 24 ? 8.2 : 9.4);
  const labelDx = opts?.labelDx ?? -5;
  const sw = kind === 'total' ? 1.15 : 0.78;

  if (opts?.anchorX !== undefined) {
    const ax = ctx.px(opts.anchorX);
    const dir = px >= ax ? 1 : -1;
    const extStart = ax + dir * 2.5;
    const extEnd = px + dir * 4.5;
    ctx.out.push(
      `<line x1="${extStart.toFixed(1)}" y1="${p0.toFixed(1)}" x2="${extEnd.toFixed(1)}" y2="${p0.toFixed(1)}" stroke="${col.line}" stroke-width="0.45" stroke-opacity="0.55"/>`,
      `<line x1="${extStart.toFixed(1)}" y1="${p1.toFixed(1)}" x2="${extEnd.toFixed(1)}" y2="${p1.toFixed(1)}" stroke="${col.line}" stroke-width="0.45" stroke-opacity="0.55"/>`
    );
  }

  ctx.out.push(
    `<line x1="${px.toFixed(1)}" y1="${(p0 - 3).toFixed(1)}" x2="${px.toFixed(1)}" y2="${(p1 + 3).toFixed(1)}" stroke="${col.line}" stroke-width="${sw}"/>`,
    `<line x1="${(px - tick).toFixed(1)}" y1="${(p0 + tick).toFixed(1)}" x2="${(px + tick).toFixed(1)}" y2="${(p0 - tick).toFixed(1)}" stroke="${col.line}" stroke-width="${(sw + 0.3).toFixed(2)}"/>`,
    `<line x1="${(px - tick).toFixed(1)}" y1="${(p1 + tick).toFixed(1)}" x2="${(px + tick).toFixed(1)}" y2="${(p1 - tick).toFixed(1)}" stroke="${col.line}" stroke-width="${(sw + 0.3).toFixed(2)}"/>`
  );

  const midY = (p0 + p1) * 0.5;
  const fw = opts?.bold || kind === 'total' ? '700' : '600';
  if (opts?.horizontalText) {
    const anchor = labelDx >= 0 ? 'start' : 'end';
    ctx.out.push(
      `<text x="${(px + labelDx).toFixed(1)}" y="${(midY + 3).toFixed(1)}" text-anchor="${anchor}" font-family="'JetBrains Mono', monospace" font-size="${fontSize}" font-weight="${fw}" fill="${col.text}" stroke="#ffffff" stroke-width="3.6" paint-order="stroke" stroke-linejoin="round">${escapeXml(label)}</text>`
    );
  } else {
    const tx = px + labelDx;
    ctx.out.push(
      `<text x="${tx.toFixed(1)}" y="${midY.toFixed(1)}" transform="rotate(-90 ${tx.toFixed(1)} ${midY.toFixed(1)})" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="${fontSize}" font-weight="${fw}" fill="${col.text}" stroke="#ffffff" stroke-width="3.6" paint-order="stroke" stroke-linejoin="round">${escapeXml(label)}</text>`
    );
  }
}

function pushCallout(
  ctx: SvgBuilderCtx,
  targetX: number,
  targetZ: number,
  labelX: number,
  labelZ: number,
  text: string,
  color = '#2b322f',
  anchor: 'start' | 'middle' | 'end' = 'start'
) {
  const x0 = ctx.px(targetX);
  const y0 = ctx.py(targetZ);
  const x1 = ctx.px(labelX);
  const y1 = ctx.py(labelZ);
  ctx.out.push(
    `<circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="2" fill="${color}"/>`,
    `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${color}" stroke-width="0.65" stroke-dasharray="2.5 2"/>`,
    `<text x="${(x1 + (anchor === 'start' ? 3 : anchor === 'end' ? -3 : 0)).toFixed(1)}" y="${(y1 + 3).toFixed(1)}" text-anchor="${anchor}" font-family="'JetBrains Mono', monospace" font-size="8.6" font-weight="600" fill="${color}" stroke="#ffffff" stroke-width="3.5" paint-order="stroke">${escapeXml(text)}</text>`
  );
}

/** Architectural window symbol inside a wall band */
function pushWindowSymbol(
  ctx: SvgBuilderCtx,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  orientation: 'horizontal' | 'vertical',
  isBalconyDoor = false
) {
  const left = ctx.px(Math.min(x0, x1));
  const top = ctx.py(Math.min(z0, z1));
  const w = Math.abs(x1 - x0) * ctx.scale;
  const h = Math.abs(z1 - z0) * ctx.scale;
  const fill = isBalconyDoor ? '#e4f2ef' : '#e6f2f8';
  const stroke = isBalconyDoor ? '#1f6c64' : '#226585';

  ctx.out.push(
    `<rect x="${left.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" stroke="#1c1e1d" stroke-width="0.9"/>`
  );

  if (orientation === 'horizontal') {
    const yGlass1 = top + h * 0.56;
    const yGlass2 = top + h * 0.72;
    ctx.out.push(
      `<line x1="${left.toFixed(1)}" y1="${yGlass1.toFixed(1)}" x2="${(left + w).toFixed(1)}" y2="${yGlass1.toFixed(1)}" stroke="${stroke}" stroke-width="1.2"/>`,
      `<line x1="${left.toFixed(1)}" y1="${yGlass2.toFixed(1)}" x2="${(left + w).toFixed(1)}" y2="${yGlass2.toFixed(1)}" stroke="${stroke}" stroke-width="1.2"/>`,
      // Center mullion
      `<line x1="${(left + w * (isBalconyDoor ? 0.25 : 0.5)).toFixed(1)}" y1="${(yGlass1 - 2).toFixed(1)}" x2="${(left + w * (isBalconyDoor ? 0.25 : 0.5)).toFixed(1)}" y2="${(yGlass2 + 2).toFixed(1)}" stroke="${stroke}" stroke-width="1.1"/>`
    );
  } else {
    const xGlass1 = left + w * 0.28;
    const xGlass2 = left + w * 0.44;
    ctx.out.push(
      `<line x1="${xGlass1.toFixed(1)}" y1="${top.toFixed(1)}" x2="${xGlass1.toFixed(1)}" y2="${(top + h).toFixed(1)}" stroke="${stroke}" stroke-width="1.2"/>`,
      `<line x1="${xGlass2.toFixed(1)}" y1="${top.toFixed(1)}" x2="${xGlass2.toFixed(1)}" y2="${(top + h).toFixed(1)}" stroke="${stroke}" stroke-width="1.2"/>`,
      `<line x1="${(xGlass1 - 2).toFixed(1)}" y1="${(top + h * 0.5).toFixed(1)}" x2="${(xGlass2 + 2).toFixed(1)}" y2="${(top + h * 0.5).toFixed(1)}" stroke="${stroke}" stroke-width="1.1"/>`
    );
  }
}

/** Crisp architectural door leaf + 90° swing arc */
function pushDoorArc(
  ctx: SvgBuilderCtx,
  hingeX: number,
  hingeZ: number,
  closedX: number,
  closedZ: number,
  openX: number,
  openZ: number,
  sweepFlag: 0 | 1,
  color = '#7d391c'
) {
  const hx = ctx.px(hingeX);
  const hz = ctx.py(hingeZ);
  const cx = ctx.px(closedX);
  const cz = ctx.py(closedZ);
  const ox = ctx.px(openX);
  const oz = ctx.py(openZ);
  const r = Math.hypot(cx - hx, cz - hz);
  ctx.out.push(
    `<line x1="${hx.toFixed(1)}" y1="${hz.toFixed(1)}" x2="${ox.toFixed(1)}" y2="${oz.toFixed(1)}" stroke="${color}" stroke-width="1.45"/>`,
    `<path d="M ${cx.toFixed(1)} ${cz.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${sweepFlag} ${ox.toFixed(1)} ${oz.toFixed(1)}" fill="none" stroke="${color}" stroke-width="0.75" stroke-dasharray="3 2.5" stroke-opacity="0.8"/>`
  );
}

/** Room label (index circle + title + crisp m² area) */
function pushRoomBadge(
  ctx: SvgBuilderCtx,
  worldX: number,
  worldZ: number,
  index: number,
  name: string,
  areaM2: number,
  compact = false
) {
  const cx = ctx.px(worldX);
  const cy = ctx.py(worldZ);
  const nameSize = compact ? 10 : 11.5;
  const areaSize = compact ? 10.5 : 12;

  ctx.out.push(
    `<g>`,
    `<circle cx="${cx.toFixed(1)}" cy="${(cy - (compact ? 15 : 18)).toFixed(1)}" r="${compact ? 7.5 : 9}" fill="#ffffff" stroke="#1f2422" stroke-width="1.1"/>`,
    `<text x="${cx.toFixed(1)}" y="${(cy - (compact ? 11.8 : 14.5)).toFixed(1)}" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="${compact ? 8.5 : 9.5}" font-weight="700" fill="#151817">${index}</text>`,
    `<text x="${cx.toFixed(1)}" y="${(cy + 1).toFixed(1)}" text-anchor="middle" font-family="'Manrope', -apple-system, sans-serif" font-size="${nameSize}" font-weight="700" fill="#181c1a" stroke="#ffffff" stroke-width="4" paint-order="stroke">${escapeXml(name)}</text>`,
    `<text x="${cx.toFixed(1)}" y="${(cy + (compact ? 14 : 16)).toFixed(1)}" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="${areaSize}" font-weight="700" fill="#2f523a" stroke="#ffffff" stroke-width="4" paint-order="stroke">${fmtArea(areaM2)} м²</text>`,
    `</g>`
  );
}

/** Common A4 Landscape frame, title block, explication table, legend, North arrow & scale bar */
function wrapArchitecturalSheet(params: {
  title: string;
  subtitle: string;
  unit: PrintUnit;
  scalePxPerM: number;
  explication: PlanExplicationSummary;
  drawingContent: string;
  legendNotes: Array<{ label: string; value: string }>;
}): string {
  const W = 1680;
  const H = 1188;
  const panelX = 1278;
  const panelW = 368;
  const unitText = params.unit === 'cm' ? 'см' : 'мм';

  // Approximate print scale ratio (A4 landscape printable width ≈ 285 mm -> 1632 SVG px -> 5.726 px/mm)
  // Real drawing scale: 1 meter in world = scalePxPerM SVG px = (scalePxPerM / 5.726) mm on A4 -> ratio = 1000 / mm
  const approxDenom = Math.max(20, Math.round(1000 / (params.scalePxPerM / 5.726) / 5) * 5);

  // Build explication table rows
  const rowStartY = 230;
  const rowH = 34;
  const tableRowsSvg: string[] = [];
  params.explication.rows.forEach((row, idx) => {
    const ry = rowStartY + idx * rowH;
    const rowBg = row.isBalcony ? '#f4f8f7' : idx % 2 === 1 ? '#f8f9f8' : '#ffffff';
    tableRowsSvg.push(
      `<rect x="${panelX + 16}" y="${ry}" width="${panelW - 32}" height="${rowH}" fill="${rowBg}"/>`,
      `<line x1="${panelX + 16}" y1="${ry + rowH}" x2="${panelX + panelW - 16}" y2="${ry + rowH}" stroke="#e2e5e3" stroke-width="0.7"/>`,
      `<text x="${panelX + 26}" y="${ry + 21}" font-family="'JetBrains Mono', monospace" font-size="10.5" font-weight="700" fill="#2c3330">${row.index}</text>`,
      `<text x="${panelX + 48}" y="${ry + 16}" font-family="'Manrope', sans-serif" font-size="11.2" font-weight="600" fill="#181c1a">${escapeXml(row.name)}</text>`,
      `<text x="${panelX + 48}" y="${ry + 28.5}" font-family="'JetBrains Mono', monospace" font-size="8.6" fill="#6b736f">${escapeXml(row.dimensionsLabel)} ${unitText}${row.note ? ` · ${escapeXml(row.note)}` : ''}</text>`,
      `<text x="${panelX + panelW - 22}" y="${ry + 21}" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="11.5" font-weight="700" fill="#181c1a">${fmtArea(row.areaM2)}</text>`
    );
  });

  const totalsY = rowStartY + params.explication.rows.length * rowH + 12;

  // Legend & Opening Heights block
  const legendStartY = Math.max(totalsY + 122, 690);
  const legendItemsSvg: string[] = [];
  params.legendNotes.forEach((item, i) => {
    const ly = legendStartY + 34 + i * 24;
    if (ly > H - 155) return;
    legendItemsSvg.push(
      `<text x="${panelX + 18}" y="${ly}" font-family="'Manrope', sans-serif" font-size="10.5" fill="#4b524f">${escapeXml(item.label)}</text>`,
      `<text x="${panelX + panelW - 18}" y="${ly}" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="10.5" font-weight="600" fill="#181c1a">${escapeXml(item.value)}</text>`,
      `<line x1="${panelX + 18}" y1="${ly + 7}" x2="${panelX + panelW - 18}" y2="${ly + 7}" stroke="#eceeed" stroke-width="0.6"/>`
    );
  });

  // Scale bar (3 meters) at bottom-left of drawing area
  const scaleBarX = 64;
  const scaleBarY = 1118;
  const oneMeterPx = params.scalePxPerM;

  // North arrow at top-left of drawing area
  const northX = 76;
  const northY = 84;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="background:#ffffff;">
  <defs>
    <pattern id="hatch-box" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="7" height="7" fill="#eef0ef"/>
      <line x1="0" y1="0" x2="0" y2="7" stroke="#7d8480" stroke-width="1.1"/>
    </pattern>
    <pattern id="hatch-ext" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="8" height="8" fill="#2e3331"/>
      <line x1="0" y1="0" x2="0" y2="8" stroke="#474e4b" stroke-width="1.2"/>
    </pattern>
    <pattern id="hatch-balc" width="12" height="12" patternUnits="userSpaceOnUse">
      <rect width="12" height="12" fill="#f7faf9"/>
      <path d="M 12 0 L 0 0 0 12" fill="none" stroke="#dce4e1" stroke-width="0.6"/>
    </pattern>
  </defs>

  <!-- Pure White Paper Background -->
  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>

  <!-- Outer Architectural Frame (GOST-inspired clean double border) -->
  <rect x="20" y="20" width="${W - 40}" height="${H - 40}" fill="none" stroke="#181b1a" stroke-width="1.8"/>
  <rect x="26" y="26" width="${W - 52}" height="${H - 52}" fill="none" stroke="#8a918d" stroke-width="0.6"/>

  <!-- Vertical Divider between Drawing Area and Right Architectural Sidebar -->
  <line x1="${panelX}" y1="26" x2="${panelX}" y2="${H - 26}" stroke="#181b1a" stroke-width="1.2"/>

  <!-- Subtle Drawing Area Header -->
  <text x="116" y="66" font-family="'Manrope', -apple-system, sans-serif" font-size="15" font-weight="700" letter-spacing="0.06em" fill="#181c1a">ОБМЕРНЫЙ ПЛАН ПОМЕЩЕНИЙ</text>
  <text x="116" y="84" font-family="'JetBrains Mono', monospace" font-size="10.2" fill="#5b635f">Все размеры указаны в ${unitText === 'см' ? 'сантиметрах (см)' : 'миллиметрах (мм)'} · Высота потолков H = ${fmtDim(params.explication.ceilingHeightM, params.unit)} ${unitText}</text>

  <!-- Minimalist Architectural North Arrow -->
  <g transform="translate(${northX}, ${northY})">
    <circle cx="0" cy="0" r="18" fill="none" stroke="#2c322f" stroke-width="0.9"/>
    <polygon points="0,-14 5,4 0,0" fill="#181c1a"/>
    <polygon points="0,-14 -5,4 0,0" fill="#ffffff" stroke="#181c1a" stroke-width="0.9"/>
    <text x="0" y="-22" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="9.5" font-weight="700" fill="#181c1a">С</text>
  </g>

  <!-- Main Architectural Vector Plan -->
  <g id="floorplan-drawing">
    ${params.drawingContent}
  </g>

  <!-- Graphical Scale Bar (bottom-left) -->
  <g transform="translate(${scaleBarX}, ${scaleBarY})">
    <text x="0" y="-8" font-family="'JetBrains Mono', monospace" font-size="9.5" font-weight="600" fill="#464d4a">Линейный масштаб (~1:${approxDenom} на листе A4)</text>
    <rect x="0" y="0" width="${(oneMeterPx * 0.5).toFixed(1)}" height="6" fill="#181c1a" stroke="#181c1a" stroke-width="0.8"/>
    <rect x="${(oneMeterPx * 0.5).toFixed(1)}" y="0" width="${(oneMeterPx * 0.5).toFixed(1)}" height="6" fill="#ffffff" stroke="#181c1a" stroke-width="0.8"/>
    <rect x="${oneMeterPx.toFixed(1)}" y="0" width="${oneMeterPx.toFixed(1)}" height="6" fill="#181c1a" stroke="#181c1a" stroke-width="0.8"/>
    <rect x="${(oneMeterPx * 2).toFixed(1)}" y="0" width="${oneMeterPx.toFixed(1)}" height="6" fill="#ffffff" stroke="#181c1a" stroke-width="0.8"/>
    <text x="0" y="18" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="9" fill="#3a413e">0</text>
    <text x="${oneMeterPx.toFixed(1)}" y="18" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="9" fill="#3a413e">1 м</text>
    <text x="${(oneMeterPx * 2).toFixed(1)}" y="18" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="9" fill="#3a413e">2 м</text>
    <text x="${(oneMeterPx * 3).toFixed(1)}" y="18" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="9" fill="#3a413e">3 м</text>
  </g>

  <!-- Color Key (bottom-center of drawing area) -->
  <g transform="translate(520, 1122)">
    <line x1="0" y1="0" x2="22" y2="0" stroke="${DIM_COLORS.wall.line}" stroke-width="1.4"/>
    <text x="28" y="3.5" font-family="'Manrope', sans-serif" font-size="10" fill="#3a413e">Стены и простенки</text>
    <line x1="168" y1="0" x2="190" y2="0" stroke="${DIM_COLORS.window.line}" stroke-width="1.4"/>
    <text x="196" y="3.5" font-family="'Manrope', sans-serif" font-size="10" fill="#154a63">Окна и ниши</text>
    <line x1="300" y1="0" x2="322" y2="0" stroke="${DIM_COLORS.door.line}" stroke-width="1.4"/>
    <text x="328" y="3.5" font-family="'Manrope', sans-serif" font-size="10" fill="#7d391c">Двери и проёмы</text>
    <rect x="448" y="-5" width="16" height="10" fill="url(#hatch-box)" stroke="#181c1a" stroke-width="0.8"/>
    <text x="470" y="3.5" font-family="'Manrope', sans-serif" font-size="10" fill="#3a413e">Короба / стояки</text>
  </g>

  <!-- =================================================================== -->
  <!-- RIGHT ARCHITECTURAL SIDEBAR: EXPLICATION + LEGEND + TITLE BLOCK     -->
  <!-- =================================================================== -->

  <!-- Project Header -->
  <text x="${panelX + 18}" y="62" font-family="'Manrope', sans-serif" font-size="15.5" font-weight="700" fill="#151817">${escapeXml(params.title)}</text>
  <text x="${panelX + 18}" y="82" font-family="'Manrope', sans-serif" font-size="10.8" fill="#5b635f">${escapeXml(params.subtitle)}</text>
  <line x1="${panelX}" y1="102" x2="${W - 26}" y2="102" stroke="#cfd4d1" stroke-width="0.9"/>

  <!-- Primary KPI Summary Strip -->
  <g transform="translate(${panelX + 18}, 126)">
    <text x="0" y="0" font-family="'Manrope', sans-serif" font-size="9.5" font-weight="600" fill="#68706c">ВНУТРЕННЯЯ ПЛОЩАДЬ</text>
    <text x="0" y="24" font-family="'JetBrains Mono', monospace" font-size="20" font-weight="700" fill="#181c1a">${fmtArea(params.explication.interiorAreaM2)} м²</text>
    ${
      params.explication.balconyAreaM2 > 0
        ? `<text x="192" y="0" font-family="'Manrope', sans-serif" font-size="9.5" font-weight="600" fill="#68706c">С БАЛКОНОМ</text>
           <text x="192" y="24" font-family="'JetBrains Mono', monospace" font-size="20" font-weight="700" fill="#2f523a">${fmtArea(params.explication.totalWithBalconyM2)} м²</text>`
        : `<text x="192" y="0" font-family="'Manrope', sans-serif" font-size="9.5" font-weight="600" fill="#68706c">ПОТОЛКИ</text>
           <text x="192" y="24" font-family="'JetBrains Mono', monospace" font-size="20" font-weight="700" fill="#2f523a">${fmtDim(params.explication.ceilingHeightM, params.unit)} ${unitText}</text>`
    }
  </g>
  <line x1="${panelX}" y1="168" x2="${W - 26}" y2="168" stroke="#cfd4d1" stroke-width="0.9"/>

  <!-- Explication Table Header -->
  <text x="${panelX + 18}" y="196" font-family="'Manrope', sans-serif" font-size="11.5" font-weight="700" letter-spacing="0.04em" fill="#181c1a">ЭКСПЛИКАЦИЯ ПОМЕЩЕНИЙ</text>
  <rect x="${panelX + 16}" y="206" width="${panelW - 32}" height="24" fill="#eef1ef"/>
  <text x="${panelX + 26}" y="222" font-family="'JetBrains Mono', monospace" font-size="9.5" font-weight="700" fill="#464d4a">№</text>
  <text x="${panelX + 48}" y="222" font-family="'Manrope', sans-serif" font-size="9.5" font-weight="700" fill="#464d4a">Помещение / габариты</text>
  <text x="${panelX + panelW - 22}" y="222" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="9.5" font-weight="700" fill="#464d4a">м²</text>

  <!-- Explication Rows -->
  ${tableRowsSvg.join('\n  ')}

  <!-- Explication Totals -->
  <rect x="${panelX + 16}" y="${totalsY}" width="${panelW - 32}" height="30" fill="#1e2421"/>
  <text x="${panelX + 26}" y="${totalsY + 19}" font-family="'Manrope', sans-serif" font-size="11" font-weight="700" fill="#ffffff">Итого внутренняя</text>
  <text x="${panelX + panelW - 22}" y="${totalsY + 19}" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="12" font-weight="700" fill="#cfe2d4">${fmtArea(params.explication.interiorAreaM2)} м²</text>
  ${
    params.explication.balconyAreaM2 > 0
      ? `<rect x="${panelX + 16}" y="${totalsY + 34}" width="${panelW - 32}" height="26" fill="#edf3ef" stroke="#c3d1c7" stroke-width="0.8"/>
         <text x="${panelX + 26}" y="${totalsY + 51}" font-family="'Manrope', sans-serif" font-size="10.5" font-weight="700" fill="#1e3627">Всего с балконом</text>
         <text x="${panelX + panelW - 22}" y="${totalsY + 51}" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="11.5" font-weight="700" fill="#1e3627">${fmtArea(params.explication.totalWithBalconyM2)} м²</text>`
      : ''
  }

  <!-- Opening Heights & Technical Notes -->
  <line x1="${panelX}" y1="${legendStartY - 12}" x2="${W - 26}" y2="${legendStartY - 12}" stroke="#cfd4d1" stroke-width="0.9"/>
  <text x="${panelX + 18}" y="${legendStartY + 10}" font-family="'Manrope', sans-serif" font-size="11" font-weight="700" letter-spacing="0.04em" fill="#181c1a">ВЫСОТЫ И КОНСТРУКЦИИ</text>
  ${legendItemsSvg.join('\n  ')}

  <!-- Bottom Stamp Block (Штамп) -->
  <line x1="${panelX}" y1="${H - 118}" x2="${W - 26}" y2="${H - 118}" stroke="#181b1a" stroke-width="1.1"/>
  <line x1="${panelX}" y1="${H - 72}" x2="${W - 26}" y2="${H - 72}" stroke="#cfd4d1" stroke-width="0.8"/>
  <line x1="${panelX + 184}" y1="${H - 72}" x2="${panelX + 184}" y2="${H - 26}" stroke="#cfd4d1" stroke-width="0.8"/>
  <text x="${panelX + 18}" y="${H - 96}" font-family="'Manrope', sans-serif" font-size="9.5" fill="#6b736f">Документ</text>
  <text x="${panelX + 18}" y="${H - 81}" font-family="'Manrope', sans-serif" font-size="11.5" font-weight="700" fill="#181c1a">Обмерный план · Лист 1 из 1</text>
  <text x="${panelX + 18}" y="${H - 54}" font-family="'Manrope', sans-serif" font-size="9.2" fill="#6b736f">Дата экспорта</text>
  <text x="${panelX + 18}" y="${H - 38}" font-family="'JetBrains Mono', monospace" font-size="11" font-weight="600" fill="#181c1a">${formatDateRu()}</text>
  <text x="${panelX + 198}" y="${H - 54}" font-family="'Manrope', sans-serif" font-size="9.2" fill="#6b736f">Единицы / Формат</text>
  <text x="${panelX + 198}" y="${H - 38}" font-family="'JetBrains Mono', monospace" font-size="11" font-weight="600" fill="#181c1a">${unitText} · A4 Альбом</text>
</svg>`;
}

/**
 * Generates a complete, high-precision architectural vector SVG floorplan for the built-in Demo apartment
 * directly from live APT & ROOM measurements — every wall, pier, window, door, archway, riser box & room area.
 */
export function buildDemoFloorplanSvg(options: PrintablePlanOptions): string {
  const { unit, showDetailedDims, showFixtures } = options;
  const explication = computeDemoRoomExplication(unit);

  const ET = APT.EXT_T;
  const VT = APT.VEST_T;
  const BWT = ROOM.WALL_T;
  const closetNorthFace = APT.BED_CLOSET_Z - APT.THIN_T * 0.5;
  const closetSouthFace = APT.BED_CLOSET_Z + APT.THIN_T * 0.5;
  const fridgeBackZ = APT.Z_HALL_S + APT.NICHE_DIVIDER_T;

  const balcX0 = APT.WIN_LIV_X0 - 0.3;
  const balcX1 = APT.BALC_DOOR_X1 + 0.28;
  const balcZ0 = APT.Z2 + ET;
  const balcZ1 = balcZ0 + APT.BALC_DEPTH;

  const bathDoorZ0 = APT.Z1 + ROOM.DOOR_X0;
  const bathDoorZ1 = APT.Z1 + ROOM.DOOR_X1;
  const bathColZ0 = APT.Z1 + ROOM.COL_X0;
  const bathLedgeZ = APT.Z_BATH_S - ROOM.LEDGE_DEPTH;
  const bathColFaceX = APT.X7 - ROOM.COL_Z;

  // World bounding box including exterior walls & balcony
  const worldMinX = APT.X0 - ET;
  const worldMaxX = APT.X7 + ET;
  const worldMinZ = APT.Z0 - VT;
  const worldMaxZ = balcZ1;
  const worldW = worldMaxX - worldMinX;
  const worldH = worldMaxZ - worldMinZ;

  // Fit inside drawing zone (x: 36..1268, y: 98..1084) with dedicated margins for outer dimension chains
  const marginL = 174;
  const marginR = 160;
  const marginT = 72;
  const marginB = 112;
  const availW = 1232 - marginL - marginR;
  const availH = 986 - marginT - marginB;
  const scale = Math.min(availW / worldW, availH / worldH);

  const originX = 36 + marginL + (availW - worldW * scale) * 0.5 - worldMinX * scale;
  const originY = 98 + marginT + (availH - worldH * scale) * 0.5 - worldMinZ * scale;

  const ctx: SvgBuilderCtx = {
    px: (wx) => originX + wx * scale,
    py: (wz) => originY + wz * scale,
    scale,
    unit,
    out: [],
  };

  // -------------------------------------------------------------------------
  // 1. ROOM FLOOR FILLS (Clean subtle architectural tints — prints crisp on B&W too)
  // -------------------------------------------------------------------------
  // Bedroom + Walk-in Closet
  pushRect(ctx, APT.X0, APT.Z1, APT.X1, closetNorthFace, 'fill="#fbfbf9"');
  pushRect(ctx, APT.X0, closetSouthFace, APT.X1, APT.Z2, 'fill="#f5f5f2"');
  // Living Room
  pushRect(ctx, APT.X2, APT.Z1, APT.X3, APT.Z2, 'fill="#fbfbf9"');
  // Corridor + Washer niche
  pushRect(ctx, APT.X3, APT.Z1, APT.X5, APT.Z_HALL_CLOSET_N, 'fill="#f6f7f5"');
  pushRect(ctx, APT.X4, APT.Z_HALL_CLOSET_N, APT.X5, APT.Z_HALL_S, 'fill="#f3f5f3"');
  // Entry Vestibule + Archway floor
  pushRect(ctx, APT.X_HALL_W, APT.Z0, APT.X_VEST_E, APT.Z_ARCH_N, 'fill="#f6f7f5"');
  pushRect(ctx, APT.X_ARCH_L, APT.Z_ARCH_N, APT.X_ARCH_R, APT.Z1, 'fill="#f6f7f5"');
  // Bathroom
  pushRect(ctx, APT.X6, APT.Z1, APT.X7, APT.Z_BATH_S, 'fill="#f1f6f8"');
  // Kitchen + Fridge alcove
  pushRect(ctx, APT.X4, APT.Z_KIT_N, APT.X7, APT.Z2, 'fill="#faf8f4"');
  pushRect(ctx, APT.X4, fridgeBackZ, APT.X5, APT.Z_KIT_N, 'fill="#f5f2ec"');
  // Balcony slab with subtle tile grid
  pushRect(
    ctx,
    balcX0,
    balcZ0,
    balcX1,
    balcZ1,
    'fill="url(#hatch-balc)" stroke="#2c322f" stroke-width="1.3"'
  );
  // Balcony railing inner line
  pushRect(
    ctx,
    balcX0 + 0.06,
    balcZ0,
    balcX1 - 0.06,
    balcZ1 - 0.06,
    'fill="none" stroke="#6f7874" stroke-width="0.65"'
  );

  // Subtle dashed zone divider between Living Room & Open Corridor (X3, Z1..Z_HALL_CLOSET_N)
  ctx.out.push(
    `<line x1="${ctx.px(APT.X3).toFixed(1)}" y1="${ctx.py(APT.Z1).toFixed(1)}" x2="${ctx.px(APT.X3).toFixed(1)}" y2="${ctx.py(APT.Z_HALL_CLOSET_N).toFixed(1)}" stroke="#8d9691" stroke-width="0.8" stroke-dasharray="4 3"/>`
  );

  // -------------------------------------------------------------------------
  // 2. OPTIONAL SUBTLE SANITARY & ARCHITECTURAL FIXTURE OUTLINES
  // -------------------------------------------------------------------------
  if (showFixtures) {
    // Bathroom bathtub (North end, 68 x 164 cm)
    pushRect(
      ctx,
      APT.X6 + 0.02,
      APT.Z1 + 0.02,
      APT.X7 - 0.02,
      APT.Z1 + ROOM.TUB_W - 0.02,
      'fill="#ffffff" stroke="#7d8a8e" stroke-width="0.85"'
    );
    pushRect(
      ctx,
      APT.X6 + 0.09,
      APT.Z1 + 0.09,
      APT.X7 - 0.09,
      APT.Z1 + ROOM.TUB_W - 0.09,
      'fill="none" stroke="#9aa7ab" stroke-width="0.65" rx="6"'
    );
    // Linear shower drain
    pushRect(
      ctx,
      APT.X7 - 0.13,
      APT.Z1 + ROOM.DRAIN_X0,
      APT.X7 - 0.06,
      APT.Z1 + ROOM.DRAIN_X1,
      'fill="none" stroke="#859499" stroke-width="0.65"'
    );
    // Vanity + Washbasin mounted on Terrazzo box
    pushRect(
      ctx,
      bathColFaceX - 0.44,
      bathColZ0 + 0.08,
      bathColFaceX,
      bathColZ0 + 0.88,
      'fill="#ffffff" stroke="#7d8a8e" stroke-width="0.8"'
    );
    ctx.out.push(
      `<ellipse cx="${ctx.px(bathColFaceX - 0.22).toFixed(1)}" cy="${ctx.py(bathColZ0 + 0.48).toFixed(1)}" rx="${(0.14 * scale).toFixed(1)}" ry="${(0.22 * scale).toFixed(1)}" fill="none" stroke="#8f9ca0" stroke-width="0.7"/>`
    );
    // Wall-hung toilet at ledge
    const toiletX = APT.X7 - ROOM.TOILET_Z;
    ctx.out.push(
      `<rect x="${ctx.px(toiletX - 0.18).toFixed(1)}" y="${ctx.py(bathLedgeZ - 0.52).toFixed(1)}" width="${(0.36 * scale).toFixed(1)}" height="${(0.52 * scale).toFixed(1)}" rx="${(0.14 * scale).toFixed(1)}" fill="#ffffff" stroke="#7d8a8e" stroke-width="0.8"/>`
    );
    // Recessed radiator outlines under windows & closet niche
    const radStyle = 'fill="#ffffff" stroke="#8a918d" stroke-width="0.7"';
    pushRect(ctx, APT.X0 - 0.11, APT.WIN_BED2_Z0 + 0.16, APT.X0 - 0.02, APT.WIN_BED2_Z1 - 0.16, radStyle);
    pushRect(ctx, 1.38, APT.Z2 + 0.02, 1.9, APT.Z2 + 0.1, radStyle);
    pushRect(ctx, APT.WIN_LIV_X0 + 0.18, APT.Z2 + 0.02, APT.WIN_LIV_X1 - 0.06, APT.Z2 + 0.11, radStyle);
    pushRect(ctx, APT.WIN_KIT_X0 + 0.26, APT.Z2 + 0.02, APT.WIN_KIT_X1 - 0.14, APT.Z2 + 0.11, radStyle);
    // Washing machine & Fridge dotted footprint hints
    pushRect(
      ctx,
      APT.X4 + 0.08,
      APT.Z_HALL_S - 0.62,
      APT.X4 + 0.7,
      APT.Z_HALL_S - 0.04,
      'fill="none" stroke="#9aa29d" stroke-width="0.7" stroke-dasharray="3 2.5"'
    );
    pushRect(
      ctx,
      APT.X4 + 0.12,
      fridgeBackZ + 0.04,
      APT.X4 + 0.78,
      fridgeBackZ + 0.66,
      'fill="none" stroke="#9aa29d" stroke-width="0.7" stroke-dasharray="3 2.5"'
    );
  }

  // -------------------------------------------------------------------------
  // 3. ARCHITECTURAL WALL POCHÉS (Exterior 50 cm, Vestibule 20 cm, Partitions 12/10 cm)
  // -------------------------------------------------------------------------
  const extWallStyle = 'fill="url(#hatch-ext)" stroke="#111312" stroke-width="1.25"';
  const intWallStyle = 'fill="#4e5552" stroke="#181c1a" stroke-width="1.05"';
  const boxStyle = 'fill="url(#hatch-box)" stroke="#181c1a" stroke-width="1.05"';

  // --- North Exterior + Entry Vestibule ---
  pushRect(ctx, APT.X0 - ET, APT.Z_ARCH_N, APT.X_HALL_W - VT, APT.Z1, extWallStyle);
  pushRect(ctx, APT.X_HALL_W - VT, APT.Z0 - VT, APT.X_HALL_W, APT.Z1, extWallStyle);
  pushRect(ctx, APT.X_HALL_W, APT.Z0 - VT, APT.X_VEST_E + VT, APT.Z0, extWallStyle);
  // Vestibule East wall split by Entry Door
  pushRect(ctx, APT.X_VEST_E, APT.Z0, APT.X_VEST_E + VT, APT.ENTRY_DOOR_Z0, extWallStyle);
  pushRect(ctx, APT.X_VEST_E, APT.ENTRY_DOOR_Z1, APT.X_VEST_E + VT, APT.Z1 - BWT, extWallStyle);
  // Entry Archway 42.5 cm wall piers (left & right of 100 cm archway)
  pushRect(ctx, APT.X_HALL_W, APT.Z_ARCH_N, APT.X_ARCH_L, APT.Z1, extWallStyle);
  pushRect(ctx, APT.X_ARCH_R, APT.Z_ARCH_N, APT.X5, APT.Z1, extWallStyle);
  pushRect(ctx, APT.X5, APT.Z_ARCH_N, APT.X7 + ET, APT.Z1 - BWT, extWallStyle);
  // Bathroom North 12 cm wall
  pushRect(ctx, APT.X5, APT.Z1 - BWT, APT.X7 + BWT, APT.Z1, intWallStyle);

  // --- West Exterior Wall (split by 2 Bedroom windows) ---
  pushRect(ctx, APT.X0 - ET, APT.Z1, APT.X0, APT.WIN_BED1_Z0, extWallStyle);
  pushRect(ctx, APT.X0 - ET, APT.WIN_BED1_Z1, APT.X0, APT.WIN_BED2_Z0, extWallStyle);
  pushRect(ctx, APT.X0 - ET, APT.WIN_BED2_Z1, APT.X0, APT.Z2 + ET, extWallStyle);

  // --- East Exterior Wall (Bathroom East + Kitchen East) ---
  pushRect(ctx, APT.X7 + BWT, APT.Z1 - BWT, APT.X7 + ET, APT.Z_KIT_N, extWallStyle);
  pushRect(ctx, APT.X7, APT.Z1, APT.X7 + BWT, APT.Z_BATH_S, intWallStyle);
  pushRect(ctx, APT.X7, APT.Z_KIT_N, APT.X7 + ET, APT.Z2 + ET, extWallStyle);

  // --- South Exterior Wall (split by Closet niche, Living Window, Balcony Door, Kitchen Window) ---
  pushRect(ctx, APT.X0, APT.Z2, 1.26, APT.Z2 + ET, extWallStyle);
  pushRect(ctx, 1.26, APT.Z2 + 0.11, 2.31, APT.Z2 + ET, extWallStyle); // Closet radiator niche back
  pushRect(ctx, 2.31, APT.Z2, APT.WIN_LIV_X0, APT.Z2 + ET, extWallStyle);
  pushRect(ctx, APT.WIN_LIV_X1, APT.Z2, APT.BALC_DOOR_X0, APT.Z2 + ET, extWallStyle);
  pushRect(ctx, APT.BALC_DOOR_X1, APT.Z2, APT.WIN_KIT_X0, APT.Z2 + ET, extWallStyle);
  pushRect(ctx, APT.WIN_KIT_X1, APT.Z2, APT.X7, APT.Z2 + ET, extWallStyle);

  // --- Interior Partitions ---
  // Bedroom / Living wall (X1..X2, split by Bedroom doorway)
  pushRect(ctx, APT.X1, APT.Z1, APT.X2, APT.BED_DOOR_Z0, intWallStyle);
  pushRect(ctx, APT.X1, APT.BED_DOOR_Z1, APT.X2, APT.Z2, intWallStyle);
  // Bedroom walk-in closet partition (10 cm)
  pushRect(ctx, APT.X0, closetNorthFace, APT.BED_CLOSET_X1, closetSouthFace, intWallStyle);
  // Living / Kitchen partition (X3..X4, with rounded archway Z_KIT_PORTAL_N..Z_KIT_PORTAL_S)
  pushRect(ctx, APT.X3, APT.Z_HALL_CLOSET_N, APT.X4, APT.Z_KIT_PORTAL_N, intWallStyle);
  pushRect(ctx, APT.X3, APT.Z_KIT_PORTAL_S, APT.X4, APT.Z2, intWallStyle);
  // Divider between Washer & Fridge niches
  pushRect(ctx, APT.X4, APT.Z_HALL_S, APT.X5, fridgeBackZ, intWallStyle);
  // Bathroom West wall (X5..X6, split by Bathroom doorway) & South wall (Z_BATH_S..Z_KIT_N)
  pushRect(ctx, APT.X5, APT.Z1, APT.X6, bathDoorZ0, intWallStyle);
  pushRect(ctx, APT.X5, bathDoorZ1, APT.X6, APT.Z_KIT_N, intWallStyle);
  pushRect(ctx, APT.X5, APT.Z_BATH_S, APT.X7 + BWT, APT.Z_KIT_N, intWallStyle);

  // --- Structural Pipe Riser Boxes & Bathroom Ledges (Hatched) ---
  // Living Room SW vertical heating riser box (23 x 14 cm)
  pushRect(ctx, APT.X2, APT.Z2 - APT.LIV_RISER_D, APT.X2 + APT.LIV_RISER_W, APT.Z2, boxStyle);
  // Living Room SE vertical pipe riser box (30.5 x 13 cm)
  pushRect(ctx, APT.X3 - APT.LIV_SE_RISER_W, APT.Z2 - APT.LIV_SE_RISER_D, APT.X3, APT.Z2, boxStyle);
  // Bathroom protruding Terrazzo sink wall (107 x 22.5 cm)
  pushRect(ctx, bathColFaceX, bathColZ0, APT.X7, bathLedgeZ, boxStyle);
  // Bathroom toilet installation ledge (164 x 17 cm)
  pushRect(ctx, APT.X6, bathLedgeZ, APT.X7, APT.Z_BATH_S, boxStyle);

  // -------------------------------------------------------------------------
  // 4. WINDOWS, DOORS & ARCHWAYS (Standard Architectural Symbols)
  // -------------------------------------------------------------------------
  // Bedroom West Windows (1 & 2)
  pushWindowSymbol(ctx, APT.X0 - ET, APT.WIN_BED1_Z0, APT.X0, APT.WIN_BED1_Z1, 'vertical');
  pushWindowSymbol(ctx, APT.X0 - ET, APT.WIN_BED2_Z0, APT.X0, APT.WIN_BED2_Z1, 'vertical');
  // Living Room South Window & Balcony Door
  pushWindowSymbol(ctx, APT.WIN_LIV_X0, APT.Z2, APT.WIN_LIV_X1, APT.Z2 + ET, 'horizontal');
  pushWindowSymbol(ctx, APT.BALC_DOOR_X0, APT.Z2, APT.BALC_DOOR_X1, APT.Z2 + ET, 'horizontal', true);
  // Balcony door inward swing arc (73 cm hinged leaf on East jamb)
  pushDoorArc(
    ctx,
    APT.BALC_DOOR_X1 - 0.06,
    APT.Z2,
    APT.BALC_DOOR_X1 - 0.78,
    APT.Z2,
    APT.BALC_DOOR_X1 - 0.06,
    APT.Z2 - 0.72,
    1,
    '#1f6c64'
  );
  // Kitchen South Window
  pushWindowSymbol(ctx, APT.WIN_KIT_X0, APT.Z2, APT.WIN_KIT_X1, APT.Z2 + ET, 'horizontal');

  // Entry Door on Vestibule East wall (96 cm, opens outward/East)
  pushRect(
    ctx,
    APT.X_VEST_E,
    APT.ENTRY_DOOR_Z0,
    APT.X_VEST_E + VT,
    APT.ENTRY_DOOR_Z1,
    'fill="#fdf7f3" stroke="#7d391c" stroke-width="0.9"'
  );
  pushDoorArc(
    ctx,
    APT.X_VEST_E + VT,
    APT.ENTRY_DOOR_Z1,
    APT.X_VEST_E + VT,
    APT.ENTRY_DOOR_Z0,
    APT.X_VEST_E + VT + (APT.ENTRY_DOOR_Z1 - APT.ENTRY_DOOR_Z0),
    APT.ENTRY_DOOR_Z1,
    1
  );

  // Bedroom Doorway (90 cm, swings into Bedroom)
  pushRect(
    ctx,
    APT.X1,
    APT.BED_DOOR_Z0,
    APT.X2,
    APT.BED_DOOR_Z1,
    'fill="#fdf7f3" stroke="#7d391c" stroke-width="0.7" stroke-dasharray="3 2"'
  );
  pushDoorArc(
    ctx,
    APT.X1,
    APT.BED_DOOR_Z0,
    APT.X1,
    APT.BED_DOOR_Z1,
    APT.X1 - (APT.BED_DOOR_Z1 - APT.BED_DOOR_Z0) * 0.88,
    APT.BED_DOOR_Z0,
    1
  );

  // Bathroom Doorway (80 cm, swings into Corridor)
  pushRect(
    ctx,
    APT.X5,
    bathDoorZ0,
    APT.X6,
    bathDoorZ1,
    'fill="#fdf7f3" stroke="#7d391c" stroke-width="0.7" stroke-dasharray="3 2"'
  );
  pushDoorArc(
    ctx,
    APT.X5,
    bathDoorZ0,
    APT.X5,
    bathDoorZ1,
    APT.X5 - (bathDoorZ1 - bathDoorZ0) * 0.85,
    bathDoorZ0,
    1
  );

  // Archways & Open Portals (dashed architectural lintel lines)
  const archStyle = 'stroke="#7d391c" stroke-width="0.95" stroke-dasharray="4.5 3"';
  // Entry Vestibule Archway (100 cm x 42.5 cm)
  ctx.out.push(
    `<line x1="${ctx.px(APT.X_ARCH_L).toFixed(1)}" y1="${ctx.py(APT.Z_ARCH_N).toFixed(1)}" x2="${ctx.px(APT.X_ARCH_R).toFixed(1)}" y2="${ctx.py(APT.Z_ARCH_N).toFixed(1)}" ${archStyle}/>`,
    `<line x1="${ctx.px(APT.X_ARCH_L).toFixed(1)}" y1="${ctx.py(APT.Z1).toFixed(1)}" x2="${ctx.px(APT.X_ARCH_R).toFixed(1)}" y2="${ctx.py(APT.Z1).toFixed(1)}" ${archStyle}/>`
  );
  // Kitchen Rounded Archway (213 cm)
  ctx.out.push(
    `<line x1="${ctx.px(APT.X3).toFixed(1)}" y1="${ctx.py(APT.Z_KIT_PORTAL_N).toFixed(1)}" x2="${ctx.px(APT.X3).toFixed(1)}" y2="${ctx.py(APT.Z_KIT_PORTAL_S).toFixed(1)}" ${archStyle}/>`,
    `<line x1="${ctx.px(APT.X4).toFixed(1)}" y1="${ctx.py(APT.Z_KIT_PORTAL_N).toFixed(1)}" x2="${ctx.px(APT.X4).toFixed(1)}" y2="${ctx.py(APT.Z_KIT_PORTAL_S).toFixed(1)}" ${archStyle}/>`
  );
  // Walk-in Closet Passage (87 cm)
  ctx.out.push(
    `<line x1="${ctx.px(APT.BED_CLOSET_X1).toFixed(1)}" y1="${ctx.py(APT.BED_CLOSET_Z).toFixed(1)}" x2="${ctx.px(APT.X1).toFixed(1)}" y2="${ctx.py(APT.BED_CLOSET_Z).toFixed(1)}" ${archStyle}/>`
  );

  // -------------------------------------------------------------------------
  // 5. ROOM LABELS & AREAS (Every separated room!)
  // -------------------------------------------------------------------------
  const areaByIdx = new Map(explication.rows.map((r) => [r.index, r.areaM2]));
  pushRoomBadge(ctx, (APT.X6 + bathColFaceX) * 0.5, APT.Z1 + 1.48, 1, 'Санузел', areaByIdx.get(1) ?? 0, true);
  pushRoomBadge(ctx, (APT.X_HALL_W + APT.X_VEST_E) * 0.5, (APT.Z0 + APT.Z_ARCH_N) * 0.5 + 0.04, 2, 'Прихожая', areaByIdx.get(2) ?? 0, true);
  pushRoomBadge(ctx, (APT.X4 + APT.X5) * 0.5, APT.Z1 + 1.15, 3, 'Коридор', areaByIdx.get(3) ?? 0, true);
  pushRoomBadge(ctx, (APT.X4 + APT.X7) * 0.5 + 0.14, (APT.Z_KIT_N + APT.Z2) * 0.5 + 0.06, 4, 'Кухня', areaByIdx.get(4) ?? 0);
  pushRoomBadge(ctx, (APT.X2 + APT.X3) * 0.5 + 0.08, (APT.Z1 + APT.Z2) * 0.5 - 0.1, 5, 'Гостиная', areaByIdx.get(5) ?? 0);
  pushRoomBadge(ctx, (APT.X0 + APT.X1) * 0.5, APT.Z1 + 1.95, 6, 'Спальня', areaByIdx.get(6) ?? 0);
  pushRoomBadge(ctx, (APT.X0 + APT.X1) * 0.5, (closetSouthFace + APT.Z2) * 0.5 - 0.04, 7, 'Гардеробная', areaByIdx.get(7) ?? 0, true);
  pushRoomBadge(ctx, (balcX0 + balcX1) * 0.5, (balcZ0 + balcZ1) * 0.5 + 0.04, 8, 'Балкон', areaByIdx.get(8) ?? 0, true);

  // -------------------------------------------------------------------------
  // 6. ARCHITECTURAL DIMENSION CHAINS (OUTER PERIMETER + EVERY WALL & OPENING)
  // -------------------------------------------------------------------------

  // === A) WEST OUTER CHAINS (Bedroom West Wall: windows, piers, room depths, overall) ===
  const westOuterX = APT.X0 - ET;
  if (showDetailedDims) {
    const wT1 = westOuterX - 0.42;
    pushDimZ(ctx, APT.Z1, APT.WIN_BED1_Z0, wT1, { kind: 'wall', anchorX: westOuterX });
    pushDimZ(ctx, APT.WIN_BED1_Z0, APT.WIN_BED1_Z1, wT1, {
      kind: 'window',
      anchorX: westOuterX,
      label: `окно ${fmtDim(APT.WIN_BED1_Z1 - APT.WIN_BED1_Z0, unit)}`,
    });
    pushDimZ(ctx, APT.WIN_BED1_Z1, APT.WIN_BED2_Z0, wT1, { kind: 'wall', anchorX: westOuterX });
    pushDimZ(ctx, APT.WIN_BED2_Z0, APT.WIN_BED2_Z1, wT1, {
      kind: 'window',
      anchorX: westOuterX,
      label: `окно ${fmtDim(APT.WIN_BED2_Z1 - APT.WIN_BED2_Z0, unit)}`,
    });
    pushDimZ(ctx, APT.WIN_BED2_Z1, closetNorthFace, wT1, { kind: 'wall', anchorX: westOuterX });
    pushDimZ(ctx, closetNorthFace, closetSouthFace, wT1, {
      kind: 'wall',
      anchorX: westOuterX,
      horizontalText: true,
      labelDx: -7,
      fontSize: 7.8,
    });
    pushDimZ(ctx, closetSouthFace, APT.Z2, wT1, { kind: 'wall', anchorX: westOuterX });
  }
  const wT2 = westOuterX - (showDetailedDims ? 0.98 : 0.48);
  pushDimZ(ctx, APT.Z1, closetNorthFace, wT2, { kind: 'wall', anchorX: westOuterX, bold: true });
  pushDimZ(ctx, closetSouthFace, APT.Z2, wT2, { kind: 'wall', anchorX: westOuterX, bold: true });

  const wT3 = westOuterX - (showDetailedDims ? 1.48 : 0.98);
  pushDimZ(ctx, APT.Z1, APT.Z2, wT3, { kind: 'total', anchorX: westOuterX });

  // === B) EAST OUTER CHAINS (Bathroom zones + Kitchen East wall + overall) ===
  const eastOuterX = APT.X7 + ET;
  if (showDetailedDims) {
    const eT1 = eastOuterX + 0.42;
    pushDimZ(ctx, APT.Z1, APT.Z1 + ROOM.TUB_W, eT1, { kind: 'wall', anchorX: eastOuterX, labelDx: 10 });
    pushDimZ(ctx, APT.Z1 + ROOM.TUB_W, bathColZ0, eT1, { kind: 'wall', anchorX: eastOuterX, labelDx: 10 });
    pushDimZ(ctx, bathColZ0, bathLedgeZ, eT1, { kind: 'wall', anchorX: eastOuterX, labelDx: 10 });
    pushDimZ(ctx, bathLedgeZ, APT.Z_BATH_S, eT1, {
      kind: 'wall',
      anchorX: eastOuterX,
      horizontalText: true,
      labelDx: 8,
      fontSize: 7.8,
    });
    pushDimZ(ctx, APT.Z_KIT_N, APT.Z2, eT1, { kind: 'wall', anchorX: eastOuterX, labelDx: 10 });
  }
  const eT2 = eastOuterX + (showDetailedDims ? 0.96 : 0.48);
  pushDimZ(ctx, APT.Z1, APT.Z_BATH_S, eT2, { kind: 'wall', anchorX: eastOuterX, labelDx: 11, bold: true });
  pushDimZ(ctx, APT.Z_KIT_N, APT.Z2, eT2, { kind: 'wall', anchorX: eastOuterX, labelDx: 11, bold: true });

  const eT3 = eastOuterX + (showDetailedDims ? 1.44 : 0.98);
  pushDimZ(ctx, APT.Z1, APT.Z2, eT3, { kind: 'total', anchorX: eastOuterX, labelDx: 12 });

  // === C) NORTH OUTER CHAINS (Vestibule + Main North Wall + Total Width) ===
  const vestNorthOuterZ = APT.Z0 - VT;
  pushDimX(ctx, APT.X_HALL_W, APT.X_VEST_E, vestNorthOuterZ - 0.36, {
    kind: 'total',
    anchorZ: vestNorthOuterZ,
    fontSize: 10.2,
  });
  pushDimZ(ctx, APT.Z0, APT.Z_ARCH_N, APT.X_HALL_W - VT - 0.38, {
    kind: 'wall',
    anchorX: APT.X_HALL_W - VT,
    bold: true,
  });
  // Vestibule East wall entry door chain (outside right of vestibule, clear empty area!)
  const vestEastDimX = APT.X_VEST_E + VT + 0.36;
  if (showDetailedDims) {
    pushDimZ(ctx, APT.Z0, APT.ENTRY_DOOR_Z0, vestEastDimX, {
      kind: 'wall',
      anchorX: APT.X_VEST_E + VT,
      horizontalText: true,
      labelDx: 8,
      fontSize: 8.2,
    });
    pushDimZ(ctx, APT.ENTRY_DOOR_Z0, APT.ENTRY_DOOR_Z1, vestEastDimX, {
      kind: 'door',
      anchorX: APT.X_VEST_E + VT,
      label: `вход ${fmtDim(APT.ENTRY_DOOR_Z1 - APT.ENTRY_DOOR_Z0, unit)}`,
      labelDx: 11,
    });
    pushDimZ(ctx, APT.ENTRY_DOOR_Z1, APT.Z_ARCH_N, vestEastDimX, {
      kind: 'wall',
      anchorX: APT.X_VEST_E + VT,
      horizontalText: true,
      labelDx: 8,
      fontSize: 8.2,
    });
  } else {
    pushDimZ(ctx, APT.ENTRY_DOOR_Z0, APT.ENTRY_DOOR_Z1, vestEastDimX, {
      kind: 'door',
      anchorX: APT.X_VEST_E + VT,
      label: `вход ${fmtDim(APT.ENTRY_DOOR_Z1 - APT.ENTRY_DOOR_Z0, unit)}`,
      labelDx: 11,
    });
  }

  // Bedroom North outer width & Bathroom North outer width (above Z_ARCH_N)
  pushDimX(ctx, APT.X0, APT.X1, APT.Z_ARCH_N - 0.36, {
    kind: 'wall',
    anchorZ: APT.Z_ARCH_N,
    bold: true,
  });
  pushDimX(ctx, APT.X6, APT.X7, APT.Z_ARCH_N - 0.36, {
    kind: 'wall',
    anchorZ: APT.Z_ARCH_N,
    bold: true,
  });

  // === D) SOUTH OUTER CHAINS (Balcony + Room Widths + Overall Apartment Width) ===
  // Balcony clear width & depth right beside balcony
  pushDimX(ctx, balcX0, balcX1, balcZ1 + 0.32, {
    kind: 'window',
    anchorZ: balcZ1,
    label: `балкон ${fmtDim(balcX1 - balcX0, unit)}`,
    labelDy: 11,
  });
  pushDimZ(ctx, balcZ0, balcZ1, balcX1 + 0.34, {
    kind: 'window',
    anchorX: balcX1,
    labelDx: 10,
  });

  // Room widths chain below balcony
  const sT1 = balcZ1 + 0.72;
  pushDimX(ctx, APT.X0, APT.X1, sT1, { kind: 'wall', anchorZ: APT.Z2 + ET, bold: true });
  pushDimX(ctx, APT.X2, APT.X3, sT1, { kind: 'wall', anchorZ: APT.Z2 + ET, bold: true });
  pushDimX(ctx, APT.X4, APT.X7, sT1, { kind: 'wall', anchorZ: APT.Z2 + ET, bold: true });

  // Overall interior apartment width (X0 .. X7)
  const sT2 = balcZ1 + 1.18;
  pushDimX(ctx, APT.X0, APT.X7, sT2, { kind: 'total', anchorZ: APT.Z2 + ET });

  // === E) INTERIOR DETAILED WALL, OPENING & PIER CHAINS ===
  if (showDetailedDims) {
    // --- 1. Bedroom & Walk-in Closet ---
    // Bedroom–Living partition (Bedroom side): 75 | дверь 90 | 225
    const bedEastDimX = APT.X1 - 0.28;
    pushDimZ(ctx, APT.Z1, APT.BED_DOOR_Z0, bedEastDimX, { kind: 'wall', anchorX: APT.X1 });
    pushDimZ(ctx, APT.BED_DOOR_Z0, APT.BED_DOOR_Z1, bedEastDimX, {
      kind: 'door',
      anchorX: APT.X1,
      label: `дверь ${fmtDim(APT.BED_DOOR_Z1 - APT.BED_DOOR_Z0, unit)}`,
    });
    pushDimZ(ctx, APT.BED_DOOR_Z1, closetNorthFace, bedEastDimX, { kind: 'wall', anchorX: APT.X1 });

    // Closet partition (245) + Passage (87)
    pushDimX(ctx, APT.X0, APT.BED_CLOSET_X1, closetNorthFace - 0.24, {
      kind: 'wall',
      anchorZ: closetNorthFace,
    });
    pushDimX(ctx, APT.BED_CLOSET_X1, APT.X1, closetNorthFace - 0.24, {
      kind: 'door',
      anchorZ: APT.BED_CLOSET_Z,
      label: `проход ${fmtDim(APT.X1 - APT.BED_CLOSET_X1, unit)}`,
    });

    // Closet South radiator niche chain (128 | ниша 105 | 99)
    const closetSouthDimZ = APT.Z2 - 0.24;
    pushDimX(ctx, APT.X0, 1.26, closetSouthDimZ, { kind: 'wall', anchorZ: APT.Z2 });
    pushDimX(ctx, 1.26, 2.31, closetSouthDimZ, {
      kind: 'window',
      anchorZ: APT.Z2,
      label: `ниша ${fmtDim(2.31 - 1.26, unit)}`,
    });
    pushDimX(ctx, 2.31, APT.X1, closetSouthDimZ, { kind: 'wall', anchorZ: APT.Z2 });

    // --- 2. Entry Vestibule Interior Chains ---
    // South wall inside vestibule: 111 | арка 100 | 43
    const vestSouthDimZ = APT.Z_ARCH_N - 0.22;
    pushDimX(ctx, APT.X_HALL_W, APT.X_ARCH_L, vestSouthDimZ, { kind: 'wall', anchorZ: APT.Z_ARCH_N });
    pushDimX(ctx, APT.X_ARCH_L, APT.X_ARCH_R, vestSouthDimZ, {
      kind: 'door',
      anchorZ: APT.Z_ARCH_N,
      label: `арка ${fmtDim(APT.X_ARCH_R - APT.X_ARCH_L, unit)}`,
    });
    pushDimX(ctx, APT.X_ARCH_R, APT.X_VEST_E, vestSouthDimZ, {
      kind: 'wall',
      anchorZ: APT.Z_ARCH_N,
      fontSize: 8.2,
    });
    // Archway depth 42.5 cm
    pushDimZ(ctx, APT.Z_ARCH_N, APT.Z1, APT.X_ARCH_L + 0.16, {
      kind: 'wall',
      horizontalText: true,
      labelDx: 6,
      fontSize: 8.2,
    });

    // --- 3. Living Room Chains ---
    // North wall: 371 (to arch) + 28 (arch right to bath wall)
    pushDimX(ctx, APT.X2, APT.X_ARCH_L, APT.Z1 + 0.26, { kind: 'wall', anchorZ: APT.Z1 });
    pushDimX(ctx, APT.X_ARCH_R, APT.X5, APT.Z1 + 0.26, {
      kind: 'wall',
      anchorZ: APT.Z1,
      fontSize: 8.2,
      labelDy: 10,
    });
    // Clear Living Room width (383) & center length (559)
    pushDimX(ctx, APT.X2, APT.X3, APT.Z1 + 0.72, { kind: 'wall', bold: true });
    pushDimZ(ctx, APT.Z1, APT.Z2, APT.X2 + 0.96, { kind: 'wall', bold: true });

    // TV Wall (Living Room West side): from bedroom door to SW pipe box = 380 cm!
    const livWestDimX = APT.X2 + 0.28;
    pushDimZ(ctx, APT.BED_DOOR_Z1, APT.Z2 - APT.LIV_RISER_D, livWestDimX, {
      kind: 'wall',
      anchorX: APT.X2,
      labelDx: 10,
      bold: true,
    });

    // Living Room South wall chain (inside room, zero collision with balcony):
    // 32 (SW box 18 + pier 14) | окно 101 | 30 | балк. 110 | 79.5 | 30.5 (SE box)
    const livSouthDimZ = APT.Z2 - 0.36;
    pushDimX(ctx, APT.X2, APT.WIN_LIV_X0, livSouthDimZ, {
      kind: 'wall',
      anchorZ: APT.Z2,
      fontSize: 8.3,
      labelDy: -5,
    });
    pushDimX(ctx, APT.WIN_LIV_X0, APT.WIN_LIV_X1, livSouthDimZ, {
      kind: 'window',
      anchorZ: APT.Z2,
      label: `окно ${fmtDim(APT.WIN_LIV_X1 - APT.WIN_LIV_X0, unit)}`,
      labelDy: -5,
    });
    pushDimX(ctx, APT.WIN_LIV_X1, APT.BALC_DOOR_X0, livSouthDimZ, {
      kind: 'wall',
      anchorZ: APT.Z2,
      fontSize: 8.2,
      labelDy: 10.5,
    });
    pushDimX(ctx, APT.BALC_DOOR_X0, APT.BALC_DOOR_X1, livSouthDimZ, {
      kind: 'door',
      anchorZ: APT.Z2,
      label: `балк. ${fmtDim(APT.BALC_DOOR_X1 - APT.BALC_DOOR_X0, unit)}`,
      labelDy: -5,
    });
    pushDimX(ctx, APT.BALC_DOOR_X1, APT.X3 - APT.LIV_SE_RISER_W, livSouthDimZ, {
      kind: 'wall',
      anchorZ: APT.Z2,
      labelDy: -5,
    });
    pushDimX(ctx, APT.X3 - APT.LIV_SE_RISER_W, APT.X3, livSouthDimZ, {
      kind: 'wall',
      anchorZ: APT.Z2,
      fontSize: 8.2,
      labelDy: 10.5,
    });

    // Pipe riser box callouts (exact W x D)
    pushCallout(
      ctx,
      APT.X2 + APT.LIV_RISER_W * 0.5,
      APT.Z2 - APT.LIV_RISER_D * 0.5,
      APT.X2 + 0.42,
      APT.Z2 - 0.88,
      `короб ${fmtDim(APT.LIV_RISER_W, unit)}×${fmtDim(APT.LIV_RISER_D, unit)}`,
      '#3a423e',
      'start'
    );
    pushCallout(
      ctx,
      APT.X3 - APT.LIV_SE_RISER_W * 0.5,
      APT.Z2 - APT.LIV_SE_RISER_D * 0.5,
      APT.X3 - 0.52,
      APT.Z2 - 0.92,
      `короб ${fmtDim(APT.LIV_SE_RISER_W, unit)}×${fmtDim(APT.LIV_SE_RISER_D, unit)}`,
      '#3a423e',
      'end'
    );

    // Living Room East partition (X3): проход 147 | стена 167 | арка 213 | 32
    const livEastDimX = APT.X3 - 0.3;
    pushDimZ(ctx, APT.Z1, APT.Z_HALL_CLOSET_N, livEastDimX, {
      kind: 'door',
      anchorX: APT.X3,
      label: `проход ${fmtDim(APT.Z_HALL_CLOSET_N - APT.Z1, unit)}`,
    });
    pushDimZ(ctx, APT.Z_HALL_CLOSET_N, APT.Z_KIT_PORTAL_N, livEastDimX, {
      kind: 'wall',
      anchorX: APT.X3,
      bold: true,
    });
    pushDimZ(ctx, APT.Z_KIT_PORTAL_N, APT.Z_KIT_PORTAL_S, livEastDimX, {
      kind: 'door',
      anchorX: APT.X3,
      label: `арка ${fmtDim(APT.Z_KIT_PORTAL_S - APT.Z_KIT_PORTAL_N, unit)}`,
    });
    pushDimZ(ctx, APT.Z_KIT_PORTAL_S, APT.Z2, livEastDimX, {
      kind: 'wall',
      anchorX: APT.X3,
      fontSize: 8.2,
    });

    // --- 4. Corridor & Washing Machine Niche ---
    pushDimX(ctx, APT.X4, APT.X5, APT.Z1 + 0.52, { kind: 'wall', fontSize: 8.5 });
    pushDimZ(ctx, APT.Z_HALL_CLOSET_N, APT.Z_HALL_S, APT.X4 + 0.22, {
      kind: 'wall',
      anchorX: APT.X4,
      labelDx: 9,
      fontSize: 8.4,
    });
    pushDimZ(ctx, bathDoorZ1, APT.Z_HALL_S, APT.X5 - 0.2, {
      kind: 'wall',
      anchorX: APT.X5,
      labelDx: -5,
      fontSize: 8.4,
    });

    // --- 5. Bathroom Interior Chains ---
    const bathWestDimX = APT.X6 + 0.24;
    pushDimZ(ctx, APT.Z1, bathDoorZ0, bathWestDimX, {
      kind: 'wall',
      anchorX: APT.X6,
      labelDx: 9,
      fontSize: 8.2,
    });
    pushDimZ(ctx, bathDoorZ0, bathDoorZ1, bathWestDimX, {
      kind: 'door',
      anchorX: APT.X6,
      label: `дверь ${fmtDim(ROOM.DOOR_X1 - ROOM.DOOR_X0, unit)}`,
      labelDx: 9,
      fontSize: 8.4,
    });
    pushDimZ(ctx, bathDoorZ1, bathLedgeZ, bathWestDimX, {
      kind: 'wall',
      anchorX: APT.X6,
      labelDx: 9,
      fontSize: 8.4,
    });
    // Bathroom clear width past Terrazzo box (141.5 cm) + box depth (22.5 cm)
    pushDimX(ctx, APT.X6, bathColFaceX, bathLedgeZ - 0.32, {
      kind: 'wall',
      anchorZ: bathLedgeZ,
      fontSize: 8.4,
    });
    pushCallout(
      ctx,
      (bathColFaceX + APT.X7) * 0.5,
      (bathColZ0 + bathLedgeZ) * 0.5,
      APT.X7 + ET + 0.14,
      bathColZ0 + 0.35,
      `выступ ${fmtDim(ROOM.COL_Z, unit)}`,
      '#3a423e',
      'start'
    );

    // --- 6. Kitchen Interior Chains ---
    // Fridge alcove width (104) + corner depth (59) + archway-side depth (77)
    pushDimX(ctx, APT.X4, APT.X5, fridgeBackZ + 0.22, { kind: 'wall', fontSize: 8.4 });
    pushDimZ(ctx, fridgeBackZ, APT.Z_KIT_N, APT.X5 - 0.18, {
      kind: 'wall',
      anchorX: APT.X5,
      fontSize: 8.2,
    });
    pushDimZ(ctx, fridgeBackZ, APT.Z_KIT_PORTAL_N, APT.X4 + 0.2, {
      kind: 'wall',
      anchorX: APT.X4,
      labelDx: 9,
      fontSize: 8.2,
    });
    // North wall under bathroom (176) & Full Kitchen width (280)
    pushDimX(ctx, APT.X5, APT.X7, APT.Z_KIT_N + 0.24, { kind: 'wall', anchorZ: APT.Z_KIT_N });
    pushDimX(ctx, APT.X4, APT.X7, APT.Z_KIT_N + 0.78, { kind: 'wall', bold: true });
    // Kitchen South window chain (65 | окно 130 | 85)
    const kitSouthDimZ = APT.Z2 - 0.34;
    pushDimX(ctx, APT.X4, APT.WIN_KIT_X0, kitSouthDimZ, { kind: 'wall', anchorZ: APT.Z2 });
    pushDimX(ctx, APT.WIN_KIT_X0, APT.WIN_KIT_X1, kitSouthDimZ, {
      kind: 'window',
      anchorZ: APT.Z2,
      label: `окно ${fmtDim(APT.WIN_KIT_X1 - APT.WIN_KIT_X0, unit)}`,
    });
    pushDimX(ctx, APT.WIN_KIT_X1, APT.X7, kitSouthDimZ, { kind: 'wall', anchorZ: APT.Z2 });
  }

  const unitSuffix = unit === 'cm' ? 'см' : 'мм';
  const legendNotes: Array<{ label: string; value: string }> = [
    { label: 'Высота потолков', value: `${fmtDim(APT.H, unit)} ${unitSuffix}` },
    { label: 'Высота подоконника', value: `${fmtDim(APT.WIN_SILL_Y, unit)} ${unitSuffix}` },
    {
      label: 'Высота оконного проёма',
      value: `${fmtDim(APT.WIN_TOP_Y - APT.WIN_SILL_Y, unit)} ${unitSuffix}`,
    },
    { label: 'Высота дверей (вход / комн. / с/у)', value: `${fmtDim(ROOM.DOOR_H, unit)} ${unitSuffix}` },
    { label: 'Высота входной арки', value: `${fmtDim(APT.ARCH_H, unit)} ${unitSuffix}` },
    { label: 'Высота арки на кухню', value: `${fmtDim(APT.H - 0.21, unit)} ${unitSuffix}` },
    { label: 'Наружные стены (кирпич)', value: `${fmtDim(APT.EXT_T, unit)} ${unitSuffix}` },
    {
      label: 'Перегородки (межк. / гард.)',
      value: `${fmtDim(APT.INT_T, unit)} / ${fmtDim(APT.THIN_T, unit)} ${unitSuffix}`,
    },
  ];

  return wrapArchitecturalSheet({
    title: options.projectTitle || 'Планировка квартиры',
    subtitle: 'Обмерный план со всеми размерами стен и проёмов',
    unit,
    scalePxPerM: scale,
    explication,
    drawingContent: ctx.out.join('\n    '),
    legendNotes,
  });
}

/**
 * Generates an architectural printable SVG floorplan for any user-created CustomApartmentProject
 * with automatic wall-segment, window, doorway, archway chains & per-room area explication.
 */
export function buildCustomFloorplanSvg(
  project: CustomApartmentProject,
  options: PrintablePlanOptions
): string {
  const { unit, showDetailedDims } = options;
  const explication = computeCustomRoomExplication(project, unit);

  const rooms = project.rooms;
  const openings = project.openings;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    maxX = Math.max(maxX, r.x + r.width);
    minZ = Math.min(minZ, r.z);
    maxZ = Math.max(maxZ, r.z + r.depth);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 6;
    minZ = 0;
    maxZ = 5;
  }

  const wallT = 0.16;
  const worldMinX = minX - wallT;
  const worldMaxX = maxX + wallT;
  const worldMinZ = minZ - wallT;
  const worldMaxZ = maxZ + wallT;
  const worldW = Math.max(1, worldMaxX - worldMinX);
  const worldH = Math.max(1, worldMaxZ - worldMinZ);

  const marginL = 140;
  const marginR = 130;
  const marginT = 100;
  const marginB = 110;
  const availW = 1232 - marginL - marginR;
  const availH = 986 - marginT - marginB;
  const scale = Math.min(availW / worldW, availH / worldH);

  const originX = 36 + marginL + (availW - worldW * scale) * 0.5 - worldMinX * scale;
  const originY = 98 + marginT + (availH - worldH * scale) * 0.5 - worldMinZ * scale;

  const ctx: SvgBuilderCtx = {
    px: (wx) => originX + wx * scale,
    py: (wz) => originY + wz * scale,
    scale,
    unit,
    out: [],
  };

  // Helper: check if a room wall touches another room (shared interior partition)
  const isWallShared = (room: PlanRoom, wall: OpeningWall): boolean => {
    const tol = 0.08;
    return rooms.some((other) => {
      if (other.id === room.id) return false;
      if (wall === 'north') {
        const overlapX = Math.min(room.x + room.width, other.x + other.width) - Math.max(room.x, other.x);
        return overlapX > 0.15 && Math.abs(other.z + other.depth - room.z) < tol;
      }
      if (wall === 'south') {
        const overlapX = Math.min(room.x + room.width, other.x + other.width) - Math.max(room.x, other.x);
        return overlapX > 0.15 && Math.abs(other.z - (room.z + room.depth)) < tol;
      }
      if (wall === 'west') {
        const overlapZ = Math.min(room.z + room.depth, other.z + other.depth) - Math.max(room.z, other.z);
        return overlapZ > 0.15 && Math.abs(other.x + other.width - room.x) < tol;
      }
      const overlapZ = Math.min(room.z + room.depth, other.z + other.depth) - Math.max(room.z, other.z);
      return overlapZ > 0.15 && Math.abs(other.x - (room.x + room.width)) < tol;
    });
  };

  // 1. Room floor fills
  const fillByKind: Record<string, string> = {
    bathroom: '#f1f6f8',
    kitchen: '#faf8f4',
    hallway: '#f6f7f5',
    closet: '#f5f5f2',
    balcony: 'url(#hatch-balc)',
  };
  for (const r of rooms) {
    const fill = fillByKind[r.kind] ?? '#fbfbf9';
    pushRect(ctx, r.x, r.z, r.x + r.width, r.z + r.depth, `fill="${fill}"`);
  }

  // 2. Walls (thick outer walls, slim interior walls)
  for (const r of rooms) {
    const isBalc = r.kind === 'balcony';
    const walls: OpeningWall[] = ['north', 'south', 'west', 'east'];
    for (const wall of walls) {
      const shared = isWallShared(r, wall);
      const t = isBalc && !shared ? 0.08 : shared ? 0.1 : 0.18;
      const halfT = shared ? t * 0.5 : t;
      const style =
        isBalc && !shared
          ? 'fill="#ffffff" stroke="#2c322f" stroke-width="1.2"'
          : shared
            ? 'fill="#4e5552" stroke="#181c1a" stroke-width="0.9"'
            : 'fill="url(#hatch-ext)" stroke="#111312" stroke-width="1.2"';

      if (wall === 'north') {
        pushRect(ctx, r.x - (shared ? 0 : t), r.z - halfT, r.x + r.width + (shared ? 0 : t), r.z + (shared ? halfT : 0), style);
      } else if (wall === 'south') {
        pushRect(ctx, r.x - (shared ? 0 : t), r.z + r.depth - (shared ? halfT : 0), r.x + r.width + (shared ? 0 : t), r.z + r.depth + halfT, style);
      } else if (wall === 'west') {
        pushRect(ctx, r.x - halfT, r.z, r.x + (shared ? halfT : 0), r.z + r.depth, style);
      } else {
        pushRect(ctx, r.x + r.width - (shared ? halfT : 0), r.z, r.x + r.width + halfT, r.z + r.depth, style);
      }
    }
  }

  // 3. Openings (windows, doors, balcony doors, entry doors, archways)
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const openingsByRoomWall = new Map<string, PlanOpening[]>();

  for (const op of openings) {
    const r = roomMap.get(op.roomId);
    if (!r) continue;
    const key = `${r.id}:${op.wall}`;
    const list = openingsByRoomWall.get(key) ?? [];
    list.push(op);
    openingsByRoomWall.set(key, list);

    const shared = isWallShared(r, op.wall);
    const t = shared ? 0.12 : 0.2;
    const halfW = op.widthM * 0.5;
    const isHoriz = op.wall === 'north' || op.wall === 'south';

    let x0 = r.x;
    let x1 = r.x;
    let z0 = r.z;
    let z1 = r.z;

    if (op.wall === 'north') {
      x0 = r.x + op.offsetM - halfW;
      x1 = r.x + op.offsetM + halfW;
      z0 = r.z - (shared ? t * 0.5 : t);
      z1 = r.z + (shared ? t * 0.5 : 0);
    } else if (op.wall === 'south') {
      x0 = r.x + op.offsetM - halfW;
      x1 = r.x + op.offsetM + halfW;
      z0 = r.z + r.depth - (shared ? t * 0.5 : 0);
      z1 = r.z + r.depth + (shared ? t * 0.5 : t);
    } else if (op.wall === 'west') {
      z0 = r.z + op.offsetM - halfW;
      z1 = r.z + op.offsetM + halfW;
      x0 = r.x - (shared ? t * 0.5 : t);
      x1 = r.x + (shared ? t * 0.5 : 0);
    } else {
      z0 = r.z + op.offsetM - halfW;
      z1 = r.z + op.offsetM + halfW;
      x0 = r.x + r.width - (shared ? t * 0.5 : 0);
      x1 = r.x + r.width + (shared ? t * 0.5 : t);
    }

    if (op.kind === 'window' || op.kind === 'balcony_door') {
      pushWindowSymbol(ctx, x0, z0, x1, z1, isHoriz ? 'horizontal' : 'vertical', op.kind === 'balcony_door');
    } else if (op.kind === 'arch') {
      pushRect(ctx, x0, z0, x1, z1, 'fill="#ffffff" stroke="#7d391c" stroke-width="0.9" stroke-dasharray="4 3"');
    } else {
      pushRect(ctx, x0, z0, x1, z1, 'fill="#fdf7f3" stroke="#7d391c" stroke-width="0.85"');
      const swing = Math.min(op.widthM * 0.85, 0.9);
      if (op.wall === 'north') {
        pushDoorArc(ctx, x0, z1, x1, z1, x0, z1 + swing, 1);
      } else if (op.wall === 'south') {
        pushDoorArc(ctx, x0, z0, x1, z0, x0, z0 - swing, 0);
      } else if (op.wall === 'west') {
        pushDoorArc(ctx, x1, z0, x1, z1, x1 + swing, z0, 0);
      } else {
        pushDoorArc(ctx, x0, z0, x0, z1, x0 - swing, z0, 1);
      }
    }
  }

  // 4. Per-room wall & opening dimension chains
  rooms.forEach((r, idx) => {
    pushRoomBadge(
      ctx,
      r.x + r.width * 0.5,
      r.z + r.depth * 0.5,
      idx + 1,
      r.name,
      round2(r.width * r.depth),
      r.width < 2.2 || r.depth < 1.8
    );

    const walls: OpeningWall[] = ['north', 'south', 'west', 'east'];
    for (const wall of walls) {
      const shared = isWallShared(r, wall);
      const wallOps = [...(openingsByRoomWall.get(`${r.id}:${wall}`) ?? [])].sort(
        (a, b) => a.offsetM - b.offsetM
      );
      const isHoriz = wall === 'north' || wall === 'south';
      const wallLen = isHoriz ? r.width : r.depth;

      // Exterior walls get outer dimension chains; interior walls with openings get inner chains
      if (!showDetailedDims && wallOps.length === 0 && shared) continue;

      if (isHoriz) {
        const isOuter = !shared;
        const baseZ = wall === 'north' ? r.z : r.z + r.depth;
        const dimZ = isOuter
          ? wall === 'north'
            ? baseZ - 0.52
            : baseZ + 0.52
          : wall === 'north'
            ? baseZ + 0.28
            : baseZ - 0.28;

        if (wallOps.length === 0 || !showDetailedDims) {
          if (isOuter || wall === 'north') {
            pushDimX(ctx, r.x, r.x + r.width, dimZ, {
              kind: 'wall',
              anchorZ: baseZ,
              labelDy: wall === 'south' && isOuter ? 11 : -4.5,
            });
          }
        } else {
          let cursor = 0;
          for (const op of wallOps) {
            const s0 = Math.max(cursor, op.offsetM - op.widthM * 0.5);
            const s1 = Math.min(wallLen, op.offsetM + op.widthM * 0.5);
            if (s0 - cursor > 0.04) {
              pushDimX(ctx, r.x + cursor, r.x + s0, dimZ, {
                kind: 'wall',
                anchorZ: baseZ,
                labelDy: wall === 'south' && isOuter ? 11 : -4.5,
              });
            }
            const kind: DimColorKind =
              op.kind === 'window' || op.kind === 'balcony_door' ? 'window' : 'door';
            const prefix = OPENING_KIND_META[op.kind]?.shortLabel.toLowerCase() ?? 'проём';
            pushDimX(ctx, r.x + s0, r.x + s1, dimZ, {
              kind,
              anchorZ: baseZ,
              label: `${prefix} ${fmtDim(s1 - s0, unit)}`,
              labelDy: wall === 'south' && isOuter ? 11 : -4.5,
            });
            cursor = s1;
          }
          if (wallLen - cursor > 0.04) {
            pushDimX(ctx, r.x + cursor, r.x + wallLen, dimZ, {
              kind: 'wall',
              anchorZ: baseZ,
              labelDy: wall === 'south' && isOuter ? 11 : -4.5,
            });
          }
        }
      } else {
        const isOuter = !shared;
        const baseX = wall === 'west' ? r.x : r.x + r.width;
        const dimX = isOuter
          ? wall === 'west'
            ? baseX - 0.52
            : baseX + 0.52
          : wall === 'west'
            ? baseX + 0.28
            : baseX - 0.28;

        if (wallOps.length === 0 || !showDetailedDims) {
          if (isOuter || wall === 'west') {
            pushDimZ(ctx, r.z, r.z + r.depth, dimX, {
              kind: 'wall',
              anchorX: baseX,
              labelDx: wall === 'east' && isOuter ? 10 : -5,
            });
          }
        } else {
          let cursor = 0;
          for (const op of wallOps) {
            const s0 = Math.max(cursor, op.offsetM - op.widthM * 0.5);
            const s1 = Math.min(wallLen, op.offsetM + op.widthM * 0.5);
            if (s0 - cursor > 0.04) {
              pushDimZ(ctx, r.z + cursor, r.z + s0, dimX, {
                kind: 'wall',
                anchorX: baseX,
                labelDx: wall === 'east' && isOuter ? 10 : -5,
              });
            }
            const kind: DimColorKind =
              op.kind === 'window' || op.kind === 'balcony_door' ? 'window' : 'door';
            const prefix = OPENING_KIND_META[op.kind]?.shortLabel.toLowerCase() ?? 'проём';
            pushDimZ(ctx, r.z + s0, r.z + s1, dimX, {
              kind,
              anchorX: baseX,
              label: `${prefix} ${fmtDim(s1 - s0, unit)}`,
              labelDx: wall === 'east' && isOuter ? 10 : -5,
            });
            cursor = s1;
          }
          if (wallLen - cursor > 0.04) {
            pushDimZ(ctx, r.z + cursor, r.z + wallLen, dimX, {
              kind: 'wall',
              anchorX: baseX,
              labelDx: wall === 'east' && isOuter ? 10 : -5,
            });
          }
        }
      }
    }
  });

  // Overall exterior bounding dimensions
  pushDimX(ctx, minX, maxX, maxZ + 1.02, { kind: 'total', anchorZ: maxZ + wallT });
  pushDimZ(ctx, minZ, maxZ, minX - 1.02, { kind: 'total', anchorX: minX - wallT });

  const unitSuffix = unit === 'cm' ? 'см' : 'мм';
  const legendNotes: Array<{ label: string; value: string }> = [
    { label: 'Высота потолков', value: `${fmtDim(project.ceilingHeightM, unit)} ${unitSuffix}` },
    { label: 'Количество помещений', value: String(rooms.length) },
    {
      label: 'Окна и балконные двери',
      value: String(openings.filter((o) => o.kind === 'window' || o.kind === 'balcony_door').length),
    },
    {
      label: 'Двери и проёмы',
      value: String(openings.filter((o) => o.kind !== 'window' && o.kind !== 'balcony_door').length),
    },
    {
      label: 'Габариты плана',
      value: `${fmtDim(maxX - minX, unit)} × ${fmtDim(maxZ - minZ, unit)} ${unitSuffix}`,
    },
  ];

  return wrapArchitecturalSheet({
    title: project.name || 'Свой проект',
    subtitle: 'Обмерный план со всеми размерами стен и проёмов',
    unit,
    scalePxPerM: scale,
    explication,
    drawingContent: ctx.out.join('\n    '),
    legendNotes,
  });
}
