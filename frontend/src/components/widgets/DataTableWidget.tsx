import { useState, useMemo } from 'react';
import { useCargoWithLocations, useAssets, useContacts, useCargoCategories } from '../../hooks/useShipData';
import { useCurrentShipId } from '../../contexts/ShipContext';
import {
  useUpdateAsset,
  useUpdateCargo,
  useUpdateContact,
  useCreateCargo,
  useCreateContact,
} from '../../hooks/useMutations';
import { useDataPermissions, useCanCreate } from '../../hooks/usePermissions';
import { PlayerEditModal } from '../modals/PlayerEditModal';
import { EditButton } from '../controls/EditButton';
import { CARGO_SIZE_LABELS } from '../../utils/cargoShapes';
import type { WidgetRendererProps, Asset, Cargo, CargoSizeClass, Contact } from '../../types';
import { getConfig } from '../../types';
import type { DataTableConfig } from '../../types';
import { DATA_TABLE_DEFAULTS } from '../../types';
import { COLUMN_CONFIGS } from './dataTableColumns';
import { WidgetState } from './WidgetState';
import { AssetList } from './AssetList';
import { WidgetDialog } from './WidgetDialog';
import './DataTableWidget.css';

// Tallest box, in grid rows, that shows assets as a short list instead of a scrolling table
const COMPACT_MAX_ROWS = 5;

type TableRow = Asset | Cargo | Contact;

