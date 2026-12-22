/**
 * Metrics of the world — what headless runs (`npm run sim`) count for every world, as totals and
 * per year. One line per metric; the kinds (gauge, count, sum, mean, max, min) are described in
 * ./stats.ts, how to read the results — in docs/ARCHITECTURE.md, «Прогоны без графики».
 *
 * A new system adds its metrics here, usually from its events:
 *
 *   count('deaths_cold', 'Умерли от холода', 'villager_died', (e) => e.cause === 'cold'),
 *   mean('food_trip', 'Поход за едой, тайлов', 'food_found', (e) => e.distance),
 *   gauge('population', 'Население', (world) => world.villagers.length),
 *
 * The id becomes a CSV column: keep ids stable, never reuse one for a different meaning.
 * The order here is the order of columns and of the console table.
 */
import { DATA } from '../data/index.ts';
import { BEAST_DEATHS } from '../data/tables.ts';
import { type Animals, type AnimalTally, countAnimals } from './animals.ts';
import { hasWorkFor } from './board.ts';
import { bedsOf, sleepersOf } from './building.ts';
import { calendarAt, type Season, TIME } from './calendar.ts';
import type { Cause } from './events.ts';
import { landYearsPerMouth, stageOf } from './family.ts';
import { countAll, inPile, inStore } from './items.ts';
import type { Activity } from './minds.ts';
import { moodOf } from './mood.ts';
import { ageOf, cameFromOutside } from './profile.ts';
import { skillOf } from './skills.ts';
import { count, gauge, type Metric, max, mean, min, share, sum } from './stats.ts';
import { hasTrait } from './traits.ts';
import type { Villager } from './villagers.ts';
import { countCover, trailToWater } from './wear.ts';

/** «весной», «летом», «осенью» — for the names of the metrics by season (berries have none in winter). */
const SEASON_IN: Record<Exclude<Season, 'winter'>, string> = {
  spring: 'весной',
  summer: 'летом',
  autumn: 'осенью',
};

/** «осенью», «зимой» — for the names of the metrics of the store by season. */
const SEASON_IN_ALL: Record<'autumn' | 'winter', string> = { autumn: 'осенью', winter: 'зимой' };

/** Bands of the age pyramid (step 2.11): id, name, from, to (years, inclusive). */
export const AGE_BANDS: readonly (readonly [string, string, number, number])[] = [
  ['age_0_4', '0–4', 0, 4],
  ['age_5_14', '5–14', 5, 14],
  ['age_15_29', '15–29', 15, 29],
  ['age_30_49', '30–49', 30, 49],
  ['age_50', '50+', 50, Number.POSITIVE_INFINITY],
];

/** The living villagers aged `from`…`to` (infants in arms too). */
function inAgeBand(
  world: { tick: number; villagers: { list: Villager[] } },
  from: number,
  to: number,
): number {
  let n = 0;
  for (const villager of world.villagers.list) {
    const age = ageOf(villager, world.tick);
    if (age >= from && age <= to) n++;
  }
  return n;
}

/** What has happened to all the species since the creation (step 3.7). */
function isBeast(reason: string): boolean {
  return (BEAST_DEATHS as readonly string[]).includes(reason);
}

function tallied(world: { animals: Animals }, what: keyof AnimalTally): number {
  return Object.values(world.animals.tally).reduce((sum, tally) => sum + tally[what], 0);
}

