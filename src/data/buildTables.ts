/**
 * What people build (step 3.3, GDD §6.2–6.3): data/buildings.json. A part of ./tables.ts.
 */
import {
  bool,
  external,
  id,
  int,
  list,
  nullable,
  num,
  obj,
  oneOf,
  ref,
  table,
  text,
} from './schema.ts';

/**
 * The work on a building, in this order (GDD §6.3): pegs and a cord, clearing the place, the frame,
 * the covering. Between the clearing and the frame the materials are brought (src/sim/building.ts).
 */
export const BUILD_WORK = ['marking', 'clearing', 'frame', 'covering'] as const;
export type BuildWork = (typeof BUILD_WORK)[number];

/** `spriteKind` — the kind of an outside reference to a sprite (./tables.ts `EXTERNAL_KINDS`). */
export function buildingsSchema(spriteKind: string) {
  const fields = {
    id: id({ doc: 'Идентификатор постройки' }),
    name: text({ maxLength: 40, doc: 'Название для игрока' }),
    hint: text({ maxLength: 120, doc: 'Что это такое, одной строкой' }),
    sprite: external(spriteKind, 'спрайт', {
      doc: 'Спрайт со стадиями: анимации marking, clearing, frame, covering (кадры — ход работы), idle — готовая, snow — готовая зимой',
    }),
    rung: int({ min: 1, max: 20, doc: 'Ступень лестницы жилищ (GDD §6.4)' }),
    ability: ref('abilities', { doc: 'Какое умение поселения нужно' }),
    size: obj(
      {
        width: int({
          min: 1,
          max: 15,
          unit: 'тайлов',
          doc: 'в ширину; дверь — посередине, к зрителю',
        }),
        depth: int({ min: 1, max: 15, unit: 'тайлов', doc: 'в глубину' }),
      },
      {
        doc: 'Сколько земли занимает; кругом остаётся свободный тайл',
        check: ({ width }) =>
          width % 2 === 1 ? null : 'ширина должна быть нечётной: дверь посередине',
      },
    ),
    beds: int({ min: 1, max: 60, unit: 'чел.', doc: 'Сколько человек в ней спит (GDD §13.5)' }),
    open: bool({ doc: 'Открыта к зрителю: спящих видно' }),
    bed: num({
      min: 0.1,
      max: 3,
      unit: '×',
      doc: 'Как в ней спится: ×1 — как на лежанке, на голой земле — sleeping.groundFactor (GDD §4.2)',
    }),
    warm: num({
      min: 0,
      max: 40,
      unit: '°',
      doc: 'На сколько градусов внутри теплее, чем снаружи (но не теплее, чем нужно людям)',
    }),
    stages: list(
      obj({
        id: oneOf(BUILD_WORK, { doc: 'Стадия' }),
        work: int({
          min: 1,
          max: 40000,
          unit: 'тиков',
          doc: 'Сколько труда (GDD §13.5; сутки — 400)',
        }),
        needs: nullable(
          obj({
            resource: ref('resources', { doc: 'Материал: его приносят на участок' }),
            count: int({ min: 1, max: 1000, unit: 'шт.', doc: 'Сколько его уходит' }),
          }),
          'без материалов',
        ),
      }),
      {
        min: BUILD_WORK.length,
        max: BUILD_WORK.length,
        doc: 'Стадии стройки по порядку: разметка, расчистка, каркас, покрытие (GDD §6.3)',
      },
    ),
  };
  return table(fields, {
    check: ({ stages }) =>
      stages.length === BUILD_WORK.length && stages.every((stage, i) => stage.id === BUILD_WORK[i])
        ? null
        : `стадии идут по порядку: ${BUILD_WORK.join(', ')}`,
  });
}
