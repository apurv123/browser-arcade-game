// Keyboard + touch input. Keyboard events are mapped by physical key code so
// WASD works on every keyboard layout. Touch buttons use [data-action].

const KEY_ACTIONS = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'backward',
  ArrowDown: 'backward',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyQ: 'kickLeft',
  KeyE: 'kickRight',
  Escape: 'pause',
  KeyP: 'pause',
  Enter: 'start',
  NumpadEnter: 'start',
  Space: 'start',
  KeyR: 'restart',
  KeyM: 'mute',
  KeyH: 'horn',
};

const HOLD_ACTIONS = new Set(['forward', 'backward', 'left', 'right']);
const TAP_ACTIONS = new Set(['kickLeft', 'kickRight', 'horn']);

function isTypingTarget(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

function isActivatableTarget(target) {
  if (!target || !target.closest) return false;
  return !!target.closest('button, a[href], [role="button"], [role="switch"]');
}

export class Input {
  constructor() {
    this.heldCodes = new Set();
    this.touchHeld = new Set();
    this.pressed = new Set();
    this.enabled = true;
    this._touchCleanups = [];

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  _onKeyDown(event) {
    if (!this.enabled) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = KEY_ACTIONS[event.code];
    if (!action || isTypingTarget(event.target)) return;
    // Let Enter/Space activate a focused button or settings switch natively.
    if ((event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space')
      && isActivatableTarget(event.target)) return;
    event.preventDefault();
    this.heldCodes.add(event.code);
    if (!event.repeat) this.pressed.add(action);
  }

  _onKeyUp(event) {
    this.heldCodes.delete(event.code);
  }

  _onBlur() {
    this.clearHeld();
  }

  clearHeld() {
    this.heldCodes.clear();
    this.touchHeld.clear();
  }

  /** True while an action is held on keyboard or touch. */
  isDown(action) {
    if (this.touchHeld.has(action)) return true;
    for (const code of this.heldCodes) {
      if (KEY_ACTIONS[code] === action) return true;
    }
    return false;
  }

  /** True once per key/touch press. Consumed by the caller. */
  consume(action) {
    if (!this.pressed.has(action)) return false;
    this.pressed.delete(action);
    return true;
  }

  /** Drop one-shot presses that no screen handled this frame. */
  endFrame() {
    this.pressed.clear();
  }

  /** Wire every [data-action] element inside root as a touch button. */
  attachTouch(root = document) {
    const buttons = root.querySelectorAll('[data-action]');
    for (const button of buttons) {
      const action = button.dataset.action;
      if (!action) continue;

      const press = (event) => {
        if (!this.enabled) return;
        event.preventDefault();
        if (HOLD_ACTIONS.has(action)) {
          this.touchHeld.add(action);
        } else if (TAP_ACTIONS.has(action)) {
          this.pressed.add(action);
        }
        button.classList.add('is-pressed');
        if (event.pointerId !== undefined && button.setPointerCapture) {
          try { button.setPointerCapture(event.pointerId); } catch { /* ignore */ }
        }
      };

      const release = (event) => {
        if (HOLD_ACTIONS.has(action)) this.touchHeld.delete(action);
        button.classList.remove('is-pressed');
        if (event && event.pointerId !== undefined && button.hasPointerCapture) {
          try { button.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
        }
      };

      button.addEventListener('pointerdown', press);
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);
      button.addEventListener('contextmenu', (e) => e.preventDefault());

      this._touchCleanups.push(() => {
        button.removeEventListener('pointerdown', press);
        button.removeEventListener('pointerup', release);
        button.removeEventListener('pointercancel', release);
        button.removeEventListener('lostpointercapture', release);
      });
    }
  }
}
