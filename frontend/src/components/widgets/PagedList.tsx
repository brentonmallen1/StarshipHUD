import { useCallback, useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';
import { pageOf, pageStarts } from '../../utils/paginate';
import './PagedList.css';

/** Height of `.paged-list__pager`, set here so the page size never depends on whether it is showing */
const PAGER_HEIGHT = 30;

interface PagedListProps extends HTMLAttributes<HTMLDivElement> {
  /** Time of the newest row, for a list that must not hide a new one: a later time returns to the first page */
  newestAt?: number;
  /** Index of a row that the list turns to, at first and whenever it changes */
  follow?: number;
}

/** The rows to page: table rows when the list is a table, otherwise the direct children */
function rowsOf(list: HTMLElement): HTMLElement[] {
  const body = list.querySelector<HTMLElement>(':scope > table > tbody');
  return Array.from((body ?? list).children) as HTMLElement[];
}

/**
 * A list that shows whole rows a page at a time, because player consoles never scroll.
 * Rows may have any height; they are measured after each render. Give it a `key` that
 * changes with the filter or sort order, so a new order starts on the first page.
 */
export function PagedList({ newestAt = 0, follow = -1, className = '', children, ...rest }: PagedListProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const startsRef = useRef<number[]>([0]);
  // The row the player last touched: a row that grows when opened must not jump to another page
  const anchorRef = useRef<HTMLElement | null>(null);
  const anchorIndexRef = useRef(-1);
  const newestAtRef = useRef(newestAt);
  const followRef = useRef(-1);
  const [view, setView] = useState({ page: 0, pages: 1 });

  const layOut = useCallback((wanted: number) => {
    const frame = frameRef.current;
    const list = listRef.current;
    if (!frame || !list) return;
    const rows = rowsOf(list);
    const headings = Array.from(list.querySelectorAll<HTMLElement>(':scope > table > thead th'));
    rows.forEach((row) => { row.style.display = ''; });
    headings.forEach((heading) => { heading.style.width = ''; });

    const style = getComputedStyle(list);
    const head = list.querySelector<HTMLElement>(':scope > table > thead');
    const room = frame.clientHeight
      - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      - (head?.offsetHeight ?? 0);
    const boxes = rows.map((row) => ({ top: row.offsetTop, bottom: row.offsetTop + row.offsetHeight }));
    const fits = pageStarts(boxes, room).length === 1;
    const starts = fits ? [0] : pageStarts(boxes, room - PAGER_HEIGHT);

    if (newestAt > newestAtRef.current) {
      newestAtRef.current = newestAt;
      anchorRef.current = null;
      wanted = 0;
    }
    if (follow !== followRef.current) {
      followRef.current = follow;
      anchorRef.current = rows[follow] ?? null;
      anchorIndexRef.current = follow;
    }
    let anchorIndex = anchorRef.current ? rows.indexOf(anchorRef.current) : -1;
    // On the first page, rows that arrive above the touched one come into view instead of being pushed out of sight
    if (wanted === 0 && anchorIndex > anchorIndexRef.current) {
      anchorRef.current = null;
      anchorIndex = -1;
    }
    anchorIndexRef.current = anchorIndex;
    const page = Math.min(anchorIndex >= 0 ? pageOf(starts, anchorIndex) : wanted, starts.length - 1);

    if (!fits) {
      // Column widths come from every row, so they stay put from page to page
      const widths = headings.map((heading) => heading.offsetWidth);
      headings.forEach((heading, i) => { heading.style.width = `${widths[i]}px`; });
    }
    const end = starts[page + 1] ?? rows.length;
    rows.forEach((row, i) => { if (i < starts[page] || i >= end) row.style.display = 'none'; });
    startsRef.current = starts;
    setView((old) => (old.page === page && old.pages === starts.length ? old : { page, pages: starts.length }));
  }, [newestAt, follow]);

  // After every render, because any render can add rows or change their height
  useLayoutEffect(() => layOut(view.page));

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let current = true;
    const refit = () => {
      if (current) setView((old) => ({ ...old }));
    };
    const observer = new ResizeObserver(refit);
    observer.observe(frame);
    // Text measured before the fonts arrive has the wrong height
    void document.fonts.ready.then(refit);
    return () => {
      current = false;
      observer.disconnect();
    };
  }, []);

  const turn = (step: number) => {
    const page = (view.page + step + view.pages) % view.pages;
    // The first page has no anchor, so new rows at the top come into view
    anchorIndexRef.current = page > 0 ? startsRef.current[page] : -1;
    anchorRef.current = page > 0 && listRef.current ? rowsOf(listRef.current)[anchorIndexRef.current] : null;
    setView((old) => ({ ...old, page }));
  };

  const holdRow = (target: EventTarget) => {
    if (!listRef.current) return;
    const index = rowsOf(listRef.current).findIndex((row) => row.contains(target as Node));
    if (index < 0) return;
    anchorRef.current = rowsOf(listRef.current)[index];
    anchorIndexRef.current = index;
  };

  return (
    <div ref={frameRef} className="paged-list">
      <div {...rest} ref={listRef} className={`paged-list__rows ${className}`} onClickCapture={(e) => holdRow(e.target)}>
        {children}
      </div>
      {view.pages > 1 && (
        <div className="paged-list__pager" style={{ height: PAGER_HEIGHT }}>
          <button type="button" className="hud-action paged-list__turn" aria-label="Previous page" onClick={() => turn(-1)}>
            ◀
          </button>
          <span className="paged-list__position" aria-live="polite">
            {view.page + 1} / {view.pages}
          </span>
          <button type="button" className="hud-action paged-list__turn" aria-label="Next page" onClick={() => turn(1)}>
            ▶
          </button>
        </div>
      )}
    </div>
  );
}
