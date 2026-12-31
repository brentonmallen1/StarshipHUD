import { useCallback, useEffect, useRef } from 'react';
import { useToast } from '../contexts/ToastContext';
import { viewscreenChannel, type ViewscreenMessage } from '../utils/viewscreen';

/** Puts a console on the viewscreen: the open one changes what it shows, else a window opens. */
export function useViewscreen(shipId: string | null): (panelSlug: string) => void {
  const { addToast } = useToast();
  const channel = useRef<BroadcastChannel | null>(null);
  // Known before the click, because a browser allows a new window only straight from one
  const isOpen = useRef(false);

  useEffect(() => {
    if (!shipId) return;
    const opened = viewscreenChannel(shipId);
    opened.onmessage = ({ data }: MessageEvent<ViewscreenMessage>) => {
      if ('showing' in data) isOpen.current = data.showing !== null;
    };
    opened.postMessage({ ask: true } satisfies ViewscreenMessage);
    channel.current = opened;
    return () => {
      isOpen.current = false;
      opened.close();
    };
  }, [shipId]);

  return useCallback((panelSlug) => {
    if (isOpen.current) {
      // A window that crashed never said that it closed. Only its answer counts as open again,
      // so the next click opens a new one
      isOpen.current = false;
      channel.current!.postMessage({ show: panelSlug } satisfies ViewscreenMessage);
      return;
    }
    const url = `/${shipId}/viewscreen/${panelSlug}`;
    if (!window.open(url, `viewscreen-${shipId}`, 'popup,width=1280,height=720')) {
      addToast({ type: 'error', message: 'The browser blocked the viewscreen window: allow pop-ups for this page' });
    }
  }, [shipId, addToast]);
}
