import { Suspense, useEffect, useState, useMemo } from 'react';
import type { WidgetRendererProps, Task, StationGroup } from '../../types';
import { useTasks } from '../../hooks/useShipData';
import { useCurrentShipId } from '../../contexts/ShipContext';
import { useClaimTask, useCompleteTask, useCreateTask } from '../../hooks/useMutations';
import { TaskFormModal } from './lazyAdminModals';
import { WidgetState } from './WidgetState';
import { PagedList } from './PagedList';
import './TaskQueueWidget.css';

// Priority order for sorting (lower = higher priority)
const PRIORITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

// Map backend status to display status
const STATUS_DISPLAY: Record<string, string> = {
  pending: 'OPEN',
  active: 'ACTIVE',
  succeeded: 'DONE',
  failed: 'FAILED',
  expired: 'EXPIRED',
};

export function TaskQueueWidget({ isEditing }: WidgetRendererProps) {
  const shipId = useCurrentShipId();
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);

  // Fetch tasks from API (visible only: hidden tasks are GM drafts)
  const { data: tasks, isLoading, error } = useTasks(shipId ?? undefined, undefined, true);
  const claimTask = useClaimTask();
  const completeTask = useCompleteTask();
  const createTask = useCreateTask();

  // Filter and sort tasks
  const activeTasks = useMemo(() => {
    if (!tasks) return [];

    return tasks
      .filter(t => t.status === 'pending' || t.status === 'active')
      .sort((a, b) => {
        // Sort by priority (inferred from time_limit or default to medium)
        const aPriority = a.time_limit && a.time_limit < 300 ? 'critical' :
                         a.time_limit && a.time_limit < 600 ? 'high' : 'medium';
        const bPriority = b.time_limit && b.time_limit < 300 ? 'critical' :
                         b.time_limit && b.time_limit < 600 ? 'high' : 'medium';
        return (PRIORITY_ORDER[aPriority] ?? 2) - (PRIORITY_ORDER[bPriority] ?? 2);
      });
  }, [tasks]);

  // Redraw the countdowns every second; an unchanged task list never re-renders by itself
  const [, setTick] = useState(0);
  const hasCountdown = activeTasks.some(t => t.expires_at);
  useEffect(() => {
    if (!hasCountdown) return;
    const interval = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(interval);
  }, [hasCountdown]);

  const handleClaimTask = (taskId: string) => {
    if (isEditing) return;
    claimTask.mutate(taskId);
  };

  const handleCompleteTask = (taskId: string) => {
    if (isEditing) return;
    completeTask.mutate({ taskId, status: 'succeeded' });
  };

  const handleCreateTask = (data: {
    ship_id: string;
    title: string;
    station: StationGroup;
    description?: string;
    time_limit?: number;
  }) => {
    createTask.mutate(data, {
      onSuccess: () => setIsFormModalOpen(false),
    });
  };

  const getTimeRemaining = (expiresAt?: string): string => {
    if (!expiresAt) return '';

    const remaining = new Date(expiresAt).getTime() - Date.now();
    if (remaining <= 0) return 'EXPIRED';

    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);

    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  };

  const getPriorityClass = (task: Task): string => {
    // Infer priority from time_limit
    if (task.time_limit && task.time_limit < 300) return 'priority-critical';
    if (task.time_limit && task.time_limit < 600) return 'priority-high';
    if (task.time_limit) return 'priority-medium';
    return 'priority-low';
  };

  if (isLoading) {
    return (
      <div className="task-queue-widget">
        <div className="hud-header task-header">
          <h3 className="hud-title task-title">Task Queue</h3>
        </div>
        <div className="task-list">
          <WidgetState kind="loading" message="Loading tasks" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="task-queue-widget">
        <div className="hud-header task-header">
          <h3 className="hud-title task-title">Task Queue</h3>
        </div>
        <div className="task-list">
          <WidgetState kind="error" message="Task queue unavailable" />
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="task-queue-widget">
      <div className="hud-header task-header">
        <h3 className="hud-title task-title">Task Queue</h3>
        <div className="task-header-right">
          <div className="hud-count task-count">
            {activeTasks.length} {activeTasks.length === 1 ? 'task' : 'tasks'}
          </div>
          {!isEditing && (
            <button
              className="hud-action task-add-btn"
              onClick={() => setIsFormModalOpen(true)}
              title="Add Task"
            >
              +
            </button>
          )}
        </div>
      </div>

      <PagedList className="task-list">
        {activeTasks.length === 0 && (
          <div className="task-empty">
            <div className="empty-icon">OK</div>
            <p className="empty-message">No active tasks</p>
          </div>
        )}

        {activeTasks.map(task => (
          <div key={task.id} className={`hud-row hud-row--state task-item ${getPriorityClass(task)}`}>
            <div className="task-item-header">
              <div className="task-item-title-row">
                <span className="task-item-title">{task.title}</span>
                <span className={`task-status status-${task.status}`}>
                  {STATUS_DISPLAY[task.status] ?? task.status.toUpperCase()}
                </span>
              </div>
              {task.expires_at && (
                <div className="task-timer">
                  @ {getTimeRemaining(task.expires_at)}
                </div>
              )}
            </div>

            {task.description && (
              <p className="task-description">{task.description}</p>
            )}

            {task.station && (
              <div className="task-meta">
                <span className="task-location">@ {task.station}</span>
              </div>
            )}

            {task.claimed_by && (
              <div className="task-assigned">
                Assigned to: <span className="assigned-name">{task.claimed_by}</span>
              </div>
            )}

            {!isEditing && (
              <div className="task-actions">
                {task.status === 'pending' && (
                  <button
                    className="btn btn-small"
                    onClick={() => handleClaimTask(task.id)}
                    disabled={claimTask.isPending}
                  >
                    {claimTask.isPending ? 'Claiming...' : 'Claim Task'}
                  </button>
                )}
                {task.status === 'active' && (
                  <button
                    className="btn btn-small btn-primary"
                    onClick={() => handleCompleteTask(task.id)}
                    disabled={completeTask.isPending}
                  >
                    {completeTask.isPending ? 'Completing...' : 'Mark Complete'}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </PagedList>
    </div>

    {isFormModalOpen && (
      <Suspense fallback={null}>
        <TaskFormModal
          isOpen
          shipId={shipId ?? ''}
          onClose={() => setIsFormModalOpen(false)}
          onSubmit={handleCreateTask}
          isSubmitting={createTask.isPending}
        />
      </Suspense>
    )}
    </>
  );
}
