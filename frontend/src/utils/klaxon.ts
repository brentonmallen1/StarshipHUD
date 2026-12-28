import klaxonUrl from '../assets/klaxon.mp3';
import type { Posture } from '../types';

const STORAGE_KEY = 'gm-klaxon';
const ALARM_POSTURES: readonly Posture[] = ['red', 'general_quarters'];

/** Whether going from one condition to the other sounds the alarm. An unknown `before` stays silent. */
export function soundsKlaxon(before: Posture | undefined, after: Posture): boolean {
  return before !== undefined && before !== after && ALARM_POSTURES.includes(after);
}

/** On unless switched off on this device, so one of several GM screens can be the one that sounds */
export function isKlaxonOn(): boolean {
  return localStorage.getItem(STORAGE_KEY) !== 'off';
}

export function setKlaxonOn(on: boolean): void {
  localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
}

let audio: HTMLAudioElement | null = null;

/**
 * Plays the alarm once. It has its own audio element because the shared player holds
 * one sound at a time, and an alarm must not cut off the GM's music.
 */
export function playKlaxon(): Promise<void> {
  audio ??= new Audio(klaxonUrl);
  audio.currentTime = 0;
  return audio.play();
}
