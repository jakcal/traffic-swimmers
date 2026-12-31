import type { WorldId } from '../rules';
import { buildCity } from './city';
import { buildCoast } from './coast';
import { buildDesert } from './desert';
import { buildMountain } from './mountain';
import type { Scenery } from './parts';
import { buildSnow } from './snow';

export const SCENERY: Record<WorldId, () => Scenery> = {
  coast: buildCoast,
  city: buildCity,
  desert: buildDesert,
  mountain: buildMountain,
  snow: buildSnow,
};
