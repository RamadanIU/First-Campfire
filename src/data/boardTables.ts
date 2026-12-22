/**
 * Schema of the board of needs (data/board.json, step 3.2, GDD §2.3): what the settlement may lack —
 * its name and look in the window «Нужды поселения», how much its work is worth and which activities
 * of the mind answer it. How a need is counted and where its work is done — src/sim/boardNeeds.ts.
 */
import { type Field, id, list, num, obj, oneOf, table, text } from './schema.ts';

/** `activities` — work of the mind (src/data/tables.ts `WORK_ACTIVITIES`); `sprite` — a reference to a picture. */
export function boardSchema<const A extends string>(
  activities: readonly A[],
  sprite: Field<string>,
) {
  return table(
    {
      id: id({ doc: 'Идентификатор нужды (её счёт — src/sim/boardNeeds.ts)' }),
      name: text({ maxLength: 40, doc: 'Название в окне «Нужды поселения»' }),
      short: text({
        maxLength: 40,
        doc: 'Коротко, для карточки жителя: «ради чего» — «дрова на зиму»',
      }),
      why: text({ maxLength: 120, doc: 'Почему это нужно — строка в окне' }),
      icon: sprite,
      unit: list(text({ maxLength: 20 }), {
        min: 3,
        max: 3,
        doc: 'В чём считается: «ветка, ветки, веток»',
      }),
      shows: oneOf(['stock', 'left'], {
        doc: 'Что показать в окне: stock — «есть 3 из 13», left — «осталось 3» (дела, которых не должно быть)',
      }),
      worth: obj(
        {
          least: num({ min: 0, max: 1, doc: 'когда не хватает чуть-чуть' }),
          most: num({ min: 0, max: 1, doc: 'когда нет совсем и просят все' }),
        },
        {
          doc: 'Полезность её работы для разума (рядом с едой — голод² и досугом — 0,15): между двумя числами, чем громче жалобы',
          check: ({ least, most }) => (least <= most ? null : 'least больше, чем most'),
        },
      ),
      work: list(
        obj({
          activity: oneOf(activities, { doc: 'Занятие разума' }),
          factor: num({
            min: 0,
            max: 3,
            unit: '×',
            doc: 'Полезность против других дел этой нужды',
          }),
        }),
        { min: 1, max: 8, doc: 'Какими занятиями её закрывают' },
      ),
    },
    {
      check: ({ work }) =>
        new Set(work.map((entry) => entry.activity)).size === work.length
          ? null
          : 'занятие в work повторяется',
    },
  );
}
