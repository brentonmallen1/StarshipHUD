import type { Asset } from '../../types';
import { useContainerDimensions } from '../../hooks/useContainerDimensions';
import { getStatusMeta } from '../../utils/status';
import { ExpandButton } from '../controls/ExpandButton';
import { StatusLabel } from './StatusLabel';
import './AssetList.css';

// AssetList.css: padding above and below the rows, and the least height a row reads well in
const PADDING_Y = 12;
const MIN_ROW_HEIGHT = 28;
const TWO_COLUMN_WIDTH = 1000;
// Below this the expand button no longer fits under the title
const STACKED_HEADER_HEIGHT = 90;

const assetStatus = (asset: Asset) => asset.effective_status ?? asset.status;

/** The assets table for a short box: name, status and ammo, never scrolling. */
export function AssetList({ assets, onExpand }: { assets: Asset[]; onExpand: () => void }) {
  const { containerRef, width, height } = useContainerDimensions();
  const rows = Math.max(1, Math.floor((height - PADDING_Y) / MIN_ROW_HEIGHT));
  const columns = width >= TWO_COLUMN_WIDTH ? 2 : 1;
  const room = rows * columns;
  // Keep the usual order while everything fits; otherwise the troubled ones must not be the hidden ones
  const shown =
    assets.length <= room
      ? assets
      : [...assets]
          .sort((a, b) => getStatusMeta(assetStatus(a)).severity - getStatusMeta(assetStatus(b)).severity)
          .slice(0, room);
  const hidden = assets.length - shown.length;

  return (
    <div className={`asset-list${height < STACKED_HEADER_HEIGHT ? ' asset-list--short' : ''}`} ref={containerRef}>
      <header className="asset-list__header">
        <h3 className="asset-list__title">Assets</h3>
        <ExpandButton onClick={onExpand} label="Expand assets" text={hidden > 0 ? `+${hidden} more` : undefined} />
      </header>
      <ul
        className="asset-list__rows"
        style={{ gridTemplateRows: `repeat(${rows}, 1fr)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {shown.map((asset) => (
          <li key={asset.id} className="asset-list__row">
            <span className="asset-list__name">{asset.name}</span>
            <StatusLabel status={assetStatus(asset)} />
            <span className="asset-list__ammo">
              {asset.ammo_max > 0 ? `${asset.ammo_current} / ${asset.ammo_max}` : '–'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
