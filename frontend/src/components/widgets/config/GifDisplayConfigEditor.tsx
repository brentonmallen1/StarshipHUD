import { useState } from 'react';
import { MediaPickerModal } from '../../admin/MediaPickerModal';
import type { GifDisplayConfig, WidgetConfigEditorProps } from '../../../types';
import { GIF_DISPLAY_DEFAULTS } from '../../../types';
import { CheckboxField, SelectField } from './fields';
import { HideBorderField } from './FxFields';

export function GifDisplayConfigEditor({ config, onChange }: WidgetConfigEditorProps<GifDisplayConfig>) {
  const c = { ...GIF_DISPLAY_DEFAULTS, ...config };
  const [showPicker, setShowPicker] = useState(false);
  return (
    <>
      <div className="configure-section">
        <span className="configure-label">Image</span>
        <button type="button" className="btn" onClick={() => setShowPicker(true)}>
          {c.image_url ? 'Replace Image' : 'Choose Image'}
        </button>
        {showPicker && (
          <MediaPickerModal
            currentUrl={c.image_url ?? undefined}
            onSelect={(image_url) => {
              onChange({ image_url });
              setShowPicker(false);
            }}
            onClose={() => setShowPicker(false)}
          />
        )}
      </div>
      <SelectField
        label="Image Fit"
        value={c.object_fit}
        options={[
          { value: 'contain', label: 'Contain (fit within)' },
          { value: 'cover', label: 'Cover (fill, may crop)' },
          { value: 'fill', label: 'Fill (stretch)' },
        ]}
        onChange={(object_fit) => onChange({ object_fit })}
        hint="How the image fills the widget area"
      />
      <CheckboxField
        label="Dim based on system status"
        checked={c.status_dim}
        onChange={(status_dim) => onChange({ status_dim })}
        hint="Uses the system binding above to modulate opacity and saturation based on health"
      />
      <HideBorderField checked={c.hide_border} onChange={(hide_border) => onChange({ hide_border })} />
    </>
  );
}
