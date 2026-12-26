import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import type { WidgetRendererProps } from '../../types';
import { getConfig, type NotesWidgetConfig } from '../../types/widget-configs';
import { NOTES_DEFAULTS } from '../../types/widget-configs';
import './NotesWidget.css';

// The Markdown libraries are larger than all other widgets together; load them only for notes
const MarkdownPreview = lazy(() => import('@uiw/react-markdown-preview/nohighlight'));
const NotesEditModal = lazy(() => import('./NotesEditModal').then((m) => ({ default: m.NotesEditModal })));

export function NotesWidget({
  instance,
  isEditing,
  canEditData,
  onConfigChange,
}: WidgetRendererProps) {
  const config = getConfig<NotesWidgetConfig>(instance.config);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const title = config.title ?? NOTES_DEFAULTS.title;
  const showTitle = config.showTitle ?? NOTES_DEFAULTS.showTitle;
  const content = config.content ?? NOTES_DEFAULTS.content;

  const handleSave = (newConfig: NotesWidgetConfig) => {
    onConfigChange?.({ ...newConfig });
  };

  // Editing mode: show placeholder preview
  if (isEditing) {
    return (
      <div className="notes-widget notes-widget--editing">
        <div className="hud-header notes-widget__header">
          <h3 className="hud-title notes-widget__title">Notes</h3>
        </div>
        <div className="notes-widget__preview">
          <span className="notes-widget__preview-icon">&#9998;</span>
          <span className="notes-widget__preview-label">Markdown Notes</span>
        </div>
      </div>
    );
  }

  return (
    <div className="notes-widget">
      {showTitle && (
        <div className="hud-header notes-widget__header">
          <h3 className="hud-title notes-widget__title">{title}</h3>
          {canEditData && (
            <button
              className="hud-action notes-widget__edit-btn"
              onClick={() => setIsModalOpen(true)}
              title="Edit notes"
            >
              Edit
            </button>
          )}
        </div>
      )}

      {!showTitle && canEditData && (
        <button
          className="hud-action notes-widget__edit-btn notes-widget__edit-btn--floating"
          onClick={() => setIsModalOpen(true)}
          title="Edit notes"
        >
          Edit
        </button>
      )}

      <div className="notes-widget__content">
        {content ? (
          <Suspense fallback={null}>
            <MarkdownPreview
              source={content}
              className="notes-widget__markdown"
              style={{ background: 'transparent' }}
            />
          </Suspense>
        ) : (
          <div className="notes-widget__empty">
            <span className="notes-widget__empty-icon">&#9998;</span>
            <span className="notes-widget__empty-text">No notes yet</span>
            {canEditData && (
              <button
                className="notes-widget__empty-btn"
                onClick={() => setIsModalOpen(true)}
              >
                Add Notes
              </button>
            )}
          </div>
        )}
      </div>

      {isModalOpen && createPortal(
        <Suspense fallback={null}>
          <NotesEditModal
            isOpen
            title={title}
            showTitle={showTitle}
            content={content}
            onClose={() => setIsModalOpen(false)}
            onSave={handleSave}
          />
        </Suspense>,
        document.body
      )}
    </div>
  );
}
