// Keyboard, mouse and pointer-lock plumbing. This module only reports intent:
// it never touches the world, so the screenshot harvester can drive the same
// command stream the player does.

export function createInput(canvas, handlers = {}) {
  const keys = new Set();
  const state = {
    keys,
    locked: false,
    lookX: 0,
    lookY: 0,
  };

  const isTyping = (event) => {
    const tag = event.target?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA';
  };

  window.addEventListener('keydown', (event) => {
    if (isTyping(event)) return;
    if (event.code === 'Escape') {
      handlers.pause?.();
      return;
    }
    if (event.code === 'Space') event.preventDefault();
    if (!keys.has(event.code)) handlers.keyPressed?.(event.code);
    keys.add(event.code);
  });

  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  canvas.addEventListener('mousedown', (event) => {
    if (!state.locked) {
      handlers.lock?.();
      return;
    }
    if (event.button === 0) handlers.mine?.();
    else if (event.button === 2) handlers.place?.();
  });

  window.addEventListener('mousemove', (event) => {
    if (!state.locked) return;
    state.lookX += event.movementX || 0;
    state.lookY += event.movementY || 0;
  });

  window.addEventListener('wheel', (event) => {
    if (!state.locked) return;
    handlers.cycle?.(Math.sign(event.deltaY));
  }, { passive: true });

  document.addEventListener('pointerlockchange', () => {
    state.locked = document.pointerLockElement === canvas;
    handlers.lockChanged?.(state.locked);
  });

  document.addEventListener('pointerlockerror', () => {
    state.locked = false;
    handlers.lockChanged?.(false);
  });

  return {
    state,
    requestLock() {
      const request = canvas.requestPointerLock?.({ unadjustedMovement: true });
      if (request?.catch) request.catch(() => canvas.requestPointerLock?.());
    },
    releaseLock() {
      if (document.pointerLockElement) document.exitPointerLock?.();
    },
    /** Consume accumulated mouse movement since the last frame. */
    takeLook() {
      const delta = [state.lookX, state.lookY];
      state.lookX = 0;
      state.lookY = 0;
      return delta;
    },
    /** WASD + Space as a command for Player.update(). */
    command() {
      const forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      return { forward, strafe, jump: keys.has('Space') };
    },
  };
}
