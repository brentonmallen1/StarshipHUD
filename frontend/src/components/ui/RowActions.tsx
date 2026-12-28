import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import './RowActions.css';

interface PlainAction {
  label: string;
  onSelect: () => void;
  /** Red, for what can't be taken back */
  danger?: boolean;
  disabled?: boolean;
  confirm?: false;
}

/** Asks in the row first. For an action that removes the row and whose handler doesn't ask by itself */
interface ConfirmedAction extends Omit<PlainAction, 'onSelect' | 'confirm'> {
  confirm: true;
  /** The row waits for it, so a double click can't reach the buttons that come back */
  onSelect: () => Promise<unknown>;
}

export type MenuAction = PlainAction | ConfirmedAction;

interface RowActionsProps {
  /** What the row or card is about, to tell the menus on a page apart */
  name: string;
  /** Buttons that stay visible: what the GM uses during play, or else Edit */
  children?: ReactNode;
  /** The rest, behind "...". Put the dangerous ones last */
  menu?: (MenuAction | false)[];
}

/** The buttons at the end of a table row or a card, with the less used ones in a menu. */
export function RowActions({ name, children, menu = [] }: RowActionsProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<ConfirmedAction | null>(null);
  const [working, setWorking] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const actions = menu.filter((action) => action !== false);

  // The menu button is gone while the row asks, so it takes the focus back afterwards,
  // unless the GM moved on to another field while a delete was failing
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current && !confirming && document.activeElement === document.body) moreRef.current?.focus();
    asked.current = confirming !== null;
  }, [confirming]);

  const select = (action: MenuAction) => {
    setOpen(false);
    // Before the action, so a dialog it opens returns the focus here
    moreRef.current?.focus();
    if (action.confirm) setConfirming(action);
    else action.onSelect();
  };

  const confirm = async (action: ConfirmedAction) => {
    setWorking(true);
    try {
      // When it succeeds the row goes away, and until then there is nothing left to press
      await action.onSelect();
    } catch {
      // MutationErrorToasts says why
      setWorking(false);
      setConfirming(null);
    }
  };

  if (confirming) {
    return (
      <div className="row-actions" role="group" aria-label={`${confirming.label} ${name}?`}>
        <button
          type="button"
          className="btn btn-small btn-danger"
          onClick={() => confirm(confirming)}
          disabled={working}
        >
          Confirm {confirming.label}
        </button>
        <button type="button" className="btn btn-small" onClick={() => setConfirming(null)} disabled={working} autoFocus>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="row-actions">
      {children}
      {actions.length > 0 && (
        <button
          ref={moreRef}
          type="button"
          className={`btn btn-small row-actions__more ${open ? 'row-actions__more--open' : ''}`}
          onClick={() => setOpen(!open)}
          aria-label={`More actions for ${name}`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          title="More actions"
        >
          <svg width="18" height="4" viewBox="0 0 18 4" fill="currentColor" aria-hidden="true">
            <rect width="4" height="4" />
            <rect x="7" width="4" height="4" />
            <rect x="14" width="4" height="4" />
          </svg>
        </button>
      )}
      {open && moreRef.current && (
        <ActionMenu
          id={menuId}
          label={`Actions for ${name}`}
          button={moreRef.current}
          actions={actions}
          onSelect={select}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

interface ActionMenuProps {
  id: string;
  label: string;
  button: HTMLElement;
  actions: MenuAction[];
  onSelect: (action: MenuAction) => void;
  onClose: () => void;
}

/** Right-aligned under the button, or above it when there is no room below */
function placeAt(menu: HTMLElement, button: HTMLElement) {
  const at = button.getBoundingClientRect();
  const fitsBelow = at.bottom + menu.offsetHeight <= window.innerHeight;
  menu.style.top = `${fitsBelow ? at.bottom : at.top - menu.offsetHeight}px`;
  menu.style.left = `${Math.max(0, at.right - menu.offsetWidth)}px`;
}

function ActionMenu({ id, label, button, actions, onSelect, onClose }: ActionMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const latestOnClose = useRef(onClose);
  useEffect(() => {
    latestOnClose.current = onClose;
  });

  useLayoutEffect(() => {
    const menu = ref.current!;
    // A popover shows above everything, so a scrolling table or a card can't cut it off.
    // "manual", because "auto" closes on the press of the button and its click opens it again
    menu.popover = 'manual';
    menu.showPopover();
    menu.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true });

    const close = () => latestOnClose.current();
    const closeOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menu.contains(target) && !button.contains(target)) close();
    };
    document.addEventListener('pointerdown', closeOutside);
    // Scrolled out of its table, the row can't be seen and the menu would lie over another one
    const outOfSight = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) close();
    });
    outOfSight.observe(button);
    return () => {
      outOfSight.disconnect();
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [button]);

  // The menu follows its button. Closing instead would also happen when the GM did nothing:
  // a section that unfolds scrolls its table, and a row that arrives above moves this one
  useLayoutEffect(() => {
    const place = () => placeAt(ref.current!, button);
    place(); // on every render, for the rows
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  });

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      // Tab then continues from the button, as if the menu had not been there
      button.focus();
      onClose();
      return;
    }
    const items = [...ref.current!.querySelectorAll<HTMLElement>('button:enabled')];
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = {
      ArrowDown: (current + 1) % items.length,
      ArrowUp: (current - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items[next].focus();
  };

  return (
    <div ref={ref} id={id} className="row-actions__menu" role="menu" aria-label={label} onKeyDown={handleKeyDown}>
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          className={`row-actions__item ${action.danger ? 'row-actions__item--danger' : ''}`}
          onClick={() => onSelect(action)}
          onPointerMove={(e) => e.currentTarget.focus()}
          disabled={action.disabled}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
