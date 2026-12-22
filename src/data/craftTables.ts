/**
 * Schemas of the tables of crafts (step 3.1, GDD §5.2, §7.4): what the settlement can do
 * (data/abilities.json), how things are made (data/recipes.json), what a thing carried by a
 * villager gives it (data/gear.json) and where raw materials come from (data/materials.json).
 *
 * A new thing is a record in resources.json, one in recipes.json and — if it is worn or used — one
 * in gear.json; code changes only for a new kind of use.
 */
import { bool, id, int, list, nullable, num, obj, oneOf, ref, table, text } from './schema.ts';

/** How one looks making the thing: the animation of the figure (src/art/people.ts). */
export const CRAFT_MOTIONS = ['knap', 'weave', 'whittle'] as const;
export type CraftMotion = (typeof CRAFT_MOTIONS)[number];

/** Where a thing is carried: in the hand (a tool), on the back (a basket) or on the shoulders. */
export const GEAR_SLOTS = ['hand', 'back', 'body'] as const;
export type GearSlot = (typeof GEAR_SLOTS)[number];

export const abilitiesSchema = table({
  id: id({ doc: 'Идентификатор умения' }),
  name: text({ maxLength: 40, doc: 'Название для игрока' }),
  hint: text({ maxLength: 80, doc: 'Что оно даёт' }),
  start: bool({
    doc: 'Знают ли его первые двое (эпоха 0). С этапа 4 остальные умения открывают (GDD §6)',
  }),
});

export const recipesSchema = table(
  {
    id: id({ doc: 'Идентификатор рецепта' }),
    product: ref('resources', { doc: 'Что получается (ресурс)' }),
    count: int({ min: 1, max: 100, unit: 'шт.', doc: 'Сколько получается за раз' }),
    needs: list(
      obj({
        resource: ref('resources', { doc: 'Сырьё (ресурс)' }),
        count: int({ min: 1, max: 100, unit: 'шт.', doc: 'Сколько его уходит' }),
      }),
      { min: 1, max: 8, doc: 'Что уходит в изделие: берут из мастерской, когда работа окончена' },
    ),
    work: int({
      min: 1,
      max: 4000,
      unit: 'тиков',
      doc: 'Сколько труда (для взрослого-новичка; умелый — быстрее, GDD §4.6)',
    }),
    tool: nullable(
      ref('resources', { doc: 'Какое орудие нужно иметь при себе (вещь из data/gear.json)' }),
      'голыми руками',
    ),
    ability: ref('abilities', { doc: 'Какое умение поселения нужно' }),
    motion: oneOf(CRAFT_MOTIONS, {
      names: { knap: 'бьёт камень', weave: 'плетёт', whittle: 'строгает' },
      doc: 'Как выглядит работа (анимация жителя)',
    }),
    first: text({
      maxLength: 40,
      doc: 'Первое такое изделие рода, для летописи — винительный падеж: «первое рубило»',
    }),
  },
  {
    check: ({ product, needs }) => {
      const resources = needs.map((need) => need.resource);
      if (new Set(resources).size !== resources.length) return 'сырьё в needs повторяется';
      return resources.includes(product) ? 'изделие не может быть своим же сырьём' : null;
    },
  },
);

export const materialsSchema = table({
  id: id({ doc: 'Сырьё: id ресурса из data/resources.json' }),
  from: list(ref('objects', { doc: 'Вид объекта карты' }), {
    min: 1,
    max: 16,
    doc: 'С каких объектов карты его берут, стоя рядом. Объект не убывает (ADR-047), если его не валят (felled)',
  }),
  ticks: int({ min: 1, max: 1000, unit: 'тиков', doc: 'Сколько тиков уходит на одну штуку' }),
  felled: nullable(
    obj({
      count: int({ min: 1, max: 100, unit: 'шт.', doc: 'Сколько штук выходит из одного' }),
      leaves: ref('objects', { doc: 'Что остаётся на его месте' }),
    }),
    'объект остаётся как был',
  ),
});

/** `activities` — of the mind (src/data/tables.ts `MIND_ACTIVITIES`), `talents` — `TALENT_IDS`. */
export function gearSchema<const A extends string, const T extends string>(
  activities: readonly A[],
  talents: readonly T[],
) {
  return table(
    {
      id: id({ doc: 'Вещь: id ресурса из data/resources.json' }),
      slot: oneOf(GEAR_SLOTS, {
        names: { hand: 'в руке', back: 'на спине', body: 'на плечах' },
        doc: 'Где её носят',
      }),
      carry: num({ min: 1, max: 10, unit: '×', doc: 'Во сколько раз больше с ней уносят' }),
      speed: num({
        min: 1,
        max: 10,
        unit: '×',
        doc: 'Во сколько раз быстрее с ней работа занятий activities',
      }),
      activities: list(oneOf(activities, { doc: 'Занятие разума' }), {
        doc: 'В каких занятиях она служит — и изнашивается: орудие — с каждой взятой штукой (охапкой), корзина — с каждой принесённой. Пусто — пока лишь носят',
      }),
      uses: int({
        min: 1,
        max: 100_000,
        unit: 'раз',
        doc: 'Сколько раз послужит, пока не сломается',
      }),
      talent: nullable(
        oneOf(talents, { doc: 'Кому она нужна: тем, у кого этот задаток не ниже least' }),
        'каждому взрослому',
      ),
      least: int({ min: 0, max: 10, doc: 'Наименьший задаток talent; 0 — если talent не задан' }),
      elders: bool({ doc: 'Нужна ли она и старикам' }),
    },
    {
      check: ({ talent, least }) =>
        (talent === null) === (least === 0) ? null : 'least задают вместе с talent',
    },
  );
}
