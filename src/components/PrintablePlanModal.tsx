import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Download,
  FileCode2,
  Printer,
  Ruler,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CustomApartmentProject } from '../scene/apartmentPlan';
import { DemoMeasurements } from '../scene/demoMeasurements';
import {
  buildCustomFloorplanSvg,
  buildDemoFloorplanSvg,
  computeCustomRoomExplication,
  computeDemoRoomExplication,
  PrintUnit,
} from '../scene/printablePlanSvg';

interface PrintablePlanModalProps {
  open: boolean;
  activeApartment: CustomApartmentProject | null;
  demoMeasurements: DemoMeasurements;
  onClose: () => void;
}

export function PrintablePlanModal({
  open,
  activeApartment,
  demoMeasurements,
  onClose,
}: PrintablePlanModalProps) {
  const [unit, setUnit] = useState<PrintUnit>('cm');
  const [showDetailedDims, setShowDetailedDims] = useState(true);
  const [showFixtures, setShowFixtures] = useState(true);
  const [zoomPct, setZoomPct] = useState(100);
  const [exportStatus, setExportStatus] = useState<'idle' | 'png' | 'svg'>('idle');

  const isCustom = Boolean(activeApartment);

  // Recompute vector SVG whenever geometry, active apartment, or display options change
  const svgMarkup = useMemo(() => {
    if (!open) return '';
    // Reference demoMeasurements so React recalculates whenever Demo dimensions change
    void demoMeasurements;
    if (activeApartment) {
      return buildCustomFloorplanSvg(activeApartment, {
        unit,
        showDetailedDims,
        showFixtures,
        projectTitle: activeApartment.name,
      });
    }
    return buildDemoFloorplanSvg({
      unit,
      showDetailedDims,
      showFixtures,
      projectTitle: 'Планировка квартиры',
    });
  }, [open, activeApartment, demoMeasurements, unit, showDetailedDims, showFixtures]);

  const summary = useMemo(() => {
    if (!open) return null;
    void demoMeasurements;
    return activeApartment
      ? computeCustomRoomExplication(activeApartment, unit)
      : computeDemoRoomExplication(unit);
  }, [open, activeApartment, demoMeasurements, unit]);

  const svgBlobUrl = useMemo(() => {
    if (!svgMarkup) return '';
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    return URL.createObjectURL(blob);
  }, [svgMarkup]);

  useEffect(() => {
    return () => {
      if (svgBlobUrl) URL.revokeObjectURL(svgBlobUrl);
    };
  }, [svgBlobUrl]);

  // Toggle print-only stylesheet hook on document.body while modal is open
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('printing-floorplan');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.classList.remove('printing-floorplan');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const baseFileName = useMemo(() => {
    const raw = (activeApartment?.name || 'obmernyj-plan').trim().toLowerCase();
    const clean = raw
      .replace(/[^a-zа-яё0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    return `${clean || 'obmernyj-plan'}-${unit}`;
  }, [activeApartment?.name, unit]);

  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  const handleDownloadSvg = useCallback(() => {
    if (!svgMarkup) return;
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseFileName}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportStatus('svg');
    setTimeout(() => setExportStatus('idle'), 1800);
  }, [svgMarkup, baseFileName]);

  const handleDownloadPng = useCallback(() => {
    if (!svgBlobUrl) return;
    const img = new Image();
    img.onload = () => {
      // Exact 300 DPI A4 Landscape resolution (3508 x 2480 px)
      const canvas = document.createElement('canvas');
      canvas.width = 3508;
      canvas.height = 2480;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return;
        const pngUrl = URL.createObjectURL(pngBlob);
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${baseFileName}-300dpi.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
        setExportStatus('png');
        setTimeout(() => setExportStatus('idle'), 1800);
      }, 'image/png');
    };
    img.src = svgBlobUrl;
  }, [svgBlobUrl, baseFileName]);

  if (!open) return null;

  const printPortal = createPortal(
    <div className="print-floorplan-portal" aria-hidden="true">
      {svgBlobUrl && (
        <img
          src={svgBlobUrl}
          alt="Обмерный план квартиры для печати"
          className="print-floorplan-img"
        />
      )}
    </div>,
    document.body
  );

  return (
    <>
      {printPortal}
      <div
        className="fixed inset-0 z-50 flex flex-col bg-[#111312]/92 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Экспорт обмерного плана для печати"
      >
        {/* Top Studio Toolbar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#181b1a] px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <Ruler className="h-4 w-4 shrink-0 text-[#9bb8a4]" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-[#f1f0ec]">
                Обмерный план для печати
              </h2>
              {summary && (
                <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#9b9d97]">
                  <span className="font-mono-nums">
                    Внутренняя: {summary.interiorAreaM2.toFixed(2).replace('.', ',')} м²
                  </span>
                  {summary.balconyAreaM2 > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-nums">
                        С балконом: {summary.totalWithBalconyM2.toFixed(2).replace('.', ',')} м²
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{summary.rows.length} помещ.</span>
                </div>
              )}
            </div>
          </div>

          {/* Display Options & Export Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Units Segmented Control */}
            <div
              className="flex items-center border border-white/12 bg-[#121514] p-0.5"
              role="group"
              aria-label="Единицы измерения"
            >
              <button
                type="button"
                onClick={() => setUnit('cm')}
                className={`px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  unit === 'cm'
                    ? 'bg-[#2c362f] text-white'
                    : 'text-[#9d9f99] hover:text-white'
                }`}
              >
                см
              </button>
              <button
                type="button"
                onClick={() => setUnit('mm')}
                className={`px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  unit === 'mm'
                    ? 'bg-[#2c362f] text-white'
                    : 'text-[#9d9f99] hover:text-white'
                }`}
              >
                мм (ГОСТ)
              </button>
            </div>

            {/* Detailed Dimensions Toggle */}
            <button
              type="button"
              onClick={() => setShowDetailedDims((v) => !v)}
              aria-pressed={showDetailedDims}
              className={`border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                showDetailedDims
                  ? 'border-[#7a9181] bg-[#222d26] text-[#e3efe7]'
                  : 'border-white/10 bg-[#1c201e] text-[#a7a8a2] hover:text-white'
              }`}
            >
              Все стены и проёмы
            </button>

            {/* Fixture Outlines Toggle (Demo Apartment) */}
            {!isCustom && (
              <button
                type="button"
                onClick={() => setShowFixtures((v) => !v)}
                aria-pressed={showFixtures}
                className={`border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  showFixtures
                    ? 'border-[#7a9181] bg-[#222d26] text-[#e3efe7]'
                    : 'border-white/10 bg-[#1c201e] text-[#a7a8a2] hover:text-white'
                }`}
              >
                Сантехника и радиаторы
              </button>
            )}

            {/* Zoom Controls */}
            <div className="hidden items-center border border-white/10 bg-[#121514] sm:flex">
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.max(70, z - 15))}
                title="Уменьшить предпросмотр"
                className="px-2 py-1.5 text-[#a8aaa4] transition-colors hover:text-white"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoomPct(100)}
                title="Сбросить масштаб"
                className="font-mono-nums min-w-[46px] px-1.5 py-1 text-center text-[11px] text-[#d5d4ce] hover:text-white"
              >
                {zoomPct}%
              </button>
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.min(200, z + 15))}
                title="Увеличить предпросмотр"
                className="px-2 py-1.5 text-[#a8aaa4] transition-colors hover:text-white"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Download PNG (300 DPI) */}
            <button
              type="button"
              onClick={handleDownloadPng}
              className="flex items-center gap-1.5 border border-white/14 bg-[#222624] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[#e5e4de] transition-colors hover:bg-[#2d3330] hover:text-white"
              title="Скачать изображение высокого разрешения 3508×2480 (A4 300 DPI)"
            >
              {exportStatus === 'png' ? (
                <Check className="h-3.5 w-3.5 text-[#9bc4a7]" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{exportStatus === 'png' ? 'PNG скачан' : 'PNG 300 DPI'}</span>
            </button>

            {/* Download Vector SVG */}
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="flex items-center gap-1.5 border border-white/14 bg-[#222624] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[#e5e4de] transition-colors hover:bg-[#2d3330] hover:text-white"
              title="Скачать векторный чертёж SVG (идеально для печати на A4/A3/A2)"
            >
              {exportStatus === 'svg' ? (
                <Check className="h-3.5 w-3.5 text-[#9bc4a7]" />
              ) : (
                <FileCode2 className="h-3.5 w-3.5" />
              )}
              <span>{exportStatus === 'svg' ? 'SVG скачан' : 'SVG'}</span>
            </button>

            {/* Primary CTA: Print / Save PDF */}
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 bg-[#7a9181] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap text-[#111412] transition-colors hover:bg-[#8da694]"
              title="Открыть печать или сохранение в PDF (A4 альбомный лист)"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Печать / PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть предпросмотр печати"
              className="ml-1 flex h-8 w-8 items-center justify-center border border-white/10 bg-[#202322] text-[#b4b6b0] transition-colors hover:bg-[#2c302e] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Paper Sheet Preview Viewport */}
        <div className="flex-1 overflow-auto p-4 sm:p-6">
          <div className="mx-auto flex min-h-full items-center justify-center">
            <div
              className="bg-white shadow-[0_24px_70px_rgba(0,0,0,0.65)] transition-transform duration-150"
              style={{
                width: `${Math.round(1260 * (zoomPct / 100))}px`,
                maxWidth: zoomPct <= 100 ? '100%' : 'none',
                aspectRatio: '1680 / 1188',
              }}
            >
              {svgBlobUrl && (
                <img
                  src={svgBlobUrl}
                  alt="Обмерный план квартиры с размерами и площадями помещений"
                  className="block h-full w-full object-contain select-none"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
