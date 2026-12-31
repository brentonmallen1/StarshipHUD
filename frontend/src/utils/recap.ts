import type { GameSession, RecapRequest } from '../types';

export function sessionName(session: Pick<GameSession, 'number' | 'title'>): string {
  return `Session ${session.number}${session.title ? `: ${session.title}` : ''}`;
}

/** Newest first, without what players can't see yet: a GM's list holds that too */
export function campaignLog(sessions: GameSession[] | undefined): GameSession[] {
  return sessions?.filter((session) => session.shared_at) ?? [];
}

// Fits the text area of a small tablet
const MAX_ROW_LENGTH = 400;

/**
 * The rows of a paged recap. A paragraph too long for one page is split, at the end of a sentence
 * where there is one, because a row can't continue on the next page.
 */
export function recapRows(recap: string): { text: string; endsParagraph: boolean }[] {
  return recap.split(/\n+/).filter((paragraph) => paragraph.trim()).flatMap((paragraph) => {
    const rows = [];
    let rest = paragraph.trim();
    while (rest.length > MAX_ROW_LENGTH) {
      const start = rest.slice(0, MAX_ROW_LENGTH + 1);
      const cut = /^.*[.!?]["')\]]*(?=\s)/.exec(start)?.[0].length ?? start.lastIndexOf(' ');
      const length = cut > 0 ? cut : MAX_ROW_LENGTH;
      rows.push({ text: rest.slice(0, length), endsParagraph: false });
      rest = rest.slice(length).trim();
    }
    return [...rows, { text: rest, endsParagraph: true }];
  });
}

// The server waits 5 minutes for an answer
const GIVEN_UP_MS = 6 * 60 * 1000;

/** `lost`: the server stopped while it waited, so nobody will write down how it ended */
export function requestState(request: RecapRequest, now: number): 'answered' | 'failed' | 'waiting' | 'lost' {
  if (request.received) return 'answered';
  if (request.error) return 'failed';
  return now - new Date(request.created_at).getTime() < GIVEN_UP_MS ? 'waiting' : 'lost';
}
