import { useCallback, useEffect, useRef } from 'react';

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** What Tab can reach. A hidden file input matches the selector but can't take focus. */
const focusableIn = (dialog: HTMLElement) =>
  [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);

/** Open dialogs, topmost last. Only the topmost reacts to keys, so Escape closes one at a time. */
const openDialogs: HTMLElement[] = [];

// An autoFocus field takes focus before the dialog can note what had it, so keep the one before
let focused: Element | null = null;
let focusedBefore: Element | null = null;
document.addEventListener('focusin', (e) => {
  focusedBefore = focused;
  focused = e.target as Element;
});

function openDialog(dialog: HTMLElement, close: () => void): () => void {
  let opener = document.activeElement;
  if (dialog.contains(opener)) {
    opener = focusedBefore;
  } else {
    const focusable = focusableIn(dialog);
    (focusable.find((el) => el.matches('input, select, textarea')) ?? focusable[0])?.focus();
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (openDialogs[openDialogs.length - 1] !== dialog) return;
    if (e.key === 'Escape') {
      close();
      return;
    }
    if (e.key !== 'Tab') return;

    const focusable = focusableIn(dialog);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const outside = !dialog.contains(document.activeElement);
    if (e.shiftKey && (outside || document.activeElement === first)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (outside || document.activeElement === last)) {
      e.preventDefault();
      first.focus();
    }
  };

  openDialogs.push(dialog);
  document.addEventListener('keydown', handleKeyDown);
  return () => {
    openDialogs.splice(openDialogs.indexOf(dialog), 1);
    document.removeEventListener('keydown', handleKeyDown);
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  };
}

/**
 * Keyboard access for a dialog: put the result on the dialog element as its `ref`.
 *
 * Focus moves in when it opens, stays inside, and returns to what opened it. Escape
 * closes it. It works from the element, so a component may stay mounted while closed.
 */
export function useModalA11y(onClose: () => void): (dialog: HTMLElement | null) => void {
  const latestOnClose = useRef(onClose);
  useEffect(() => {
    latestOnClose.current = onClose;
  });
  const release = useRef<(() => void) | null>(null);

  return useCallback((dialog: HTMLElement | null) => {
    release.current?.();
    release.current = dialog && openDialog(dialog, () => latestOnClose.current());
  }, []);
}