export function DataTableWidget({ instance, isEditing, canEditData }: WidgetRendererProps) {
  const shipId = useCurrentShipId();
  const config = getConfig<DataTableConfig>(instance.config);
  const dataSource = config.dataSource || DATA_TABLE_DEFAULTS.dataSource;
  const selectedColumns = config.columns || COLUMN_CONFIGS[dataSource].all.slice(0, 5);
  const assetTypeFilter = config.assetTypes || [];
  const bayIdsFilter = config.bayIds || [];

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [editingRecord, setEditingRecord] = useState<Asset | Cargo | Contact | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  // Only poll the source this table actually shows
  const cargoQuery = useCargoWithLocations(undefined, { enabled: dataSource === 'cargo' });
  const assetsQuery = useAssets(undefined, undefined, { enabled: dataSource === 'assets' });
  const contactsQuery = useContacts(undefined, undefined, { enabled: dataSource === 'contacts' });
  const { data: cargoData } = cargoQuery;
  const { data: assetsData } = assetsQuery;
  const { data: contactsData } = contactsQuery;
  const activeQuery =
    dataSource === 'cargo' ? cargoQuery : dataSource === 'assets' ? assetsQuery : contactsQuery;
  const { data: cargoCategories } = useCargoCategories(undefined, { enabled: dataSource === 'cargo' });

  // Build category lookup map
  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    if (cargoCategories) {
      for (const cat of cargoCategories) {
        map.set(cat.id, cat.name);
      }
    }
    return map;
  }, [cargoCategories]);

  // Mutation hooks
  const updateAsset = useUpdateAsset();
  const updateCargo = useUpdateCargo();
  const updateContact = useUpdateContact();
  const createCargo = useCreateCargo();
  const createContact = useCreateContact();

  // Permission hooks
  const assetPermissions = useDataPermissions('assets');
  const cargoPermissions = useDataPermissions('cargo');
  const contactPermissions = useDataPermissions('contacts');
  const canCreateCargo = useCanCreate('cargo');
  const canCreateContact = useCanCreate('contacts');

  // Get the appropriate data based on source
  let data: TableRow[] = [];
  if (dataSource === 'cargo') {
    let cargo = cargoData || [];
    if (bayIdsFilter.length > 0) {
      cargo = cargo.filter((c) => c.bay_id && bayIdsFilter.includes(c.bay_id));
    }
    data = cargo;
  } else if (dataSource === 'assets') {
    let assets = assetsData || [];
    if (assetTypeFilter.length > 0) {
      assets = assets.filter((a) => assetTypeFilter.includes(a.asset_type));
    }
    data = assets;
  } else if (dataSource === 'contacts') {
    data = contactsData || [];
  }

  const columnConfig = COLUMN_CONFIGS[dataSource];
  const visibleColumns = selectedColumns.filter((col) => columnConfig.all.includes(col));

  // Get permissions based on dataSource
  const getPermissions = () => {
    if (dataSource === 'assets') return assetPermissions;
    if (dataSource === 'cargo') return cargoPermissions;
    return contactPermissions;
  };

  // Get canCreate based on dataSource
  const canCreate = dataSource === 'cargo' ? canCreateCargo : dataSource === 'contacts' ? canCreateContact : false;

  // Get dataType for modal
  const getDataType = (): 'assets' | 'cargo' | 'contacts' | 'systemStates' => {
    if (dataSource === 'assets') return 'assets';
    if (dataSource === 'cargo') return 'cargo';
    return 'contacts';
  };

  // Modal handlers
  const handleOpenEdit = (record: Asset | Cargo | Contact) => {
    setEditingRecord(record);
    setIsCreatingNew(false);
    setIsModalOpen(true);
  };

  const handleOpenCreate = () => {
    setEditingRecord(null);
    setIsCreatingNew(true);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingRecord(null);
    setIsCreatingNew(false);
  };

  const handleModalSave = (saveData: Partial<Asset> | Partial<Cargo> | Partial<Contact>) => {
    if (isCreatingNew) {
      // Handle creation based on dataSource
      if (dataSource === 'cargo') {
        createCargo.mutate(
          { ...saveData, ship_id: shipId ?? '' } as Partial<Cargo> & { ship_id: string },
          { onSuccess: () => handleCloseModal() }
        );
      } else if (dataSource === 'contacts') {
        createContact.mutate(
          { ...saveData, ship_id: shipId ?? '' } as Partial<Contact> & { ship_id: string },
          { onSuccess: () => handleCloseModal() }
        );
      }
    } else if (editingRecord) {
      // Handle update based on dataSource
      if (dataSource === 'assets') {
        updateAsset.mutate(
          { id: editingRecord.id, data: saveData },
          { onSuccess: () => handleCloseModal() }
        );
      } else if (dataSource === 'cargo') {
        updateCargo.mutate(
          { id: editingRecord.id, data: saveData },
          { onSuccess: () => handleCloseModal() }
        );
      } else if (dataSource === 'contacts') {
        updateContact.mutate(
          { id: editingRecord.id, data: saveData },
          { onSuccess: () => handleCloseModal() }
        );
      }
    }
  };

  // Get mutation loading/error state
  const getMutationState = () => {
    if (isCreatingNew) {
      if (dataSource === 'cargo') return { isLoading: createCargo.isPending, error: createCargo.error?.message };
      if (dataSource === 'contacts') return { isLoading: createContact.isPending, error: createContact.error?.message };
    } else {
      if (dataSource === 'assets') return { isLoading: updateAsset.isPending, error: updateAsset.error?.message };
      if (dataSource === 'cargo') return { isLoading: updateCargo.isPending, error: updateCargo.error?.message };
      if (dataSource === 'contacts') return { isLoading: updateContact.isPending, error: updateContact.error?.message };
    }
    return { isLoading: false, error: undefined };
  };

  // Helper to get column label
  const getColumnLabel = (col: string): string => {
    return (columnConfig.labels as Record<string, string>)[col] || col;
  };

  // Format cell value
  const formatValue = (row: TableRow, column: string) => {
    const fields = row as unknown as Record<string, unknown>;
    // Assets: a failing system the asset depends on counts, as on the weapon itself
    const value = column === 'status' ? (fields.effective_status ?? fields.status) : fields[column];

    // Cargo: resolve category_id to category name
    if (column === 'category' && dataSource === 'cargo') {
      const catId = fields.category_id as string | undefined;
      if (!catId) return '—';
      return categoryMap.get(catId) || '—';
    }

    // Cargo: display location (bay name or "Unplaced")
    if (column === 'location' && dataSource === 'cargo') {
      return (fields.bay_name as string | undefined) || 'Unplaced';
    }

    // Cargo: display size class label
    if (column === 'size_class') {
      return CARGO_SIZE_LABELS[value as CargoSizeClass] || String(value ?? '') || '—';
    }

    if (value === null || value === undefined) return '—';

    if (column === 'status') {
      return <span className={`hud-chip status-badge status-${value}`}>{String(value).replace('_', ' ')}</span>;
    }
    if (column === 'threat_level') {
      return <span className={`hud-chip status-badge threat-${String(value)}`}>{String(value)}</span>;
    }

    return String(value);
  };

  if (isEditing) {
    return (
      <div className="data-table-widget editing">
        <div className="hud-header data-table-header">
          <span className="data-table-source">{dataSource.toUpperCase()}</span>
          <span className="hud-count data-table-count">{data.length} items</span>
        </div>
        <p className="editing-hint">
          Data table displaying {dataSource} records. Players can view and edit records when data editing is enabled.
        </p>
      </div>
    );
  }

  if (activeQuery.isLoading) {
    return (
      <div className="data-table-widget">
        <WidgetState kind="loading" message={`Loading ${dataSource}`} />
      </div>
    );
  }

  if (activeQuery.error) {
    return (
      <div className="data-table-widget">
        <WidgetState kind="error" message={`${dataSource} data unavailable`} />
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="data-table-widget">
        <WidgetState kind="empty" message={`No ${dataSource} data available`} />
      </div>
    );
  }

  const mutationState = getMutationState();

  const editModal = canEditData && (
    <PlayerEditModal
      isOpen={isModalOpen}
      dataType={getDataType()}
      record={editingRecord}
      permissions={getPermissions()}
      onSave={handleModalSave}
      onCancel={handleCloseModal}
      title={isCreatingNew ? `Create New ${dataSource.slice(0, -1)}` : `Edit ${dataSource.slice(0, -1)}`}
      isLoading={mutationState.isLoading}
      error={mutationState.error}
    />
  );

  const renderTable = (columns: string[]) => (
    <div className="data-table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col}>{getColumnLabel(col)}</th>
            ))}
            {canEditData && <th className="actions-column">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {data.map((row, idx) => (
            <tr key={row.id || idx} className={idx % 2 === 0 ? 'even' : 'odd'}>
              {columns.map((col) => (
                <td key={col}>{formatValue(row, col)}</td>
              ))}
              {canEditData && (
                <td className="actions-cell">
                  <EditButton
                    onClick={() => handleOpenEdit(row)}
                    title={`Edit ${row.name || 'record'}`}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  if (dataSource === 'assets' && instance.height <= COMPACT_MAX_ROWS) {
    return (
      <>
        <AssetList assets={data as Asset[]} onExpand={() => setIsExpanded(true)} />
        {/* One dialog at a time: Escape would close both */}
        {isExpanded && !isModalOpen && (
          <WidgetDialog title="Assets" onClose={() => setIsExpanded(false)}>
            {renderTable(columnConfig.all)}
          </WidgetDialog>
        )}
        {editModal}
      </>
    );
  }

  return (
    <div className="data-table-widget">
      {editModal}

      <div className="hud-header data-table-header">
        <div>
          <span className="data-table-source">{dataSource.toUpperCase()}</span>
          <span className="hud-count data-table-count">{data.length} items</span>
        </div>
        {canEditData && canCreate && (
          <button className="hud-action data-table-create-btn" onClick={handleOpenCreate} title={`Create new ${dataSource.slice(0, -1)}`}>
            + New {dataSource.slice(0, -1)}
          </button>
        )}
      </div>
      {renderTable(visibleColumns)}
    </div>
  );
}
