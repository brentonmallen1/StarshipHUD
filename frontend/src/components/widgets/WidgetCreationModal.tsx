import { useState, useEffect, useMemo } from 'react';
import { getWidgetCategories, getWidgetTypesByCategory, getWidgetCategoryInfo, getAllWidgetTypes, TAG_METADATA } from './widgetRegistry';
import { findNextAvailablePosition } from '../../utils/gridPlacement';
import { GRID_EDITOR_ROWS } from '../../utils/panelGrid';
import { useModalA11y } from '../../hooks/useModalA11y';
import { WidgetSettings } from './WidgetSettings';
import { WidgetPreview } from './WidgetPreview';
import type { SystemState, WidgetBindings, WidgetTypeDefinition, WidgetInstance, StationGroup, WidgetTag } from '../../types';
import { useToast } from '../../contexts/ToastContext';
import './WidgetCreationModal.css';

/**
 * Search widgets by matching query terms against name and description
 */
function searchWidgets(query: string, widgets: WidgetTypeDefinition[], stationGroup?: StationGroup): WidgetTypeDefinition[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  // Filter out GM widgets for non-admin
  const filteredWidgets = stationGroup === 'admin'
    ? widgets
    : widgets.filter(w => w.category !== 'gm');

  return filteredWidgets.filter(widget => {
    const searchText = `${widget.name} ${widget.description}`.toLowerCase();
    return terms.every(term => searchText.includes(term));
  });
}

/**
 * Group widgets by their first tag, sorted by tag order
 */
function groupWidgetsByTag(widgets: WidgetTypeDefinition[]): { tag: WidgetTag | null; tagName: string; widgets: WidgetTypeDefinition[] }[] {
  const groups = new Map<WidgetTag | null, WidgetTypeDefinition[]>();

  for (const widget of widgets) {
    const tag = widget.tags?.[0] ?? null;
    if (!groups.has(tag)) {
      groups.set(tag, []);
    }
    groups.get(tag)!.push(widget);
  }

  // Sort groups by tag order, untagged last
  return Array.from(groups.entries())
    .sort(([a], [b]) => {
      if (a === null) return 1;
      if (b === null) return -1;
      return (TAG_METADATA[a]?.order ?? 99) - (TAG_METADATA[b]?.order ?? 99);
    })
    .map(([tag, widgets]) => ({
      tag,
      tagName: tag ? TAG_METADATA[tag]?.name ?? tag : 'Other',
      widgets: widgets.sort((a, b) => a.name.localeCompare(b.name)),
    }));
}

interface Props {
  panelId: string;
  gridColumns: number;
  gridWidth: number;
  systemStates: SystemState[];
  gridRows: number;
  existingWidgets: WidgetInstance[];
  stationGroup?: StationGroup;
  onClose: () => void;
  /** `config` is the type's `defaultConfig` (a fresh copy), used as the widget's initial config. */
  onCreate: (
    widgetType: string,
    x: number,
    y: number,
    width: number,
    height: number,
    config: Record<string, unknown>,
    bindings: WidgetBindings
  ) => Promise<void>;
}

