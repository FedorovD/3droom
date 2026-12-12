import type { WebGLRenderer } from 'three';

interface RenderLoopOptions {
  renderer: WebGLRenderer;
  isSoftwareGl: boolean;
  isSuspended: () => boolean;
  /** Return true while the camera, door or overlays still need animation. */
  draw: (now: number, dt: number) => boolean;
  onIdle: () => void;
}

/** Coalesces desktop redraws. Immersive sessions own their own animation loop. */
export function createRenderLoop({
  renderer, isSoftwareGl, isSuspended, draw, onIdle,
}: RenderLoopOptions) {
  let frameId: number | undefined;
  let drawTimer: number | undefined;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let drawSync: WebGLSync | null = null;
  let renderBusy = false;
  let renderDirty = false;
  let wasAnimating = false;
  let disposed = false;
  let lastTime = performance.now();

  function afterDraw(cb: () => void) {
    drawSync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const state = drawSync && gl.getSyncParameter(drawSync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        drawTimer = window.setTimeout(poll, 5);
      } else {
        if (drawSync) gl.deleteSync(drawSync);
        drawSync = null;
        drawTimer = window.setTimeout(() => {
          drawTimer = undefined;
          cb();
        }, 80);
      }
    };
    drawTimer = window.setTimeout(poll, 5);
  }

  function requestRender() {
    if (disposed || isSuspended()) return;
    if (renderBusy) {
      renderDirty = true;
      return;
    }
    renderBusy = true;
    frameId = requestAnimationFrame((now) => {
      frameId = undefined;
      if (disposed || isSuspended()) {
        renderBusy = false;
        return;
      }
      renderDirty = false;
      // Avoid large idle-wake dt jump on the first frame after rest
      const dt = wasAnimating
        ? Math.min((now - lastTime) / 1000, 0.05)
        : 1 / 60;
      lastTime = now;

      const needsMoreFrames = draw(now, dt);
      const done = () => {
        renderBusy = false;
        if (renderDirty || needsMoreFrames) {
          wasAnimating = true;
          requestRender();
        } else {
          wasAnimating = false;
          onIdle();
        }
      };

      if (isSoftwareGl) {
        afterDraw(done);
      } else {
        done();
      }
    });
  }

  function dispose() {
    disposed = true;
    if (frameId !== undefined) cancelAnimationFrame(frameId);
    if (drawTimer !== undefined) window.clearTimeout(drawTimer);
    if (drawSync) gl.deleteSync(drawSync);
  }

  return { requestRender, dispose };
}
