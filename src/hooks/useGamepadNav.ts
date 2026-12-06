import { useEffect, useRef } from 'react';

interface UseGamepadNavOptions {
  enabled: boolean;
  containerRef: React.RefObject<HTMLElement | null>;
  onBack?: () => void;
  onPrevTab?: () => void;
  onNextTab?: () => void;
  onSecondaryAction?: () => void;
  autoFocusFirst?: boolean;
}

function getVisibleFocusableElements(root: HTMLElement): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-gp-focus="true"]'));
  return nodes.filter((el) => {
    if ((el as HTMLButtonElement).disabled) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  });
}

function findSpatialNext(
  current: HTMLElement,
  candidates: HTMLElement[],
  dx: number,
  dy: number
): HTMLElement | null {
  const curRect = current.getBoundingClientRect();
  const cx = curRect.left + curRect.width * 0.5;
  const cy = curRect.top + curRect.height * 0.5;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width * 0.5;
    const ty = r.top + r.height * 0.5;
    const vx = tx - cx;
    const vy = ty - cy;

    // Require target to lie strictly in the requested cardinal half-plane
    const primary = dx !== 0 ? vx * dx : vy * dy;
    const secondary = dx !== 0 ? Math.abs(vy) : Math.abs(vx);
    if (primary <= 4) continue;

    // Strongly prefer items aligned along the same row/column
    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (best) return best;

  // Wrap around sequentially if at grid boundary
  const idx = candidates.indexOf(current);
  if (idx === -1 || candidates.length === 0) return candidates[0] ?? null;
  const step = dx > 0 || dy > 0 ? 1 : -1;
  return candidates[(idx + step + candidates.length) % candidates.length];
}

export function useGamepadNav({
  enabled,
  containerRef,
  onBack,
  onPrevTab,
  onNextTab,
  onSecondaryAction,
  autoFocusFirst = true,
}: UseGamepadNavOptions) {
  const activeElRef = useRef<HTMLElement | null>(null);
  const callbacksRef = useRef({ onBack, onPrevTab, onNextTab, onSecondaryAction });
  callbacksRef.current = { onBack, onPrevTab, onNextTab, onSecondaryAction };

  useEffect(() => {
    if (!enabled) {
      if (activeElRef.current) {
        activeElRef.current.removeAttribute('data-gp-active');
        activeElRef.current = null;
      }
      return;
    }

    const setFocused = (next: HTMLElement | null) => {
      if (activeElRef.current && activeElRef.current !== next) {
        activeElRef.current.removeAttribute('data-gp-active');
      }
      activeElRef.current = next;
      if (next) {
        next.setAttribute('data-gp-active', 'true');
        next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    };

    // Clear visual gamepad focus when the user switches back to mouse clicking
    const handlePointerMove = () => {
      // Keep focus unobtrusive if pointer moves away; only clear on mouse click elsewhere
    };
    const handleMouseDown = () => {
      if (activeElRef.current) {
        activeElRef.current.removeAttribute('data-gp-active');
        activeElRef.current = null;
      }
    };
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mousemove', handlePointerMove);

    let raf = 0;
    let prevButtons: boolean[] = [];
    let prevDirKey = '';
    let nextRepeatAt = 0;
    let initialized = false;

    const pickActivePad = (): Gamepad | null => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let fallback: Gamepad | null = null;
      for (const gp of pads) {
        if (!gp || !gp.connected || gp.buttons.length < 6) continue;
        if (!fallback) fallback = gp;
        const anyBtn = gp.buttons.some((b) => b.pressed || b.value > 0.35);
        const anyAxis =
          Math.abs(gp.axes[0] ?? 0) > 0.35 || Math.abs(gp.axes[1] ?? 0) > 0.35;
        if (anyBtn || anyAxis) return gp;
      }
      return fallback;
    };

    const poll = (now: number) => {
      const root = containerRef.current;
      const gp = pickActivePad();

      if (root && gp) {
        const focusables = getVisibleFocusableElements(root);
        // Ensure active element still exists in DOM
        if (activeElRef.current && !focusables.includes(activeElRef.current)) {
          activeElRef.current.removeAttribute('data-gp-active');
          activeElRef.current = null;
        }
        if (autoFocusFirst && !initialized && focusables.length > 0 && !activeElRef.current) {
          setFocused(focusables[0]);
          initialized = true;
        }

        const btns = gp.buttons.map((b) => Boolean(b?.pressed));
        const justPressed = (idx: number) => Boolean(btns[idx]) && !prevButtons[idx];

        const ax = gp.axes[0] ?? 0;
        const ay = gp.axes[1] ?? 0;
        const dUp = Boolean(btns[12]) || ay < -0.52;
        const dDown = Boolean(btns[13]) || ay > 0.52;
        const dLeft = Boolean(btns[14]) || ax < -0.52;
        const dRight = Boolean(btns[15]) || ax > 0.52;

        let dx = 0;
        let dy = 0;
        if (dUp) dy = -1;
        else if (dDown) dy = 1;
        else if (dLeft) dx = -1;
        else if (dRight) dx = 1;

        const dirKey = `${dx},${dy}`;
        if (dx !== 0 || dy !== 0) {
          if (dirKey !== prevDirKey || now >= nextRepeatAt) {
            if (focusables.length > 0) {
              if (!activeElRef.current) {
                setFocused(focusables[0]);
              } else {
                const next = findSpatialNext(activeElRef.current, focusables, dx, dy);
                if (next) setFocused(next);
              }
            }
            nextRepeatAt = dirKey !== prevDirKey ? now + 280 : now + 125;
            prevDirKey = dirKey;
          }
        } else {
          prevDirKey = '';
        }

        // Cross / A: Confirm / Click focused control
        if (justPressed(0)) {
          if (!activeElRef.current && focusables.length > 0) {
            setFocused(focusables[0]);
          } else if (activeElRef.current) {
            activeElRef.current.click();
          }
        }

        // Circle / B: Back / Close
        if (justPressed(1)) {
          callbacksRef.current.onBack?.();
        }

        // Triangle / Y: Optional secondary shortcut
        if (justPressed(3)) {
          callbacksRef.current.onSecondaryAction?.();
        }

        // L1 / R1: Switch Tabs
        if (justPressed(4)) {
          callbacksRef.current.onPrevTab?.();
        } else if (justPressed(5)) {
          callbacksRef.current.onNextTab?.();
        }

        prevButtons = btns;
      }

      raf = requestAnimationFrame(poll);
    };

    // Snapshot initial button states so holding Start/A when opening an overlay doesn't double-fire!
    const initPad = pickActivePad();
    if (initPad) {
      prevButtons = initPad.buttons.map((b) => Boolean(b?.pressed));
    }
    raf = requestAnimationFrame(poll);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mousemove', handlePointerMove);
      if (activeElRef.current) {
        activeElRef.current.removeAttribute('data-gp-active');
        activeElRef.current = null;
      }
    };
  }, [enabled, containerRef, autoFocusFirst]);
}
