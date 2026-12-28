import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePanels } from '../../hooks/useShipData';
import { useCurrentShipId } from '../../contexts/ShipContext';
import { PanelCreationModal } from '../../components/PanelCreationModal';
import { PanelEditModal } from '../../components/PanelEditModal';
import { panelsApi } from '../../services/api';
import { useViewscreen } from '../../hooks/useViewscreen';
import { D20Loader } from '../../components/ui/D20Loader';
import type { Panel, Role, StationGroup } from '../../types';
import { RowActions } from '../../components/ui/RowActions';
import './Admin.css';

export function AdminPanels() {
  const shipId = useCurrentShipId();
  const navigate = useNavigate();
  const { data: panels, isLoading, refetch } = usePanels();
  const putOnViewscreen = useViewscreen(shipId);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingPanel, setEditingPanel] = useState<Panel | null>(null);

  const handleCreatePanel = async (data: {
    name: string;
    station_group: StationGroup;
    description?: string;
    grid_columns: number;
    grid_rows: number;
    role_visibility: Role[];
  }) => {
    await panelsApi.create({ ...data, ship_id: shipId ?? '' });
    await refetch();
    setShowCreateModal(false);
  };

  const handleUpdatePanel = async (data: {
    name: string;
    station_group: StationGroup;
    description: string | null;
    role_visibility: Role[];
    compact_type: 'vertical' | 'none';
  }) => {
    if (!editingPanel) return;
    await panelsApi.update(editingPanel.id, data);
    await refetch();
    setEditingPanel(null);
  };

  const handleDeletePanel = async (panel: Panel) => {
    if (window.confirm(`Delete panel "${panel.name}"? This cannot be undone and will delete all widgets on this panel.`)) {
      await panelsApi.delete(panel.id);
      await refetch();
    }
  };

  if (isLoading) {
    return (
      <div className="admin-loading">
        <D20Loader size={48} speed={3.4} />
        <span>Loading panels...</span>
      </div>
    );
  }

  return (
    <div className="admin-panels">
      <div className="admin-header-row">
        <h2 className="admin-page-title">Panels</h2>
        <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
          + New Panel
        </button>
      </div>

      <table className="admin-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Station</th>
            <th>Widgets</th>
            <th>Visibility</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {panels?.map((panel) => (
            <tr key={panel.id}>
              <td>
                <strong>{panel.name}</strong>
                {panel.description && (
                  <div style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
                    {panel.description}
                  </div>
                )}
              </td>
              <td>
                <span className="badge">{panel.station_group}</span>
              </td>
              <td>-</td>
              <td>
                {panel.role_visibility.map((r) => (
                  <span key={r} className="badge badge-small">
                    {r}
                  </span>
                ))}
              </td>
              <td>
                <RowActions
                  name={panel.name}
                  menu={[
                    { label: 'Edit Details', onSelect: () => setEditingPanel(panel) },
                    // Players can't open a GM-only panel, so the viewscreen can't either
                    ...(panel.role_visibility.includes('player')
                      ? [{ label: 'Put on viewscreen', onSelect: () => putOnViewscreen(panel.slug) }]
                      : []),
                    { label: 'View', onSelect: () => navigate(`/${shipId}/panel/${panel.slug}`) },
                    { label: 'Delete', danger: true, onSelect: () => handleDeletePanel(panel) },
                  ]}
                >
                  <button
                    className="btn btn-small"
                    onClick={() => navigate(`/${shipId}/admin/panel/${panel.slug}`, { state: { returnTo: 'panels' } })}
                  >
                    Edit Widgets
                  </button>
                </RowActions>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {showCreateModal && (
        <PanelCreationModal
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreatePanel}
        />
      )}

      {editingPanel && (
        <PanelEditModal
          panel={editingPanel}
          onClose={() => setEditingPanel(null)}
          onUpdate={handleUpdatePanel}
        />
      )}
    </div>
  );
}
