import type { HolomapLayer } from '../types';

/** Whether a deck has a picture. A layer without one stores the word "placeholder". */
export function hasDeckPicture(layer: Pick<HolomapLayer, 'image_url'>): boolean {
  return !!layer.image_url && layer.image_url !== 'placeholder';
}
