import { Fragment, KeyboardEvent, useEffect, useMemo, useState } from 'react';
import { RotateCcw, Ruler, X } from 'lucide-react';
import {
  computeApartmentBounds,
  CustomApartmentProject,
  getWallLengthM,
  normalizeApartmentGeometry,
  OPENING_KIND_META,
  OpeningWall,
  roundPlanMeters,
} from '../scene/apartmentPlan';
import {
  computeDemoAreaM2,
  countModifiedDemoMeasurements,
  DEFAULT_DEMO_MEASUREMENTS,
  DEMO_MEASUREMENT_FIELDS,
  DEMO_MEASUREMENT_GROUPS,
  DemoMeasurementFieldSpec,
  DemoMeasurementKey,
  DemoMeasurementRoomId,
  DemoMeasurements,
  formatMetersValue,
} from '../scene/demoMeasurements';

const WALL_SHORT_RU: Record<OpeningWall, string> = {
  north: 'С',
  south: 'Ю',
  west: 'З',
  east: 'В',
};

interface QuickMeasurementsPanelProps {
  activeApartment: CustomApartmentProject | null;
  demoMeasurements: DemoMeasurements;
  onUpdateDemoMeasurement: (key: DemoMeasurementKey, valueM: number) => void;
  onResetDemoMeasurements: () => void;
  onUpdateCustomApartment: (nextProject: CustomApartmentProject) => void;
  onClose: () => void;
}

interface MeterCellInputProps {
  value: number;
  min: number;
  max: number;
  step: number;
  ariaLabel: string;
  modified?: boolean;
  onCommit: (nextVal: number) => void;
}

function parseMetersInput(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.').replace(/[^\d.-]/g, '');
  if (!normalized || normalized === '-' || normalized === '.') return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function MeterCellInput({
  value,
  min,
  max,
  step,
  ariaLabel,
  modified = false,
  onCommit,
}: MeterCellInputProps) {
  const formatted = formatMetersValue(value);
  const [draft, setDraft] = useState(formatted);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatted);
    }
  }, [formatted, focused]);

  const commitDraft = (rawText: string) => {
    const parsed = parseMetersInput(rawText);
    if (parsed === null) {
      setDraft(formatted);
      return;
    }
    const clamped = Math.round(Math.max(min, Math.min(max, parsed)) * 1000) / 1000;
    setDraft(formatMetersValue(clamped));
    if (Math.abs(clamped - value) > 0.0004) {
      onCommit(clamped);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft(draft);
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setDraft(formatted);
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const base = parseMetersInput(draft) ?? value;
      const delta = (e.shiftKey ? Math.max(0.05, step * 5) : step) * (e.key === 'ArrowUp' ? 1 : -1);
      const next = Math.round(Math.max(min, Math.min(max, base + delta)) * 1000) / 1000;
      setDraft(formatMetersValue(next));
      if (Math.abs(next - value) > 0.0004) {
        onCommit(next);
      }
    }
  };

  return (
    <div className="inline-flex items-center justify-end gap-1">
      <input
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        value={draft}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setFocused(false);
          commitDraft(draft);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        className={`font-mono-nums w-[68px] border bg-[#111312] px-1.5 py-0.5 text-right text-[11.5px] font-medium transition-colors outline-none ${
          focused
            ? 'border-[#8fa896] bg-[#181e1a] text-white'
            : modified
              ? 'border-[#7a9181]/60 text-[#d8eadc] hover:border-[#8fa896]'
              : 'border-white/12 text-[#eceae3] hover:border-white/25'
        }`}
      />
      <span className="w-3 text-left text-[10px] text-[#7c7b74]">м</span>
    </div>
  );
}