export const METRICS: readonly Metric[] = [
  count('events', 'Событий', 'any'),
  gauge('journal', 'Записей в журнале (на конец)', (world) => world.events.list.length),
  count('nights', 'Ночей', 'phase_started', (e) => e.phase === 'night'),
  // Fireflies — the night swarm (ADR-018); so far the only randomness in the world.
  count('swarms', 'Роёв светлячков', 'fireflies_rose'),
  sum('fireflies', 'Светлячков всего', 'fireflies_rose', (e) => e.count),
  mean('swarm_mean', 'Светлячков в рое: среднее', 'fireflies_rose', (e) => e.count),
  min('swarm_min', 'Светлячков в рое: меньше всего', 'fireflies_rose', (e) => e.count),
  max('swarm_max', 'Светлячков в рое: больше всего', 'fireflies_rose', (e) => e.count),
  // Villagers (step 1.3): so far they only walk.
  gauge('population', 'Жителей (на конец)', (world) => world.villagers.list.length),
  gauge('walked', 'Пройдено тайлов всеми жителями (на конец)', (world) =>
    Math.round(world.villagers.list.reduce((total, villager) => total + villager.walked, 0)),
  ),
  // Wild animals (step 3.7): how many live, how many were born, taken by people, came from the edge.
  gauge('deer', 'Оленей (на конец)', (world) => countAnimals(world, 'deer')),
  gauge('hares', 'Зайцев (на конец)', (world) => countAnimals(world, 'hare')),
  gauge('fish', 'Рыбы (на конец)', (world) => countAnimals(world, 'fish')),
  gauge('animals_born', 'Животных родилось с начала (на конец)', (world) => tallied(world, 'born')),
  gauge('animals_taken', 'Животных добыто с начала (на конец)', (world) => tallied(world, 'taken')),
  gauge('animals_came', 'Животных пришло с края земли (на конец)', (world) =>
    tallied(world, 'came'),
  ),
  count('animals_gone', 'Вид животных исчез из округи', 'animals_gone'),
  // Predators (step 3.9): how many live, what they ate, how they and people met.
  gauge('wolves', 'Волков (на конец)', (world) => countAnimals(world, 'wolf')),
  gauge('bears', 'Медведей (на конец)', (world) => countAnimals(world, 'bear')),
  gauge('animals_eaten', 'Животных съели хищники с начала (на конец)', (world) =>
    tallied(world, 'eaten'),
  ),
  count('beast_visits', 'Волчья стая выходила к стоянке', 'beasts_came', (e) => e.villager === 0),
  count(
    'beast_visits_dark',
    '… и костёр не горел',
    'beasts_came',
    (e) => e.villager === 0 && !e.lit,
  ),
  count('beasts_met', 'Встречи с медведем в лесу', 'beasts_came', (e) => e.villager !== 0),
  count('mauled', 'Ранены зверем', 'villager_mauled', (e) => !e.again),
  count('beasts_driven', 'Отогнали зверя', 'beast_struck', (e) => !e.killed),
  count('beasts_killed', 'Убили зверя', 'beast_struck', (e) => e.killed),
  count('deaths_beast', 'Погибли от зверя', 'villager_died', (e) => isBeast(e.reason)),
  // Trodden ground (step 3.6): what covers it, whether a trail joins the camp and the water.
  gauge('trampled', 'Примятой травы (на конец), тайлов', (world) =>
    countCover(world.map, 'trampled'),
  ),
  gauge('trails', 'Тропинок (на конец), тайлов', (world) => countCover(world.map, 'trail')),
  gauge('roads', 'Грунтовых дорог (на конец), тайлов', (world) => countCover(world.map, 'road')),
  gauge('trail_to_water', 'Тропа от стоянки к воде (на конец): 1 — есть', (world) =>
    trailToWater(world) ? 1 : 0,
  ),
  // Needs (step 1.4): hunger and thirst, deaths by cause (GDD §15.2).
  count('deaths', 'Умерли', 'villager_died'),
  count('deaths_hunger', 'Умерли от голода', 'villager_died', (e) => e.reason === 'hunger'),
  count('deaths_thirst', 'Умерли от жажды', 'villager_died', (e) => e.reason === 'thirst'),
  count(
    'deaths_mind',
    'Умерли при доступной еде и воде (ошибка ИИ)',
    'villager_died',
    // Of cold (step 1.10) — a mistake only if warmth was in reach too; childbirth (step 2.3) is
    // no need's.
    (e) =>
      e.reason !== 'childbirth' &&
      e.reason !== 'childhood' &&
      e.reason !== 'old_age' &&
      !isBeast(e.reason) &&
      e.foodReachable &&
      e.waterReachable &&
      (e.reason !== 'cold' || e.warmReachable),
  ),
  min('first_death_day', 'Первая смерть, день', 'villager_died', (e) => dayOf(e.tick)),
  // Step 2.1: health fell below `life.nearDeathHealth` — remembered by the villager.
  count('near_deaths', 'Чуть не умерли, раз', 'villager_nearly_died'),
  count('starving', 'Сытость падала до нуля, раз', 'need_ran_out', (e) => e.need === 'food'),
  count('thirsting', 'Жажда падала до нуля, раз', 'need_ran_out', (e) => e.need === 'water'),
  // Sleep (step 1.5): a need at zero fells a villager — a faint.
  count('sleepless', 'Сон падал до нуля, раз', 'need_ran_out', (e) => e.need === 'sleep'),
  count('fainted', 'Обмороков от недосыпа', 'villager_fainted'),
  gauge('berries_left', 'Ягод на кустах (на конец), рационов', (world) =>
    world.objects.list.reduce(
      (total, object) => total + (object.def === 'berry_bush' ? object.stock : 0),
      0,
    ),
  ),
  // Items (step 1.7): branches fall under trees, the villagers carry them to the pile.
  gauge('branches_made', 'Упало веток всего (на конец)', (world) => world.items.made),
  gauge('branches_pile', 'Веток в куче у стоянки (на конец)', (world) => inPile(world, 'branches')),
  gauge('branches_loose', 'Стопок веток на земле вне кучи (на конец)', (world) =>
    world.items.list.reduce((n, item) => n + (item.place === 'ground' ? 1 : 0), 0),
  ),
  gauge('items_lost', 'Предметов потеряно или лишних (ошибка, на конец)', (world) =>
    Math.abs(
      Object.values(countAll(world)).reduce((total, n) => total + n, 0) +
        world.items.burned +
        world.items.rotted +
        world.items.eaten +
        world.items.spoiled +
        world.items.used +
        world.items.worn -
        world.items.made -
        world.items.picked -
        world.items.gathered -
        world.items.crafted,
    ),
  ),
  // Crafts (step 3.1): things made and worn out, who has a basket and a tool.
  gauge('things_made', 'Сделано вещей (на конец)', (world) => world.items.crafted),
  count('things_worn', 'Вещей износилось', 'gear_worn'),
  gauge('fitted', 'У всех взрослых корзина и орудие: доля, % (на конец)', (world) => {
    const grown = world.villagers.list.filter((villager) => isGrown(world, villager));
    const fitted = grown.filter(
      (villager) => hasSlot(villager, 'back') && hasSlot(villager, 'hand'),
    );
    return grown.length === 0 ? 0 : Math.round((100 * fitted.length) / grown.length);
  }),
  // The board of needs (step 3.2): is anyone idle while there is work, do they crowd at one task.
  share(
    'idle_needed',
    'Доля дневного времени взрослых: без дела, хотя на доске есть посильная работа',
    (v, world) => v.plan.activity === 'rest' && hasWorkFor(world, v),
    (v, world) => isGrown(world, v) && isWorkday(world.tick),
  ),
  share(
    'time_work_day',
    'Доля дневного времени взрослых: работа',
    (v) => timeOf(v) === 'work',
    (v, world) => isGrown(world, v) && isWorkday(world.tick),
  ),
  share(
    'task_same',
    'Доля времени за делами: двое за одной и той же вещью (толпа) — должно быть 0',
    (v, world) => sharesTarget(world, v),
    (v) => v.task !== null,
  ),
  gauge('tasks_done', 'Дел с доски сделано с начала (на конец)', (world) =>
    sumOf(world.board.done),
  ),
  gauge('tasks_dropped', 'Дел с доски брошено с начала (на конец)', (world) =>
    sumOf(world.board.dropped),
  ),
  // Building (step 3.3): roofs over the head, how long one takes, who sleeps under them.
  count('buildings', 'Построено: навесов и шалашей', 'building_finished'),
  mean(
    'building_days',
    'Стройка от замысла до крыши, суток: среднее',
    'building_finished',
    (e) => e.days,
  ),
  mean(
    'builders',
    'Строило вместе, человек: среднее',
    'building_finished',
    (e) => e.builders.length,
  ),
  gauge('homeless', 'Без места под крышей (на конец), человек', (world) =>
    Math.max(0, sleepersOf(world) - bedsOf(world)),
  ),
  gauge('no_place', 'Негде строить у костра (на конец): 1 — да', (world) =>
    world.buildings.noPlace ? 1 : 0,
  ),
  share(
    'sleep_roof',
    'Доля сна под крышей',
    (v) => v.inside !== null,
    (v) => v.action.kind === 'sleep',
  ),
  // The campfire (step 1.9): lit from the pile, fed, goes out without wood.
  min('fire_first_day', 'Первый костёр, день', 'fire_lit', (e) => (e.first ? dayOf(e.tick) : null)),
  count('fires_lit', 'Костёр разведён, раз', 'fire_lit'),
  count('fires_out', 'Костёр погас, раз', 'fire_out'),
  gauge('fire_burning', 'Костёр горит (на конец): 1 — да', (world) => (world.fire.lit ? 1 : 0)),
  gauge('wood_burned', 'Сожжено веток (на конец)', (world) => world.items.burned),
  gauge('wood_rotted', 'Сгнило веток на земле (на конец)', (world) => world.items.rotted),
  // Warmth, seasons, weather (step 1.10): winter is cold, rain soaks the fire.
  // Step 2.3: the first pair — both who came at the creation (children do not count).
  gauge('pair_alive', 'Пара жива (на конец года): 1 — да', (world) =>
    world.villagers.list.filter((villager) => cameFromOutside(villager)).length >= 2 ? 1 : 0,
  ),
  count('deaths_cold', 'Умерли от холода', 'villager_died', (e) => e.reason === 'cold'),
  count('freezing', 'Тепло падало до нуля, раз', 'need_ran_out', (e) => e.need === 'warmth'),
  count('fires_rained_out', 'Костёр залило дождём, раз', 'fire_out', (e) =>
    isRule(e.cause, 'rain'),
  ),
  count('rains', 'Дождей', 'weather_changed', (e) => e.to === 'rain'),
  count('snows', 'Снегопадов', 'weather_changed', (e) => e.to === 'snow'),
  gauge('forage_left', 'Орехов и кореньев (на конец), рационов', (world) =>
    world.objects.list.reduce(
      (total, object) =>
        total + (object.def === 'hazel' || object.def === 'roots' ? object.stock : 0),
      0,
    ),
  ),
  // The yearly crop (step 1.11): bushes bear once a year, the near ones are picked bare first.
  count('food_visits', 'Подходов к еде (куст, лещина, коренья)', 'food_found', (e) => !e.stored),
  mean('food_trip', 'Поход за едой: от стоянки до еды, тайлов', 'food_found', (e) =>
    e.stored ? null : e.distance,
  ),
  // Berries ripen in spring: the near bushes are picked bare first, by autumn one goes farther.
  ...(['spring', 'summer', 'autumn'] as const).map((season) =>
    mean(
      `berry_trip_${season}`,
      `Поход за ягодами ${SEASON_IN[season]}: от стоянки, тайлов`,
      'food_found',
      (e) =>
        e.food === 'berries' && !e.stored && calendarAt(e.tick).season === season
          ? e.distance
          : null,
    ),
  ),
  mean('forage_trip', 'Поход за орехами и кореньями: от стоянки, тайлов', 'food_found', (e) =>
    e.food === 'berries' || e.stored ? null : e.distance,
  ),
  // Memory, scouting, the store (step 1.11b): one knows only the land one saw.
  gauge('explored', 'Разведано земли (на конец), доля клеток у самого знающего', (world) =>
    world.villagers.list.reduce(
      (most, villager) =>
        Math.max(
          most,
          Math.round(
            (villager.seen.reduce((n, cell) => n + cell, 0) / Math.max(1, villager.seen.length)) *
              100,
          ) / 100,
        ),
      0,
    ),
  ),
  sum('stored', 'Отнесено еды в запас, горстей', 'food_stored', (e) => e.count),
  ...(['autumn', 'winter'] as const).map((season) =>
    sum(
      `stored_${season}`,
      `Отнесено в запас ${SEASON_IN_ALL[season]}, горстей`,
      'food_stored',
      (e) => (calendarAt(e.tick).season === season ? e.count : null),
    ),
  ),
  count('store_meals', 'Ели из запаса, раз', 'food_found', (e) => e.stored),
  count(
    'store_meals_winter',
    'Ели из запаса зимой, раз',
    'food_found',
    (e) => e.stored && calendarAt(e.tick).season === 'winter',
  ),
  gauge('store_eaten', 'Съедено из запаса (на конец), горстей', (world) => world.items.eaten),
  gauge('store_spoiled', 'Испортилось еды (на конец), горстей', (world) => world.items.spoiled),
  gauge('store_left', 'Еды в запасе (на конец), горстей', (world) => inStore(world)),
  // Step 1.13: where the villagers' time goes, against the day of GDD §13.1 (`life.dayPercent`:
  // work 55 %, sleep 30 %, food and leisure 15 %).
  share('time_work', 'Доля времени: работа', (v) => timeOf(v) === 'work'),
  share('time_sleep', 'Доля времени: сон', (v) => timeOf(v) === 'sleep'),
  share('time_leisure', 'Доля времени: еда и досуг', (v) => timeOf(v) === 'leisure'),
  share('time_meals', 'Доля времени: из неё еда и питьё (с дорогой)', (v) =>
    MEALS.has(v.plan.activity),
  ),
  // Step 2.2: company and leisure, relations of acquaintances.
  share(
    'time_talk',
    'Доля времени: из неё разговоры (с дорогой)',
    (v) => v.plan.activity === 'talk',
  ),
  share('time_roam', 'Доля времени: из неё прогулки', (v) => v.plan.activity === 'roam'),
  count('talks', 'Разговоров', 'villagers_talked'),
  count('talks_seated', 'Из них у костра', 'villagers_talked', (e) => e.seated),
  count('lonely', 'Общение падало до нуля, раз', 'need_ran_out', (e) => e.need === 'social'),
  count('bored', 'Досуг падал до нуля, раз', 'need_ran_out', (e) => e.need === 'leisure'),
  gauge('relation_mean', 'Отношения знакомых (на конец), среднее', (world) =>
    world.relations.length === 0
      ? 0
      : Math.round(
          world.relations.reduce((total, relation) => total + relation.value, 0) /
            world.relations.length,
        ),
  ),
  gauge('relation_min', 'Отношения знакомых (на конец), меньшее', (world) =>
    world.relations.length === 0
      ? 0
      : Math.round(Math.min(...world.relations.map((relation) => relation.value))),
  ),
  // Step 2.3: the family — unions, conceptions, births, death in childbirth, infants in arms.
  count('unions', 'Союзов (стали жить вместе)', 'villagers_united'),
  min('union_year', 'Первый союз, год', 'villagers_united', (e) => yearOf(e.tick)),
  count('conceptions', 'Зачатий', 'villager_conceived'),
  mean(
    'conception_chance',
    'Шанс зачатия за сезон (при удаче), среднее',
    'villager_conceived',
    (e) => e.chance,
  ),
  count('births', 'Родилось детей', 'villager_born'),
  count('twins', 'Из них близнецов', 'villager_born', (e) => e.twin),
  count(
    'gifted',
    'Из них одарённых (мутация задатка вверх)',
    'villager_born',
    (e) => e.gifted.length > 0,
  ),
  min('first_birth_year', 'Первый ребёнок, год', 'villager_born', (e) => yearOf(e.tick)),
  count('deaths_childbirth', 'Умерли в родах', 'villager_died', (e) => e.reason === 'childbirth'),
  gauge('children', 'Детей (рождённых в мире) живо (на конец)', (world) =>
    world.villagers.list.reduce((n, villager) => n + (villager.mother === null ? 0 : 1), 0),
  ),
  gauge('infants', 'Из них на руках (на конец)', (world) =>
    world.villagers.list.reduce(
      (n, villager) => n + (villager.action.kind === 'carried' ? 1 : 0),
      0,
    ),
  ),
  // Step 2.4: growing up, childhood mortality, child play.
  count(
    'deaths_childhood',
    'Умерли в детстве (до 5 лет)',
    'villager_died',
    (e) => e.reason === 'childhood',
  ),
  gauge('children_young', 'Детей 3–7 лет (на конец)', (world) =>
    world.villagers.list.reduce((n, v) => n + (stageOf(v, world.tick) === 'child' ? 1 : 0), 0),
  ),
  gauge('teens', 'Подростков 8–14 лет (на конец)', (world) =>
    world.villagers.list.reduce((n, v) => n + (stageOf(v, world.tick) === 'teen' ? 1 : 0), 0),
  ),
  gauge('elders', 'Стариков 50+ лет (на конец)', (world) =>
    world.villagers.list.reduce((n, v) => n + (stageOf(v, world.tick) === 'elder' ? 1 : 0), 0),
  ),
  share('time_play', 'Доля времени: из неё игры детей', (v) => v.plan.activity === 'play'),
  // Step 2.6: traits of character — work of the hard-working and of the lazy, quarrels, traits formed.
  share(
    'time_work_hardworking',
    'Доля времени: работа у трудолюбивых',
    (v) => timeOf(v) === 'work',
    (v) => hasTrait(v, 'hardworking'),
  ),
  share(
    'time_work_lazy',
    'Доля времени: работа у ленивых',
    (v) => timeOf(v) === 'work',
    (v) => hasTrait(v, 'lazy'),
  ),
  share(
    'time_work_plain',
    'Доля времени: работа у остальных',
    (v) => timeOf(v) === 'work',
    (v) => !hasTrait(v, 'hardworking') && !hasTrait(v, 'lazy'),
  ),
  share(
    'time_talk_sociable',
    'Доля времени: разговоры у общительных',
    (v) => v.plan.activity === 'talk',
    (v) => hasTrait(v, 'sociable'),
  ),
  share(
    'time_talk_reserved',
    'Доля времени: разговоры у замкнутых',
    (v) => v.plan.activity === 'talk',
    (v) => hasTrait(v, 'reserved'),
  ),
  count('quarrels', 'Ссор', 'villagers_talked', (e) => e.quarrel),
  count('traits_formed', 'Черт сложилось в детстве и при взрослении', 'trait_formed'),
  count(
    'traits_childhood',
    'Из них от голода или сиротства',
    'trait_formed',
    (e) => e.origin === 'hunger' || e.origin === 'orphan',
  ),
  // Step 2.7: skills (foraging — the only one practised so far) and the mood.
  gauge('foraging_adults', 'Собирательство у взрослых (на конец), среднее', (world) =>
    tenths(
      averageOf(
        world.villagers.list.filter((v) => isGrown(world, v)),
        foragingOf,
      ),
    ),
  ),
  gauge('foraging_best', 'Собирательство: лучший (на конец)', (world) =>
    tenths(Math.max(0, ...world.villagers.list.map(foragingOf))),
  ),
  count('skill_adept', 'Стали умельцами', 'skill_level', (e) => e.level === 'adept'),
  count(
    'skill_master',
    'Стали мастерами и легендами',
    'skill_level',
    (e) => e.level === 'master' || e.level === 'legend',
  ),
  gauge('mood', 'Настроение (на конец), среднее', (world) =>
    tenths(averageOf(world.villagers.list, (v) => moodOf(v, world.tick).value)),
  ),
  // Step 2.8: old age, the age at death (GDD §4.3: epoch 0 — about 35 years), burials, graves.
  count('deaths_old_age', 'Умерли от старости', 'villager_died', (e) => e.reason === 'old_age'),
  mean('death_age', 'Возраст смерти, лет: среднее', 'villager_died', (e) => e.age),
  mean('death_age_adult', 'Возраст смерти взрослых (15+), лет: среднее', 'villager_died', (e) =>
    e.age >= 15 ? e.age : null,
  ),
  mean('death_age_old', 'Возраст смерти от старости, лет: среднее', 'villager_died', (e) =>
    e.reason === 'old_age' ? e.age : null,
  ),
  max('death_age_max', 'Возраст смерти: самый старый, лет', 'villager_died', (e) => e.age),
  gauge('oldest', 'Самый старый из живых (на конец), лет', (world) =>
    Math.max(0, ...world.villagers.list.map((v) => ageOf(v, world.tick))),
  ),
  count('burials', 'Погребений', 'villager_buried'),
  mean(
    'burial_wait',
    'От смерти до погребения, суток: среднее',
    'villager_buried',
    (e) => e.waited,
  ),
  max(
    'burial_wait_max',
    'От смерти до погребения, суток: дольше всего',
    'villager_buried',
    (e) => e.waited,
  ),
  mean(
    'mourners',
    'Провожающих на погребении: среднее',
    'villager_buried',
    (e) => e.mourners.length,
  ),
  count('grave_visits', 'Приходили к могилам, раз', 'grave_visited'),
  gauge(
    'unburied',
    'Тел не погребено (на конец)',
    (world) => world.dead.list.filter((dead) => dead.rest.kind !== 'buried').length,
  ),
  // Step 2.9: wanderers, kinship and the ban on marrying kin (GDD §2.5, §4.4).
  count('wanderer_groups', 'Странники: приходили, раз', 'wanderers_seen'),
  sum('wanderers', 'Странники: пришло людей', 'wanderers_seen', (e) => e.villagers.length),
  min('wanderers_year', 'Странники: впервые, год', 'wanderers_seen', (e) => yearOf(e.tick)),
  count('wanderers_welcomed', 'Странников приняли у костра', 'villager_arrived', (e) => e.tick > 0),
  gauge(
    'wanderers_alive',
    'Пришлых среди живых (на конец)',
    (world) => world.villagers.list.filter((v) => v.came !== null && v.came > 0).length,
  ),
  gauge(
    'wanderers_coming',
    'Странники ещё в пути (на конец)',
    (world) => world.wanderers.coming.length,
  ),
  count('unions_kin', 'Союзы родни (родство больше 0)', 'villagers_united', (e) => e.kinship > 0),
  count(
    'unions_banned',
    'Союзы, нарушившие запрет (3-е поколение и позже, ближе троюродных) — должно быть 0',
    'villagers_united',
    (e) =>
      e.generation >= DATA.balance.kinship.banGeneration &&
      e.kinship > DATA.balance.kinship.banAbove,
  ),
  count(
    'unions_late',
    'Союзы с 3-го поколения',
    'villagers_united',
    (e) => e.generation >= DATA.balance.kinship.banGeneration,
  ),
  count(
    'unions_late_kin',
    'Из них с дальней роднёй (троюродные и дальше)',
    'villagers_united',
    (e) => e.generation >= DATA.balance.kinship.banGeneration && e.kinship > 0,
  ),
  count('births_kin', 'Детей у родни', 'villager_born', (e) => e.kinship > 0),
  count('births_frail', 'Из них слабых здоровьем', 'villager_born', (e) => e.frail),
  gauge('generation_max', 'Самое позднее поколение среди живых (на конец)', (world) =>
    Math.max(0, ...world.villagers.list.map((v) => v.generation)),
  ),
  // Step 2.11: the demography of a hundred years (GDD §15.2) — is the family alive, the pyramid of
  // ages at the end (of a year, of the run; a dead world counts 0 for the rest of its years).
  gauge('alive', 'Род жив (1 — да, 0 — вымер; среднее — доля живых родов)', (world) =>
    world.villagers.list.length > 0 ? 1 : 0,
  ),
  ...AGE_BANDS.map(([id, name, from, to]) =>
    gauge(id, `Возраст ${name} (на конец)`, (world) => inAgeBand(world, from, to)),
  ),
  gauge('land_years', 'Урожай земли на рот, лет (на конец; регулятор рождаемости 2.11)', (world) =>
    tenths(Math.min(99, landYearsPerMouth(world))),
  ),
];