export function WidgetCreationModal({ panelId, gridColumns, gridWidth, systemStates, gridRows: panelGridRows, existingWidgets, stationGroup, onClose, onCreate }: Props) {
  // panel.grid_rows is often small (DB default 8); don't let it cap widget size
  const gridRows = Math.max(panelGridRows, GRID_EDITOR_ROWS);
  const modalRef = useModalA11y(onClose);
  const { addToast } = useToast();
  const [step, setStep] = useState<'category' | 'type' | 'configure'>('category');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedType, setSelectedType] = useState<WidgetTypeDefinition | null>(null);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [width, setWidth] = useState(4);
  const [height, setHeight] = useState(3);
  const [useAutoPlacement, setUseAutoPlacement] = useState(true);
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [bindings, setBindings] = useState<WidgetBindings>({});
  const [isCreating, setIsCreating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Filter out 'gm' category for non-admin panels
  const categories = useMemo(() => {
    const allCategories = getWidgetCategories();
    if (stationGroup === 'admin') {
      return allCategories;
    }
    return allCategories.filter((cat) => cat !== 'gm');
  }, [stationGroup]);

  // All widgets for search
  const allWidgets = useMemo(() => getAllWidgetTypes(), []);

  // Search results grouped by tag
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const matches = searchWidgets(searchQuery, allWidgets, stationGroup);
    return groupWidgetsByTag(matches);
  }, [searchQuery, allWidgets, stationGroup]);

  // Widgets in selected category grouped by tag
  const categoryWidgets = useMemo(() => {
    if (!selectedCategory) return [];
    const widgets = getWidgetTypesByCategory(selectedCategory);
    return groupWidgetsByTag(widgets);
  }, [selectedCategory]);

  // Auto-calculate position when size changes and auto-placement is enabled
  useEffect(() => {
    if (useAutoPlacement && selectedType) {
      const position = findNextAvailablePosition(
        existingWidgets,
        gridColumns,
        gridRows,
        width,
        height
      );
      setX(position.x);
      setY(position.y);
    }
  }, [width, height, useAutoPlacement, existingWidgets, gridColumns, gridRows, selectedType]);

  const handleCategorySelect = (category: string) => {
    setSelectedCategory(category);
    setStep('type');
  };

  const handleTypeSelect = (type: WidgetTypeDefinition) => {
    setSelectedType(type);
    setWidth(type.defaultWidth);
    setHeight(type.defaultHeight);
    setConfig(structuredClone(type.defaultConfig ?? {}));
    setBindings({});
    setStep('configure');
  };

  const handleCreate = async () => {
    if (!selectedType) return;

    setIsCreating(true);
    try {
      await onCreate(selectedType.type, x, y, width, height, config, bindings);
      onClose();
    } catch (err) {
      console.error('Failed to create widget:', err);
      addToast({
        type: 'error',
        message: `Failed to create widget: ${err instanceof Error ? err.message : 'unknown error'}`,
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleBack = () => {
    if (step === 'configure') {
      setStep('type');
    } else if (step === 'type') {
      setStep('category');
    }
  };

  const draft: WidgetInstance = {
    id: 'preview', panel_id: panelId, widget_type: selectedType?.type ?? '', x, y, width, height,
    config, bindings, created_at: '', updated_at: '',
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div ref={modalRef} className={`modal-content widget-creation-modal${step === 'configure' ? ' widget-with-preview' : ''}`} role="dialog" aria-modal="true" aria-label="Add Widget" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Add Widget</h2>
          <button className="modal-close" onClick={onClose}>
            ×
          </button>
        </div>

        <div className={step === 'configure' ? 'modal-columns' : 'modal-single'}>
        <div className="modal-body">
          {/* Step 1: Category Selection or Search */}
          {step === 'category' && (
            <div className="widget-picker">
              {/* Search input */}
              <div className="widget-search">
                <input
                  type="text"
                  className="widget-search__input"
                  placeholder="Search widgets..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  autoFocus
                />
                {searchQuery && (
                  <button
                    className="widget-search__clear"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                  >
                    ×
                  </button>
                )}
              </div>

              {/* Search results */}
              {searchResults ? (
                <div className="search-results">
                  {searchResults.length === 0 ? (
                    <p className="search-results__empty">No widgets match "{searchQuery}"</p>
                  ) : (
                    searchResults.map(({ tag, tagName, widgets }) => (
                      <div key={tag ?? 'other'} className="tag-group">
                        <div className="tag-group__header">{tagName}</div>
                        <div className="tag-group__items">
                          {widgets.map((type) => (
                            <button
                              key={type.type}
                              className="type-card"
                              onClick={() => handleTypeSelect(type)}
                            >
                              <div className="type-header">
                                <div className="type-name">{type.name}</div>
                                <div className="type-card__category">
                                  {getWidgetCategoryInfo(type.category)?.name}
                                </div>
                              </div>
                              <div className="type-description">{type.description}</div>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                /* Category grid */
                <div className="widget-categories">
                  <p className="step-description">Select a widget category:</p>
                  <div className="category-grid">
                    {categories.map((categoryId) => {
                      const categoryInfo = getWidgetCategoryInfo(categoryId);
                      return (
                        <button
                          key={categoryId}
                          className="category-card"
                          onClick={() => handleCategorySelect(categoryId)}
                        >
                          <div className="category-name">{categoryInfo?.name || categoryId}</div>
                          {categoryInfo?.description && (
                            <div className="category-description">{categoryInfo.description}</div>
                          )}
                          <div className="category-count">
                            {getWidgetTypesByCategory(categoryId).length} widgets
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 2: Widget Type Selection */}
          {step === 'type' && (
            <div className="widget-types">
              <p className="step-description">
                Select a {getWidgetCategoryInfo(selectedCategory)?.name || selectedCategory} widget:
              </p>
              <div className="type-list type-list--grouped">
                {categoryWidgets.map(({ tag, tagName, widgets }) => (
                  <div key={tag ?? 'other'} className="tag-group">
                    {categoryWidgets.length > 1 && (
                      <div className="tag-group__header">{tagName}</div>
                    )}
                    <div className="tag-group__items">
                      {widgets.map((type) => (
                        <button
                          key={type.type}
                          className="type-card"
                          onClick={() => handleTypeSelect(type)}
                        >
                          <div className="type-header">
                            <div className="type-name">{type.name}</div>
                            <div className="type-size">
                              {type.defaultWidth}×{type.defaultHeight}
                            </div>
                          </div>
                          <div className="type-description">{type.description}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Step 3: Size Configuration */}
          {step === 'configure' && selectedType && (
            <div className="widget-configure">
              <p className="step-description">
                {selectedType.name}
              </p>

              <div className="configure-grid">
                <div className="configure-section">
                  <label className="configure-label">Size</label>
                  <div className="configure-row">
                    <div className="configure-field">
                      <label>Width</label>
                      <input
                        type="number"
                        value={width}
                        onChange={(e) => setWidth(Math.max(selectedType.minWidth, Math.min(gridColumns, parseInt(e.target.value) || selectedType.minWidth)))}
                        min={selectedType.minWidth}
                        max={gridColumns}
                      />
                    </div>
                    <div className="configure-field">
                      <label>Height</label>
                      <input
                        type="number"
                        value={height}
                        onChange={(e) => setHeight(Math.max(selectedType.minHeight, Math.min(gridRows, parseInt(e.target.value) || selectedType.minHeight)))}
                        min={selectedType.minHeight}
                        max={gridRows}
                      />
                    </div>
                  </div>
                </div>

                <div className="configure-section">
                  <label className="configure-label">
                    <input
                      type="checkbox"
                      checked={useAutoPlacement}
                      onChange={(e) => setUseAutoPlacement(e.target.checked)}
                      style={{ marginRight: '8px' }}
                    />
                    Auto-place widget
                  </label>
                  {!useAutoPlacement && (
                    <div className="configure-row">
                      <div className="configure-field">
                        <label>X Position</label>
                        <input
                          type="number"
                          value={x}
                          onChange={(e) => setX(Math.max(0, Math.min(gridColumns - width, parseInt(e.target.value) || 0)))}
                          min={0}
                          max={gridColumns - width}
                        />
                      </div>
                      <div className="configure-field">
                        <label>Y Position</label>
                        <input
                          type="number"
                          value={y}
                          onChange={(e) => setY(Math.max(0, Math.min(gridRows - height, parseInt(e.target.value) || 0)))}
                          min={0}
                          max={gridRows - height}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <WidgetSettings
                draft={draft}
                systemStates={systemStates}
                onConfigChange={(patch) => setConfig((prev) => ({ ...prev, ...patch }))}
                onBindingsChange={(patch) => setBindings((prev) => ({ ...prev, ...patch }))}
              />
            </div>
          )}
        </div>
        {step === 'configure' && selectedType && (
          <WidgetPreview
            instance={draft}
            systemStates={systemStates}
            gridColumns={gridColumns}
            gridWidth={gridWidth}
          />
        )}
        </div>

        <div className="modal-footer">
          {step !== 'category' && (
            <button className="btn" onClick={handleBack}>
              Back
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {step === 'configure' && (
            <button
              className="btn btn-primary"
              onClick={handleCreate}
              disabled={isCreating}
            >
              {isCreating ? 'Creating...' : 'Create Widget'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
