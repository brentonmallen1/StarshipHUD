import type { Posture } from '../types';

interface PostureLevel {
  level: string;
  label: string;
  description: string;
  color: string;
}

export const POSTURE_LEVELS: Record<Posture, PostureLevel> = {
  green: {
    level: 'GREEN',
    label: 'Condition Green',
    description: 'Normal operations, no immediate threats',
    color: 'operational',
  },
  yellow: {
    level: 'YELLOW',
    label: 'Condition Yellow',
    description: 'Elevated awareness, potential threats detected',
    color: 'degraded',
  },
  red: {
    level: 'RED',
    label: 'Condition Red',
    description: 'Combat imminent, weapons hot',
    color: 'critical',
  },
  general_quarters: {
    level: 'GQ',
    label: 'General Quarters',
    description: 'All hands to battle stations',
    color: 'critical',
  },
  silent_running: {
    level: 'SILENT',
    label: 'Silent Running',
    description: 'Minimize emissions, stealth operations',
    color: 'compromised',
  },
};