/** A number to a tenth. */
function tenths(value: number): number {
  return Math.round(value * 10) / 10;
}

/** The mean of `read` over the villagers; 0 — none. */
function averageOf(villagers: readonly Villager[], read: (villager: Villager) => number): number {
  if (villagers.length === 0) return 0;
  return villagers.reduce((total, villager) => total + read(villager), 0) / villagers.length;
}

/** Is it the time of work: from dawn till dusk? */
function isWorkday(tick: number): boolean {
  const { phase } = calendarAt(tick);
  return phase === 'dawn' || phase === 'day';
}

/** Does another one with a task go for the very thing `villager` goes for (step 3.2)? */
function sharesTarget(world: { villagers: { list: Villager[] } }, villager: Villager): boolean {
  const of = (one: Villager) =>
    one.task !== null && one.action.kind === 'walk' && one.action.source?.kind === 'item'
      ? one.action.source.item
      : 0;
  const mine = of(villager);
  return mine !== 0 && world.villagers.list.some((one) => one !== villager && of(one) === mine);
}

function sumOf(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

/** Has it a thing of its own of this kind (step 3.1): `back` — a basket, `hand` — a tool? */
function hasSlot(villager: Villager, slot: 'back' | 'hand'): boolean {
  return villager.gear.some((thing) => DATA.gear.get(thing.resource).slot === slot);
}

function foragingOf(villager: Villager): number {
  return skillOf(villager, 'foraging');
}

function isGrown(world: { tick: number }, villager: Villager): boolean {
  const stage = stageOf(villager, world.tick);
  return stage === 'adult' || stage === 'elder';
}

/** Work — what the villager does for the camp: wood, the fire, food for the store, scouting, burying the dead (2.8), raw materials and things (3.1), building (3.3). */
const WORK: ReadonlySet<Activity> = new Set([
  'haul',
  'kindle',
  'stoke',
  'store',
  'scout',
  'bury',
  'supply',
  'craft',
  'equip',
  'timber',
  'build',
]);
/** Meals — eating and drinking, the way to the food or water included. */
const MEALS: ReadonlySet<Activity> = new Set(['eat', 'drink']);

/**
 * What a tick of the villager's time goes to, by the day of GDD §13.1: asleep (or fainted) —
 * sleep; at work; everything else (meals, rest, strolls, sitting and warming by the fire, the
 * way to bed) — food and leisure.
 */
export function timeOf(villager: Villager): 'work' | 'sleep' | 'leisure' {
  if (villager.action.kind === 'sleep') return 'sleep';
  return WORK.has(villager.plan.activity) ? 'work' : 'leisure';
}

/** Is the cause of an event this rule of the world? */
function isRule(cause: Cause, rule: string): boolean {
  return cause.kind === 'rule' && cause.rule === rule;
}

/** Year of the world a tick falls in, from 1. */
function yearOf(tick: number): number {
  return calendarAt(tick).year;
}

/** Day of the world's life a tick falls on, from 1. */
function dayOf(tick: number): number {
  return Math.floor(tick / TIME.ticksPerDay) + 1;
}