export function QuickMeasurementsPanel({
  activeApartment,
  demoMeasurements,
  onUpdateDemoMeasurement,
  onResetDemoMeasurements,
  onUpdateCustomApartment,
  onClose,
}: QuickMeasurementsPanelProps) {
  const [roomFilter, setRoomFilter] = useState<'all' | DemoMeasurementRoomId>('all');
  const [customRoomFilter, setCustomRoomFilter] = useState<string>('all');

  useEffect(() => {
    setCustomRoomFilter('all');
  }, [activeApartment?.id]);

  const modifiedCount = useMemo(
    () => (activeApartment ? 0 : countModifiedDemoMeasurements(demoMeasurements)),
    [activeApartment, demoMeasurements]
  );

  const demoAreaM2 = useMemo(
    () => (activeApartment ? 0 : computeDemoAreaM2(demoMeasurements)),
    [activeApartment, demoMeasurements]
  );

  const customBounds = useMemo(
    () => (activeApartment ? computeApartmentBounds(activeApartment.rooms) : null),
    [activeApartment]
  );

  const visibleDemoGroups = useMemo(() => {
    const groups =
      roomFilter === 'all'
        ? DEMO_MEASUREMENT_GROUPS
        : DEMO_MEASUREMENT_GROUPS.filter((g) => g.id === roomFilter);
    return groups.map((group) => ({
      ...group,
      fields: DEMO_MEASUREMENT_FIELDS.filter((f) => f.room === group.id),
    }));
  }, [roomFilter]);

  const handleUpdateCustomCeiling = (nextH: number) => {
    if (!activeApartment) return;
    onUpdateCustomApartment({
      ...activeApartment,
      ceilingHeightM: roundPlanMeters(nextH),
      updatedAt: Date.now(),
    });
  };

  const handleUpdateCustomRoomDim = (
    roomId: string,
    axis: 'width' | 'depth',
    nextMeters: number
  ) => {
    if (!activeApartment) return;
    const nextRooms = activeApartment.rooms.map((r) =>
      r.id === roomId ? { ...r, [axis]: roundPlanMeters(nextMeters) } : r
    );
    const norm = normalizeApartmentGeometry(nextRooms, activeApartment.openings);
    onUpdateCustomApartment({
      ...activeApartment,
      rooms: norm.rooms,
      openings: norm.openings,
      updatedAt: Date.now(),
    });
  };

  const handleUpdateCustomOpening = (
    openingId: string,
    field: 'widthM' | 'pierLeft',
    nextMeters: number
  ) => {
    if (!activeApartment) return;
    const targetOp = activeApartment.openings.find((o) => o.id === openingId);
    if (!targetOp) return;
    const room = activeApartment.rooms.find((r) => r.id === targetOp.roomId);
    if (!room) return;
    const wallLen = getWallLengthM(room, targetOp.wall);

    const nextOpenings = activeApartment.openings.map((op) => {
      if (op.id !== openingId) return op;
      if (field === 'widthM') {
        const clampedW = roundPlanMeters(Math.max(0.45, Math.min(wallLen - 0.16, nextMeters)));
        return { ...op, widthM: clampedW };
      }
      const nextOffset = roundPlanMeters(nextMeters + op.widthM * 0.5);
      return { ...op, offsetM: nextOffset };
    });

    const norm = normalizeApartmentGeometry(activeApartment.rooms, nextOpenings);
    onUpdateCustomApartment({
      ...activeApartment,
      rooms: norm.rooms,
      openings: norm.openings,
      updatedAt: Date.now(),
    });
  };

  const renderDemoRow = (field: DemoMeasurementFieldSpec) => {
    const val = demoMeasurements[field.key];
    const defVal = DEFAULT_DEMO_MEASUREMENTS[field.key];
    const isModified = Math.abs(val - defVal) > 0.0005;
    const note = field.getNote ? field.getNote(demoMeasurements) : null;

    return (
      <tr
        key={field.key}
        className={`border-b border-white/[0.06] transition-colors hover:bg-white/[0.025] ${
          isModified ? 'bg-[#1b241e]/60' : ''
        }`}
      >
        <td
          className={`py-1.5 pr-2 pl-2.5 align-middle ${
            isModified ? 'border-l-2 border-[#7a9181]' : 'border-l-2 border-transparent'
          }`}
        >
          <div className="text-[11px] leading-tight font-medium text-[#e6e4dd]">
            {field.label}
          </div>
          {note && (
            <div className="font-mono-nums mt-0.5 text-[9.5px] leading-tight text-[#8b948d]">
              {note}
            </div>
          )}
        </td>
        <td className="py-1.5 pr-2 pl-1 text-right align-middle whitespace-nowrap">
          <div className="inline-flex items-center justify-end gap-1">
            {isModified && (
              <button
                type="button"
                onClick={() => onUpdateDemoMeasurement(field.key, defVal)}
                title={`Вернуть базовое значение (${formatMetersValue(defVal)} м)`}
                className="flex h-5 w-5 items-center justify-center text-[#8fa896] transition-colors hover:bg-white/[0.06] hover:text-white"
                aria-label={`Сбросить: ${field.label}`}
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}
            <MeterCellInput
              value={val}
              min={field.min}
              max={field.max}
              step={field.step}
              ariaLabel={`${field.label} (м)`}
              modified={isModified}
              onCommit={(nextVal) => onUpdateDemoMeasurement(field.key, nextVal)}
            />
          </div>
        </td>
      </tr>
    );
  };

  return (
    <section
      className="pointer-events-auto flex w-[332px] max-w-[calc(100vw-24px)] flex-col border border-white/14 bg-[#171918]/97 shadow-2xl sm:w-[376px]"
      aria-label="Быстрые замеры"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#141615] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Ruler className="h-3.5 w-3.5 shrink-0 text-[#9cb8a4]" />
          <div className="min-w-0">
            <h2 className="truncate text-xs font-semibold tracking-tight text-[#f0efec]">
              Быстрые замеры
            </h2>
            <p className="font-mono-nums text-[9.5px] text-[#94928a]">
              Стены и простенки в метрах · Enter обновляет план
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!activeApartment && modifiedCount > 0 && (
            <button
              type="button"
              onClick={onResetDemoMeasurements}
              title="Вернуть исходные размеры демо-плана"
              className="flex items-center gap-1 border border-white/12 bg-[#202422] px-1.5 py-1 text-[10px] font-medium text-[#b9c9be] transition-colors hover:border-[#7a9181]/60 hover:text-white"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              <span>Сбросить</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Закрыть панель замеров"
            aria-label="Закрыть панель замеров"
            className="flex h-6 w-6 items-center justify-center text-[#9c9a93] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Room Filter Bar */}
      {!activeApartment ? (
        <div
          className="no-scrollbar flex items-center border-b border-white/10 bg-[#151716] overflow-x-auto"
          role="tablist"
          aria-label="Фильтр помещений"
        >
          <button
            type="button"
            role="tab"
            aria-selected={roomFilter === 'all'}
            onClick={() => setRoomFilter('all')}
            className={`shrink-0 border-b-2 px-2.5 py-1.5 text-[10.5px] font-medium transition-colors ${
              roomFilter === 'all'
                ? 'border-[#7a9181] bg-[#1e2520] text-white'
                : 'border-transparent text-[#9d9b94] hover:text-[#e4e2db]'
            }`}
          >
            Все
          </button>
          {DEMO_MEASUREMENT_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={roomFilter === g.id}
              onClick={() => setRoomFilter(g.id)}
              className={`shrink-0 border-b-2 px-2.5 py-1.5 text-[10.5px] font-medium transition-colors ${
                roomFilter === g.id
                  ? 'border-[#7a9181] bg-[#1e2520] text-white'
                  : 'border-transparent text-[#9d9b94] hover:text-[#e4e2db]'
              }`}
            >
              {g.shortLabel}
            </button>
          ))}
        </div>
      ) : (
        activeApartment.rooms.length > 1 && (
          <div
            className="no-scrollbar flex items-center border-b border-white/10 bg-[#151716] overflow-x-auto"
            role="tablist"
            aria-label="Фильтр комнат плана"
          >
            <button
              type="button"
              role="tab"
              aria-selected={customRoomFilter === 'all'}
              onClick={() => setCustomRoomFilter('all')}
              className={`shrink-0 border-b-2 px-2.5 py-1.5 text-[10.5px] font-medium transition-colors ${
                customRoomFilter === 'all'
                  ? 'border-[#7a9181] bg-[#1e2520] text-white'
                  : 'border-transparent text-[#9d9b94] hover:text-[#e4e2db]'
              }`}
            >
              Все
            </button>
            {activeApartment.rooms.map((r) => (
              <button
                key={r.id}
                type="button"
                role="tab"
                aria-selected={customRoomFilter === r.id}
                onClick={() => setCustomRoomFilter(r.id)}
                className={`shrink-0 border-b-2 px-2.5 py-1.5 text-[10.5px] font-medium transition-colors ${
                  customRoomFilter === r.id
                    ? 'border-[#7a9181] bg-[#1e2520] text-white'
                    : 'border-transparent text-[#9d9b94] hover:text-[#e4e2db]'
                }`}
              >
                {r.name}
              </button>
            ))}
          </div>
        )
      )}

      {/* Scrollable Table Body */}
      <div className="max-h-[min(54dvh,420px)] overflow-y-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#1b1e1c]">
            <tr>
              <th className="py-1.5 pr-2 pl-3 text-[9.5px] font-semibold tracking-wider text-[#98a69c] uppercase">
                Стена / простенок
              </th>
              <th className="py-1.5 pr-2.5 pl-1 text-right text-[9.5px] font-semibold tracking-wider text-[#98a69c] uppercase">
                Длина
              </th>
            </tr>
          </thead>

          {!activeApartment ? (
            <tbody>
              {visibleDemoGroups.map((group) => (
                <Fragment key={`grp_${group.id}`}>
                  {roomFilter === 'all' && (
                    <tr className="border-b border-white/8 bg-[#141715]">
                      <td
                        colSpan={2}
                        className="px-3 py-1 text-[9.5px] font-semibold tracking-wide text-[#9cb8a4] uppercase"
                      >
                        {group.label}
                      </td>
                    </tr>
                  )}
                  {group.fields.map(renderDemoRow)}
                </Fragment>
              ))}
            </tbody>
          ) : (
            <tbody>
              {customRoomFilter === 'all' && (
                <tr className="border-b border-white/[0.06] hover:bg-white/[0.025]">
                  <td className="border-l-2 border-transparent py-1.5 pr-2 pl-2.5 text-[11px] font-medium text-[#e6e4dd]">
                    Высота потолков
                  </td>
                  <td className="py-1.5 pr-2 pl-1 text-right">
                    <MeterCellInput
                      value={activeApartment.ceilingHeightM}
                      min={2.2}
                      max={4.2}
                      step={0.05}
                      ariaLabel="Высота потолков (м)"
                      onCommit={handleUpdateCustomCeiling}
                    />
                  </td>
                </tr>
              )}

              {activeApartment.rooms
                .filter((r) => customRoomFilter === 'all' || r.id === customRoomFilter)
                .map((room) => {
                  const roomOpenings = activeApartment.openings.filter((o) => o.roomId === room.id);
                  return (
                    <Fragment key={`cgrp_${room.id}`}>
                      <tr className="border-b border-white/8 bg-[#141715]">
                        <td
                          colSpan={2}
                          className="px-3 py-1 text-[9.5px] font-semibold tracking-wide text-[#9cb8a4] uppercase"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate">{room.name}</span>
                            <span className="font-mono-nums font-normal text-[#869289] normal-case">
                              {(room.width * room.depth).toFixed(1)} м²
                            </span>
                          </div>
                        </td>
                      </tr>

                      <tr className="border-b border-white/[0.06] hover:bg-white/[0.025]">
                        <td className="border-l-2 border-transparent py-1.5 pr-2 pl-2.5">
                          <div className="text-[11px] font-medium text-[#e6e4dd]">
                            Ширина (З–В)
                          </div>
                        </td>
                        <td className="py-1.5 pr-2 pl-1 text-right">
                          <MeterCellInput
                            value={room.width}
                            min={0.7}
                            max={20}
                            step={0.05}
                            ariaLabel={`${room.name}: ширина (м)`}
                            onCommit={(v) => handleUpdateCustomRoomDim(room.id, 'width', v)}
                          />
                        </td>
                      </tr>

                      <tr className="border-b border-white/[0.06] hover:bg-white/[0.025]">
                        <td className="border-l-2 border-transparent py-1.5 pr-2 pl-2.5">
                          <div className="text-[11px] font-medium text-[#e6e4dd]">
                            Глубина (С–Ю)
                          </div>
                        </td>
                        <td className="py-1.5 pr-2 pl-1 text-right">
                          <MeterCellInput
                            value={room.depth}
                            min={0.7}
                            max={20}
                            step={0.05}
                            ariaLabel={`${room.name}: глубина (м)`}
                            onCommit={(v) => handleUpdateCustomRoomDim(room.id, 'depth', v)}
                          />
                        </td>
                      </tr>

                      {roomOpenings.map((op) => {
                        const wallLen = getWallLengthM(room, op.wall);
                        const pierLeft = Math.max(0.08, roundPlanMeters(op.offsetM - op.widthM * 0.5));
                        const pierRight = Math.max(0.08, roundPlanMeters(wallLen - op.offsetM - op.widthM * 0.5));
                        const meta = OPENING_KIND_META[op.kind];
                        const wallCode = WALL_SHORT_RU[op.wall];

                        return (
                          <Fragment key={`op_${op.id}`}>
                            <tr className="border-b border-white/[0.06] hover:bg-white/[0.025]">
                              <td className="border-l-2 border-transparent py-1.5 pr-2 pl-2.5">
                                <div className="text-[11px] font-medium text-[#dcdad2]">
                                  {meta.shortLabel} · стена {wallCode}
                                </div>
                                <div className="font-mono-nums mt-0.5 text-[9.5px] text-[#8b948d]">
                                  простенки {formatMetersValue(pierLeft)} / {formatMetersValue(pierRight)} м
                                </div>
                              </td>
                              <td className="py-1.5 pr-2 pl-1 text-right">
                                <MeterCellInput
                                  value={op.widthM}
                                  min={0.45}
                                  max={Math.max(0.5, wallLen - 0.16)}
                                  step={0.05}
                                  ariaLabel={`${room.name}: ${meta.shortLabel} ширина (м)`}
                                  onCommit={(v) => handleUpdateCustomOpening(op.id, 'widthM', v)}
                                />
                              </td>
                            </tr>
                            <tr className="border-b border-white/[0.06] hover:bg-white/[0.025]">
                              <td className="border-l-2 border-transparent py-1.5 pr-2 pl-4">
                                <div className="text-[10.5px] text-[#b4b2aa]">
                                  Простенок до «{meta.shortLabel}» ({wallCode})
                                </div>
                              </td>
                              <td className="py-1.5 pr-2 pl-1 text-right">
                                <MeterCellInput
                                  value={pierLeft}
                                  min={0.08}
                                  max={Math.max(0.08, wallLen - op.widthM - 0.08)}
                                  step={0.05}
                                  ariaLabel={`${room.name}: простенок до ${meta.shortLabel} (м)`}
                                  onCommit={(v) => handleUpdateCustomOpening(op.id, 'pierLeft', v)}
                                />
                              </td>
                            </tr>
                          </Fragment>
                        );
                      })}
                    </Fragment>
                  );
                })}
            </tbody>
          )}
        </table>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-[#141615] px-3 py-1.5 text-[10px] text-[#97958d]">
        <span className="font-mono-nums">
          {activeApartment && customBounds
            ? `${customBounds.totalAreaM2.toFixed(1)} м² · H=${formatMetersValue(activeApartment.ceilingHeightM)} м`
            : `~${demoAreaM2.toFixed(1)} м² · H=${formatMetersValue(demoMeasurements.ceilingH)} м`}
        </span>
        <span className="text-[#818f85]">↑/↓ ±1 см · Shift ±5 см</span>
      </div>
    </section>
  );
}
