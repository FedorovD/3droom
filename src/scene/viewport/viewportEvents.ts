interface ViewportHandlers {
  onSelectionKeyDown: (event: KeyboardEvent) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onKeyUp: (event: KeyboardEvent) => void;
  onWindowBlur: (event: FocusEvent) => void;
  onDoubleClick: (event: MouseEvent) => void;
  onObjectPointerDown: (event: PointerEvent) => void;
  onObjectPointerMove: (event: PointerEvent) => void;
  finishObjectDrag: (event: PointerEvent) => void;
  onObjectWheelRotate: (event: WheelEvent) => void;
  onTapPointerDown: (event: PointerEvent) => void;
  onTapPointerMove: (event: PointerEvent) => void;
  onTapPointerUp: (event: PointerEvent) => void;
  onTapPointerCancel: (event: PointerEvent) => void;
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  onPointerCancel: (event: PointerEvent) => void;
  onWallHoverPointerMove: (event: PointerEvent) => void;
  onWallHoverPointerLeave: (event: PointerEvent) => void;
  onWheel: (event: WheelEvent) => void;
}

/** Capture object manipulation first, then resolve taps before camera navigation. */
export function bindViewportEvents(domEl: HTMLCanvasElement, handlers: ViewportHandlers) {
  const controller = new AbortController();
  const { signal } = controller;
  window.addEventListener('keydown', handlers.onSelectionKeyDown, { signal, capture: true });
  window.addEventListener('keydown', handlers.onKeyDown, { signal });
  window.addEventListener('keyup', handlers.onKeyUp, { signal });
  window.addEventListener('blur', handlers.onWindowBlur, { signal });
  domEl.addEventListener('dblclick', handlers.onDoubleClick, { signal });
  domEl.addEventListener('pointerdown', handlers.onObjectPointerDown, { signal, capture: true });
  domEl.addEventListener('pointermove', handlers.onObjectPointerMove, { signal, capture: true });
  domEl.addEventListener('pointerup', handlers.finishObjectDrag, { signal, capture: true });
  domEl.addEventListener('pointercancel', handlers.finishObjectDrag, { signal, capture: true });
  domEl.addEventListener('wheel', handlers.onObjectWheelRotate, { signal, capture: true, passive: false });
  domEl.addEventListener('pointerdown', handlers.onTapPointerDown, { signal });
  domEl.addEventListener('pointermove', handlers.onTapPointerMove, { signal });
  domEl.addEventListener('pointerup', handlers.onTapPointerUp, { signal });
  domEl.addEventListener('pointercancel', handlers.onTapPointerCancel, { signal });
  domEl.addEventListener('pointerdown', handlers.onPointerDown, { signal });
  domEl.addEventListener('pointermove', handlers.onPointerMove, { signal });
  domEl.addEventListener('pointerup', handlers.onPointerUp, { signal });
  domEl.addEventListener('pointercancel', handlers.onPointerCancel, { signal });
  domEl.addEventListener('pointermove', handlers.onWallHoverPointerMove, { signal, passive: true });
  domEl.addEventListener('pointerleave', handlers.onWallHoverPointerLeave, { signal });
  domEl.addEventListener('wheel', handlers.onWheel, { signal, passive: false });
  return () => controller.abort();
}
