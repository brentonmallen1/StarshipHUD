import { useMatch } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useIsGM } from '../contexts/RoleContext';
import { liveApi } from '../services/api';
import { getScreenId } from '../utils/join';
import { livePoll, SCREEN_REPORT_KEY } from './useLiveUpdates';

/**
 * Tells the GM that this player's screen is open, whose it is and which console it shows.
 * It is a query although it sends: it then repeats, retries and follows a console switch
 * by itself. A GM looking at the player view is not at a console.
 */
export function useReportScreen(shipId: string | null, name: string) {
  const isGM = useIsGM();
  const { impersonation } = useAuth();
  const panelSlug = useMatch('/:shipId/panel/:panelSlug')?.params.panelSlug ?? null;
  useQuery({
    queryKey: [SCREEN_REPORT_KEY, shipId, panelSlug, name],
    queryFn: () => liveApi.reportScreen(shipId!, getScreenId(), { name, panel_slug: panelSlug }),
    refetchInterval: livePoll(15000),
    // Going back to a console seen a moment ago must be reported too
    staleTime: 0,
    enabled: !!shipId && !isGM && !impersonation,
  });
}
