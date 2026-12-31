import { useState } from 'react';
import type { MouseEventHandler, ReactNode, Ref } from 'react';
import type { HolomapLayer } from '../../types';
import { hasDeckPicture } from '../../utils/deckPlan';
import './DeckPlan.css';

interface DeckPlanProps {
  layer: HolomapLayer;
  /** The markers, placed in percent of the picture */
  children: ReactNode;
  /** The picture's own box: measure a pointer against this one */
  sheetRef?: Ref<HTMLDivElement>;
  onClick?: MouseEventHandler<HTMLDivElement>;
}

/**
 * A deck's picture with its markers, shared by the consoles and the deck editor.
 * The sheet has the proportions of the picture, so a marker stays on its room in a box of any shape.
 */
export function DeckPlan({ layer, children, sheetRef, onClick }: DeckPlanProps) {
  const [loaded, setLoaded] = useState<{ url: string; aspect: number } | null>(null);
  const hasPicture = hasDeckPicture(layer);
  // Until the picture's size is known, its markers would show in the wrong place
  const isReady = !hasPicture || loaded?.url === layer.image_url;
  const aspect = hasPicture && loaded ? loaded.aspect : 1;
  const zoom = `scale(${layer.image_scale ?? 1}) translate(${(layer.image_offset_x ?? 0) * 100}%, ${(layer.image_offset_y ?? 0) * 100}%)`;

  return (
    <div className="deck-plan" style={hasPicture ? { transform: zoom } : undefined}>
      <div
        ref={sheetRef}
        className={`deck-plan__sheet ${hasPicture ? '' : 'deck-plan__sheet--empty'}`}
        style={{ '--deck-aspect': aspect, visibility: isReady ? undefined : 'hidden' } as React.CSSProperties}
        onClick={onClick}
      >
        {hasPicture ? (
          <img
            className="deck-plan__picture"
            src={layer.image_url}
            alt={layer.name}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
              // An SVG without a size of its own reports 0
              setLoaded({ url: layer.image_url, aspect: naturalWidth / naturalHeight || 1 })
            }
            onError={() => setLoaded({ url: layer.image_url, aspect: 1 })}
          />
        ) : (
          <span className="deck-plan__none">No deck plan</span>
        )}
        {children}
      </div>
    </div>
  );
}
