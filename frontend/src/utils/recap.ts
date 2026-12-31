import type { GameSession, RecapRequest } from '../types';

export function sessionName(session: Pick<GameSession, 'number' | 'title'>): string {
  return `Session ${session.number}${session.title ? `: ${session.title}` : ''}`;
}

/** Newest first, without what players can't see yet: a GM's list holds that too */
export function campaignLog(sessions: GameSession[] | undefined): GameSession[] {
  return sessions?.filter((session) => session.shared_at) ?? [];
}

// The server waits 5 minutes for an answer
const GIVEN_UP_MS = 6 * 60 * 1000;

/** `lost`: the server stopped while it waited, so nobody will write down how it ended */
export function requestState(request: RecapRequest, now: number): 'answered' | 'failed' | 'waiting' | 'lost' {
  if (request.received) return 'answered';
  if (request.error) return 'failed';
  return now - new Date(request.created_at).getTime() < GIVEN_UP_MS ? 'waiting' : 'lost';
}
