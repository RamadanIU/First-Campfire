/**
 * The game's data tables: what each file in data/ must contain, and `loadTables` that reads and
 * checks them all (docs/ARCHITECTURE.md, «Таблицы данных»).
 *
 *   data/balance.json    numbers of time, life, needs and choice (GDD §2.1, §2.3, §4.2, §13)
 *   data/resources.json  resources: food, materials, products (GDD §5.1, §5.2)
 *   data/terrain.json    types of ground: can one walk there, how fast (GDD §13.1, §6.1)
 *   data/covers.json     covers of trodden ground by wear: grass, a trail, a road (step 3.6, GDD §6.1)
 *   data/objects.json    objects of the map: trees, bushes, boulders, flowers (GDD §2.2, §3.3)
 *   data/names.json      syllables of names, a set per culture (step 2.1, GDD §8.6)
 *   data/looks.json      variants of the visible genes: skin, hair, eyes, height, build (step 2.5)
 *   data/heredity.json   rare marks and heritable features (step 2.5, GDD §4.4)
 *   data/traits.json     traits of character (step 2.6, GDD §4.5)
 *   data/skills.json     skills (step 2.7, GDD §4.6)
 *   data/abilities.json, recipes.json, gear.json, materials.json — crafts (step 3.1, ./craftTables.ts)
 *   data/chronicle.json  kinds of entries of the chronicle: level, template (step 2.10, GDD §11.4)
 *
 *   data/animals.json    wild animals (step 3.7, GDD §3.2, §3.3)
 *   data/buildings.json  what is built, by stages (step 3.3, GDD §6.3, ./buildTables.ts)
 *
 * A new table: a schema here, an entry in TABLES, an import in ./index.ts. A new record of an
 * existing table needs no code at all.
 */
import { boardSchema } from './boardTables.ts';
import { buildingsSchema } from './buildTables.ts';
import { abilitiesSchema, gearSchema, materialsSchema, recipesSchema } from './craftTables.ts';
import {
  bool,
  DataError,
  deepFreeze,
  type ExternalRef,
  external,
  type Infer,
  id,
  int,
  list,
  nullable,
  num,
  obj,
  oneOf,
  readTables,
  ref,
  type TableSchema,
  table,
  text,
} from './schema.ts';

/** Phases of a day, in order; a day starts with dawn (ADR-010). */
export const DAY_PHASES = ['dawn', 'day', 'dusk', 'night'] as const;
export type DayPhase = (typeof DAY_PHASES)[number];

/**
 * Kinds of weather (step 1.10, GDD §3.2), in order: clear, cloudy, rain, snow. Mechanics, not
 * balance: the chances and the cold of each live in data/balance.json (`weather`).
 */
export const WEATHER_KINDS = ['clear', 'cloudy', 'rain', 'snow'] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

/** Seasons by id (the list of src/sim/calendar.ts, which data cannot import). */
const SEASON_IDS = ['spring', 'summer', 'autumn', 'winter'] as const;
const SEASON_NAMES = { spring: 'весна', summer: 'лето', autumn: 'осень', winter: 'зима' } as const;

/** Kinds of things the tables refer to outside src/data (checked by tests and the scene `data`). */
export const EXTERNAL_KINDS = {
  /** A sprite of src/art/sprites/ by name. */
  sprite: 'sprite',
  /** A look of the ground — an id of TERRAIN_LOOKS in src/art/terrain.ts. */
  terrainLook: 'terrain_look',
  /** A look of trodden ground — an id of COVER_LOOKS in src/art/trails.ts (step 3.6). */
  coverLook: 'cover_look',
  /** A ramp of the palette (src/art/palette.ts) by name: a colour a person is recoloured to. */
  ramp: 'ramp',
} as const;

function sum(values: Readonly<Record<string, number>>): number {
  return Object.values(values).reduce((total, value) => total + value, 0);
}

function sharesOf100(what: string) {
  return (shares: Readonly<Record<string, number>>) => {
    const total = sum(shares);
    return total === 100 ? null : `${what} в сумме дают ${total} %, а нужно ровно 100 %`;
  };
}

const percent = (doc: string) => int({ min: 0, max: 100, unit: '%', doc });
const share = (doc: string) => int({ min: 1, max: 100, unit: '%', doc });

/** A need of GDD §4.2: how fast it falls, how soon its absence kills. */
function need(doc: string, death: string) {
  return obj(
    {
      emptyDays: num({ min: 0.1, max: 100, unit: 'сут', doc: 'от 100 до 0 за' }),
      deathDays: num({
        min: 0.1,
        max: 100,
        unit: 'сут',
        doc: `на нуле здоровье от 100 до 0 (смерть — ${death}) за`,
      }),
    },
    { doc },
  );
}

/** A number per phase of the day: dawn, day, dusk, night. */
function phases(doc: string, unit: string, min: number, max: number) {
  const value = (phase: string) => num({ min, max, ...(unit ? { unit } : {}), doc: phase });
  return obj(
    { dawn: value('рассвет'), day: value('день'), dusk: value('закат'), night: value('ночь') },
    { doc },
  );
}

/** A number for each season of the year (GDD §3.2: spring, summer, autumn, winter). */
function seasons(doc: string, unit: string, min: number, max: number) {
  const value = (season: string) => num({ min, max, ...(unit ? { unit } : {}), doc: season });
  return obj(
    {
      spring: value('весна'),
      summer: value('лето'),
      autumn: value('осень'),
      winter: value('зима'),
    },
    { doc },
  );
}

/** A number for each kind of weather (step 1.10): clear, cloudy, rain, snow. */
function weathers(doc: string, unit: string, min: number, max: number) {
  const value = (kind: string) => num({ min, max, ...(unit ? { unit } : {}), doc: kind });
  return obj(
    {
      clear: value('ясно'),
      cloudy: value('облачно'),
      rain: value('дождь'),
      snow: value('снег'),
    },
    { doc },
  );
}

/** «From … to …» counts: the generator picks a number in between. */
function range(doc: string, min: number, max: number) {
  return obj(
    {
      min: int({ min, max, unit: 'шт.', doc: 'от' }),
      max: int({ min, max, unit: 'шт.', doc: 'до' }),
    },
    {
      doc,
      check: (value) =>
        value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
    },
  );
}

/** A share that falls with the years of old age (step 2.8): from `start` at 50, by `perYear`, to `min`. */
function decline(doc: string) {
  return obj(
    {
      start: num({ min: 0.1, max: 1, unit: '×', doc: 'в 50 лет' }),
      perYear: num({ min: 0, max: 0.5, unit: '×', doc: 'меньше на столько с каждым годом' }),
      min: num({ min: 0.05, max: 1, unit: '×', doc: 'но не меньше' }),
    },
    {
      doc,
      check: (value) =>
        value.min <= value.start
          ? null
          : `«не меньше» (${value.min}) больше, чем в 50 лет (${value.start})`,
    },
  );
}

/** A memory that colours the mood (step 2.7, GDD §4.2): how much and for how long. */
function moodMemory(doc: string) {
  return obj(
    {
      points: int({ min: -100, max: 100, unit: 'ед.', doc: 'прибавляет к настроению' }),
      days: num({ min: 0, max: 1000, unit: 'сут', doc: 'столько суток' }),
    },
    { doc },
  );
}

// ── balance.json ───────────────────────────────────────────────────────────────────────────

const balanceSchema = obj({
  time: obj(
    {
      ticksPerSecond: int({
        min: 1,
        max: 100,
        unit: 'тиков/с',
        doc: 'Тиков симуляции в секунду на скорости ×1 (тик — 0,1 с)',
      }),
      ticksPerDay: int({
        min: 100,
        max: 100_000,
        unit: 'тиков',
        doc: 'Длина игровых суток: 400 тиков — 40 секунд на ×1',
      }),
      daysPerSeason: int({
        min: 1,
        max: 30,
        unit: 'сут',
        doc: 'Длина сезона; в году четыре сезона — весна, лето, осень, зима',
      }),
      phasePercent: obj(
        {
          dawn: share('Рассвет'),
          day: share('День'),
          dusk: share('Закат'),
          night: share('Ночь'),
        } satisfies Record<DayPhase, unknown>,
        {
          doc: 'Доли фаз суток; сутки начинаются с рассвета',
          check: sharesOf100('Доли фаз суток'),
        },
      ),
    },
    { doc: 'Время (GDD §2.1, §13.1)' },
  ),
  movement: obj(
    {
      walkTicksPerTile: int({
        min: 1,
        max: 100,
        unit: 'тиков',
        doc: 'За сколько тиков взрослый проходит тайл травы; на другой земле — делится на её скорость (terrain.json)',
      }),
      pathSearchTiles: int({
        min: 64,
        max: 1_048_576,
        unit: 'тайлов',
        doc: 'Поиск пути осматривает не больше стольких тайлов: дальняя или недостижимая цель не вешает игру (GDD §2.4)',
      }),
      hungryPoints: num({
        min: 0,
        max: 100,
        unit: 'пунктов',
        doc: 'Ниже стольких пунктов сытости житель бредёт, держась за живот (GDD, столп 2; шаг 1.12)',
      }),
      hungrySpeed: num({
        min: 0.1,
        max: 1,
        unit: '×',
        doc: 'Голодный идёт медленнее: скорость умножается на это',
      }),
      detourFactor: num({
        min: 1,
        max: 10,
        unit: '×',
        doc: 'Обход людей длиннее прямой дороги больше чем во столько раз (плюс запас `detourSlack`) — не обход, а блуждание: житель идёт напрямик, обходя только стоящих, сидящих и спящих, а идущих ждёт (шаг 2.11)',
      }),
      detourSlack: num({
        min: 0,
        max: 64,
        unit: 'тайлов',
        doc: 'Запас к `detourFactor`: обход на столько тайлов длиннее прямой дороги — ещё обход (шаг 2.11)',
      }),
    },
    { doc: 'Движение (GDD §13.1)' },
  ),
  life: obj(
    {
      dayPercent: obj(
        {
          work: share('Работа'),
          sleep: share('Сон'),
          leisure: share('Еда и досуг'),
        },
        {
          doc: 'Распорядок суток взрослого',
          check: sharesOf100('Доли распорядка суток'),
        },
      ),
      childAge: int({
        min: 1,
        max: 10,
        unit: 'лет',
        doc: 'Ребёнок (GDD §4.3: 3–7 лет) — с этого возраста ходит сам',
      }),
      teenAge: int({
        min: 4,
        max: 14,
        unit: 'лет',
        doc: 'Подросток (GDD §4.3: 8–14 лет) — помогает взрослым',
      }),
      adultAge: int({ min: 10, max: 30, unit: 'лет', doc: 'Совершеннолетие' }),
      elderAge: int({ min: 35, max: 90, unit: 'лет', doc: 'Старость (GDD §4.3: 50+ лет)' }),
      rations: obj(
        {
          child: num({
            min: 0.1,
            max: 2,
            unit: 'доли',
            doc: 'Ребёнок (3–7 лет): половина взрослого',
          }),
          teen: num({ min: 0.1, max: 2, unit: 'доли', doc: 'Подросток (8–14 лет): три четверти' }),
          adult: num({
            min: 0.1,
            max: 2,
            unit: 'доли',
            doc: 'Взрослый (15–49 лет): полный рацион',
          }),
          elder: num({ min: 0.1, max: 2, unit: 'доли', doc: 'Старик (50+ лет): три четверти' }),
        },
        { doc: 'Рацион по возрасту (GDD §13.2, шаг 2.4): доля взрослого расхода сытости' },
      ),
      fertileAge: obj(
        {
          from: int({ min: 10, max: 60, unit: 'лет', doc: 'С' }),
          to: int({ min: 10, max: 60, unit: 'лет', doc: 'По' }),
        },
        {
          doc: 'Детородный возраст женщины',
          check: ({ from, to }) =>
            from < to ? null : `начало (${from}) должно быть раньше конца (${to})`,
        },
      ),
      pregnancySeasons: int({ min: 1, max: 8, unit: 'сезонов', doc: 'Беременность' }),
      minYearsBetweenChildren: int({
        min: 0,
        max: 10,
        unit: 'лет',
        doc: 'Минимальный перерыв между детьми',
      }),
      firstPairAge: obj(
        {
          min: int({ min: 10, max: 60, unit: 'лет', doc: 'от' }),
          max: int({ min: 10, max: 60, unit: 'лет', doc: 'до' }),
        },
        {
          doc: 'Возраст первой пары при сотворении мира (шаг 2.1: молодые взрослые, GDD §4.3)',
          check: ({ min, max }) => (min <= max ? null : `от (${min}) больше, чем до (${max})`),
        },
      ),
      memorySize: int({
        min: 5,
        max: 10,
        unit: 'записей',
        doc: 'Сколько последних значимых событий помнит житель (GDD §4.1: 5–10)',
      }),
      nearDeathHealth: int({
        min: 1,
        max: 99,
        unit: 'пунктов',
        doc: '«Чуть не умер»: здоровье упало ниже этого от голода, жажды или холода — событие и запись в памяти (шаг 2.1)',
      }),
    },
    { doc: 'Жизнь (GDD §13.1)' },
  ),
  villagers: obj(
    {
      wanderRadius: int({
        min: 1,
        max: 64,
        unit: 'тайлов',
        doc: 'Отдыхая, жители бродят не дальше этого от дома (точки старта)',
      }),
      restTicks: obj(
        {
          min: int({ min: 1, max: 4000, unit: 'тиков', doc: 'от' }),
          max: int({ min: 1, max: 4000, unit: 'тиков', doc: 'до' }),
        },
        {
          doc: 'Сколько житель стоит, прежде чем пойти дальше (40 тиков — 4 секунды на ×1)',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      giveWayTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Сколько житель ждёт, когда другой освободит тайл на пути, прежде чем обойти его',
      }),
    },
    { doc: 'Жители: ходьба и отдых у дома (шаг 1.3)' },
  ),
  needs: obj(
    {
      food: need('Сытость', 'голод'),
      water: need('Жажда (100 — напился)', 'жажда'),
      sleep: obj(
        {
          emptyDays: num({ min: 0.1, max: 100, unit: 'сут', doc: 'от 100 до 0 за (не во сне)' }),
        },
        { doc: 'Сон (100 — выспался); на нуле не смерть, а обморок' },
      ),
      warmth: obj(
        {
          comfort: num({
            min: -40,
            max: 40,
            unit: '°',
            doc: 'Теплее этого тепло прибывает, холоднее — убывает (температура, которую чувствует житель)',
          }),
          pointsPerDegreeDay: num({
            min: 0.1,
            max: 100,
            unit: 'пунктов',
            doc: 'На столько пунктов в сутки шкала меняется на каждый градус от удобного',
          }),
          deathDays: num({
            min: 0.1,
            max: 100,
            unit: 'сут',
            doc: 'на нуле (обморожение) здоровье от 100 до 0 (смерть — холод) за',
          }),
          shiverPoints: num({
            min: 0,
            max: 100,
            unit: 'пунктов',
            doc: 'Ниже стольких пунктов житель дрожит от холода (видно на карте)',
          }),
        },
        {
          doc: 'Тепло (100 — согрет): зависит от погоды и огня, а не от времени (GDD §4.2, шаг 1.10)',
        },
      ),
      social: obj(
        {
          emptyDays: num({ min: 0.1, max: 100, unit: 'сут', doc: 'от 100 до 0 за' }),
        },
        {
          doc: 'Общение (100 — наговорился): утоляет разговор; на нуле не смерть — тоска (GDD §4.2, шаг 2.2)',
        },
      ),
      leisure: obj(
        {
          emptyDays: num({ min: 0.1, max: 100, unit: 'сут', doc: 'от 100 до 0 за' }),
        },
        {
          doc: 'Досуг (100 — отдохнул душой): утоляют посиделки у огня и прогулка; на нуле не смерть (GDD §4.2, шаг 2.2)',
        },
      ),
      healDays: num({
        min: 0.1,
        max: 100,
        unit: 'сут',
        doc: 'Здоровье от 0 до 100 восстанавливается за столько суток, пока ни одна нужда не на нуле',
      }),
    },
    {
      doc: 'Потребности: шкалы 0–100, 100 — нужды нет (GDD §4.2; сытость и жажда — вдесятеро дольше, решение владельца, ADR-024)',
    },
  ),
  sleeping: obj(
    {
      fillDays: num({
        min: 0.01,
        max: 10,
        unit: 'сут',
        doc: 'Сон на лежанке (×1) восполняет шкалу от 0 до 100 за столько суток',
      }),
      groundFactor: num({
        min: 0.01,
        max: 2,
        unit: '×',
        doc: 'Сон на голой земле восполняет шкалу медленнее лежанки во столько раз (GDD §4.2: ×0,5)',
      }),
      faintWakePoints: num({
        min: 1,
        max: 100,
        unit: 'пунктов',
        doc: 'Упавший в обморок от недосыпа лежит, пока шкала сна не поднимется до стольких пунктов',
      }),
      factor: phases('Желание спать: нужда² умножается на', '×', 0, 20),
      wish: phases('…и к нему прибавляется (ночью — хочется спать, даже выспавшись)', '', 0, 5),
    },
    {
      doc: 'Сон: полезность «спать» = нужда² × множитель фазы суток + прибавка фазы (GDD §4.2)',
    },
  ),
  eating: obj(
    {
      rationPoints: num({
        min: 1,
        max: 100,
        unit: 'пунктов',
        doc: 'Насколько рацион утоляет голод. По GDD §13.2 рацион — еда на сутки, но сытость по решению владельца тянется вдесятеро дольше (ADR-024): рацион утоляет столько же, едят вдесятеро реже',
      }),
      biteRations: num({
        min: 0.01,
        max: 1,
        unit: 'рационов',
        doc: 'Сколько житель собирает с куста и съедает за раз',
      }),
      biteTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Сколько тиков уходит на одну горсть: собрать и съесть',
      }),
      sipPoints: num({
        min: 1,
        max: 100,
        unit: 'пунктов',
        doc: 'Насколько глоток утоляет жажду',
      }),
      sipTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Сколько тиков длится глоток' }),
    },
    { doc: 'Еда и питьё (GDD §13.2)' },
  ),
  ai: obj(
    {
      thinkTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Житель обдумывает, что делать, раз в столько тиков — и за любым делом, со сдвигом между жителями (GDD §2.3: 5–20)',
      }),
      restUtility: num({
        min: 0.001,
        max: 1,
        doc: 'Полезность отдыха и прогулки у дома: нужда побеждает, когда нужда² × доступность больше (нужда 0…1)',
      }),
      halfAvailabilityTiles: num({
        min: 1,
        max: 10_000,
        unit: 'тайлов',
        doc: 'Доступность источника = 1 рядом и ½ на пути такой длины (тайлов травы): ближнее выбирают охотнее',
      }),
      jitterPercent: int({
        min: 0,
        max: 50,
        unit: '%',
        doc: 'Лёгкая случайность выбора: полезность каждого варианта умножается на 1 ± столько процентов',
      }),
      reservePoints: num({
        min: 0,
        max: 100,
        unit: 'пунктов',
        doc: 'Предусмотрительность: если другой нужды к возвращению из похода (туда, обратно и сама еда) останется меньше — сначала утолить её',
      }),
      retryTicks: int({
        min: 1,
        max: 4000,
        unit: 'тиков',
        doc: 'Искал, где утолить нужду, и не нашёл (ягоды кончились или всё слишком далеко), — снова ищет не раньше чем через столько',
      }),
      farRetryTicks: int({
        min: 1,
        max: 4000,
        unit: 'тиков',
        doc: 'Искал, где утолить нужду, а ближе, чем стоило бы бросить начатое, ничего нет, — снова ищет не раньше чем через столько (шаг 1.11: ближние кусты обобраны, поиск уходит далеко)',
      }),
      workRetryTicks: int({
        min: 1,
        max: 4000,
        unit: 'тиков',
        doc: 'Искал, что отнести в кучу, и не нашёл ничего близко — снова ищет не раньше чем через столько',
      }),
      keepMargin: num({
        min: 0,
        max: 10,
        doc: 'Упрямство (шаг 1.8): начатое дело (еда, питьё, работа) бросают ради другого, только если оно полезнее на эту долю (0,5 — в полтора раза): слегка голодный доделает работу, сильно голодный бросит всё',
      }),
      sleepHold: num({
        min: 0,
        max: 1,
        doc: 'Сон держится (шаг 1.8): встать ради другого можно, только если оно полезнее желания спать на столько — чтобы на закате, пока сон понемногу возвращается, не вставать и не ложиться по нескольку раз; припёрло (сильная жажда, голод) — встаёт',
      }),
      logSize: int({
        min: 1,
        max: 100,
        unit: 'решений',
        doc: 'Сколько последних решений помнит журнал решений жителя (отладка «Решения», шаг 1.8)',
      }),
      sightTiles: num({
        min: 1,
        max: 64,
        unit: 'тайлов',
        doc: 'Житель видит вокруг себя на столько тайлов и запоминает кусты, лещину и коренья — с едой они или пусты (шаг 1.11b); за едой ходит только к тому, что видел',
      }),
      cellTiles: int({
        min: 1,
        max: 16,
        unit: 'тайлов',
        doc: 'Память о разведанном — клетками такого размера (4 — 4×4 тайла): клетка разведана, когда житель видел её целиком',
      }),
      scoutFactor: num({
        min: 0,
        max: 1,
        doc: 'Разведка (шаг 1.11b): когда о еде ничего не известно, полезность «пойти поискать» = голод² × это × доступность (до края разведанного)',
      }),
    },
    { doc: 'Выбор действия: полезность = нужда² × доступность (GDD §2.3)' },
  ),
  items: obj(
    {
      pileRadius: int({
        min: 0,
        max: 5,
        unit: 'тайлов',
        doc: 'Куча у стоянки — квадрат тайлов с этим «радиусом» вокруг места кучи (1 — 3×3); в тайле — стопка одного ресурса',
      }),
      pileOffset: int({
        min: 1,
        max: 10,
        unit: 'тайлов',
        doc: 'Место кучи — на столько тайлов ниже (южнее) середины стоянки; середину оставляем костру',
      }),
      pickUpTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Сколько тиков житель подбирает стопку с земли',
      }),
      putDownTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Сколько тиков житель складывает ношу в кучу',
      }),
      gatherTiles: num({
        min: 0,
        max: 100,
        unit: 'тайлов',
        doc: 'Набирает охапку: если руки не полны и такой же предмет лежит не дальше (по пути), идёт за ним, а не в кучу',
      }),
      maxLoose: int({
        min: 0,
        max: 10_000,
        unit: 'стопок',
        doc: 'Больше стольких стопок на земле вне кучи не падает (не завалить карту, пока ничто не гниёт)',
      }),
      litterSpacing: int({
        min: 0,
        max: 20,
        unit: 'тайлов',
        doc: 'Ветки падают в стопку, уже лежащую рядом: не ближе стольких тайлов от другой стопки на земле — под деревьями копятся охапки, а не россыпь',
      }),
      startLitter: int({
        min: 0,
        max: 1000,
        unit: 'раз',
        doc: 'Сколько раз падали ветки до сотворения мира: на карте они уже лежат под деревьями',
      }),
      litterCheckTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Раз в столько тиков одно случайное дерево (из роняющих) может уронить ветки — с вероятностью, дающей каждому дереву средний срок litter.everyDays',
      }),
      storeRadius: int({
        min: 0,
        max: 5,
        unit: 'тайлов',
        doc: 'Запас еды у стоянки (шаг 1.11b) — квадрат тайлов с этим «радиусом» вокруг места запаса (1 — 3×3), рядом с кучей веток',
      }),
      storeOffset: int({
        min: 1,
        max: 10,
        unit: 'тайлов',
        doc: 'Место запаса еды — на столько тайлов правее (восточнее) места кучи веток',
      }),
    },
    { doc: 'Предметы: стоянка, куча, ноша, падение веток (GDD §5.1, шаг 1.7)' },
  ),
  stores: obj(
    {
      keepDays: num({
        min: 0,
        max: 1000,
        unit: 'суток',
        doc: 'Впрок запасают только еду, что хранится не меньше стольких суток (срок порчи — spoilDays в таблице ресурсов): орехи — да, ягоды и коренья портятся раньше (ADR-032)',
      }),
      reserveRations: num({
        min: 0,
        max: 100,
        unit: 'рационов',
        doc: 'Сколько еды держать в запасе у стоянки на каждого едока (младенец — family.nursingRations едока; шаг 2.3): пока меньше — свободное время идёт на заготовку',
      }),
      pickTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Сколько тиков уходит на горсть, собранную в руки (горсть — eating.biteRations рациона)',
      }),
    },
    { doc: 'Запас еды на стоянке (шаг 1.11b): что, сколько, как быстро собирают' },
  ),
  board: obj(
    {
      nearDays: int({
        min: 1,
        max: 12,
        unit: 'суток',
        doc: 'Дрова «на ближайшие дни»: на столько суток горения вперёд (и на розжиг)',
      }),
      winterSpare: num({
        min: 0,
        max: 10,
        unit: '×',
        doc: 'Дрова «на зиму»: во сколько раз больше, чем костёр сожжёт за зиму',
      }),
      tidyTiles: int({
        min: 1,
        max: 100,
        unit: 'тайлов',
        doc: 'Брошенное подбирают, если оно не дальше от стоянки',
      }),
      coldVoice: num({
        min: 0,
        max: 10,
        doc: 'Насколько громче просит дров замёрзший: жалоба × (1 + это × холод 0…1)',
      }),
      hungryVoice: num({
        min: 0,
        max: 10,
        doc: 'Насколько громче просит запасов голодный: жалоба × (1 + это × голод 0…1)',
      }),
      skillWeight: num({
        min: 0,
        max: 2,
        doc: 'Насколько охотнее берётся умелый: полезность × (1 + это × (навык − 50) / 100)',
      }),
      spiritLeft: num({
        min: 0,
        max: 100,
        unit: 'очков',
        doc: 'За общее дело берутся, пока общение и досуг не ниже: сначала поговорить и отдохнуть душой (дров на розжиг нет — берутся всё равно)',
      }),
      outbid: num({
        min: 1,
        max: 10,
        unit: '×',
        doc: 'Дело уступают свободному соседу, если ему оно подходит больше во столько раз (навык, расстояние, характер)',
      }),
    },
    { doc: 'Доска нужд поселения (GDD §2.3, шаг 3.2): сколько запасать и кто берётся за дело' },
  ),
  craft: obj(
    {
      fuelLeft: num({
        min: 0,
        max: 20,
        unit: 'охапок',
        doc: 'Дело начинают, если к его концу в костре останется не меньше стольких охапок',
      }),
      equipTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Сколько тиков — взять вещь' }),
      workshopOffset: obj(
        {
          x: int({ min: -30, max: 30, unit: 'тайлов', doc: 'к востоку (минус — к западу)' }),
          y: int({ min: -30, max: 30, unit: 'тайлов', doc: 'к югу (минус — к северу)' }),
        },
        {
          doc: 'Где мастерская на земле: от середины стоянки; занято — ближайшее ровное место 5×5 в пределах workshopReach',
        },
      ),
      workshopReach: int({
        min: 3,
        max: 40,
        unit: 'тайлов',
        doc: 'Не дальше стольких тайлов от костра; нет места — нет и мастерской',
      }),
    },
    { doc: 'Мастерская на земле и вещи жителей (шаг 3.1, GDD §7.4)' },
  ),
  building: obj(
    {
      plotFrom: num({
        min: 2,
        max: 60,
        unit: 'тайлов',
        doc: 'Участок не ближе к костру: там сидят и ходят',
      }),
      plotReach: int({
        min: 3,
        max: 60,
        unit: 'тайлов',
        doc: 'и не дальше; нет ровного места — не строят',
      }),
      graveTiles: num({ min: 0, max: 60, unit: 'тайлов', doc: 'От могил — не ближе' }),
      southPenalty: num({
        min: 0,
        max: 60,
        unit: 'тайлов',
        doc: 'К югу от костра ставят неохотнее, как будто место на столько дальше: дом заслонил бы костёр',
      }),
      shiftTicks: int({
        min: 5,
        max: 400,
        unit: 'тиков',
        doc: 'Сколько работают за один подход: потом решают снова',
      }),
      unloadTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Сложить ношу на участке' }),
      helpPerDay: num({
        min: 0,
        max: 1000,
        unit: 'очков/сут',
        doc: 'Насколько сближаются строящие вместе («толока», GDD §6.6)',
      }),
      bedTiles: int({
        min: 0,
        max: 200,
        unit: 'тайлов',
        doc: 'За сколько тайлов идут спать под крышу (к костру — fire.sleepWalkTiles)',
      }),
      coldPoints: num({
        min: 0,
        max: 100,
        unit: 'очков',
        doc: 'Кому холоднее, тот ложится у горящего костра, а не под крышей',
      }),
      autumnVoice: num({
        min: 0,
        max: 1,
        doc: 'Пока осенью не собран запас еды на зиму, о крыше говорят тише — во столько раз',
      }),
    },
    { doc: 'Стройка и ночлег под крышей (шаг 3.3, GDD §6.3)' },
  ),
  fire: obj(
    {
      fuelPerDay: seasons(
        'Костёр сжигает охапок (веток) в сутки (GDD §13.3: 1 летом, 3 зимой; охапка — одна ветка, ADR-029)',
        'охапок',
        0.01,
        20,
      ),
      maxFuel: int({
        min: 1,
        max: 20,
        unit: 'охапок',
        doc: 'Больше стольких охапок в костёр не положить: подкладывают понемногу, но регулярно',
      }),
      kindleBranches: int({
        min: 1,
        max: 10,
        unit: 'веток',
        doc: 'Развести огонь берутся, когда в куче лежит хотя бы столько веток',
      }),
      kindleTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Сколько тиков житель разводит огонь (складывает ветки, добывает огонь)',
      }),
      stokeTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Сколько тиков житель подкладывает дрова в горящий костёр',
      }),
      kindleUtility: num({
        min: 0.001,
        max: 2,
        doc: 'Полезность «развести огонь», пока костёр не горит, а в куче есть ветки (выше работы — огонь важнее)',
      }),
      stokeUtility: num({
        min: 0.001,
        max: 2,
        doc: 'Полезность «подложить дров» = это × (1 − дрова в костре / предел)²: чем меньше осталось, тем нужнее',
      }),
      eveningStoke: num({
        min: 0,
        max: 2,
        doc: 'Вечером, если дров в костре не хватит до утра, «подложить дров» полезно хотя бы так: на ночь огонь заправляют',
      }),
      nightReserve: num({
        min: 0,
        max: 6,
        unit: 'охапок',
        doc: 'На ночь заправляют с запасом: «до утра» — это до начала дня и ещё столько охапок, чтобы огонь не гас на рассвете, когда все встают (шаг 2.11)',
      }),
      tendReachTiles: int({
        min: 1,
        max: 64,
        unit: 'тайлов',
        doc: 'Тот, кто взялся разжечь или подкормить огонь, мешает другим взяться, только пока он не дальше стольких тайлов от костра: ушедший кругом не держит огонь (шаг 2.11)',
      }),
      eveningWork: num({
        min: 0,
        max: 1,
        unit: '×',
        doc: 'Если у стоянки есть очаг (горит он или залит дождём), работа «отнести в кучу», которая затянется до вечера (туда и обратно), полезна во столько раз меньше: на ночь глядя за ветками не ходят — садятся у огня (начатое доносят); так же — поход за едой и водой, пока нужда не острая (шаг 1.10)',
      }),
      sitUtility: num({
        min: 0.001,
        max: 2,
        doc: 'Полезность «сидеть у огня» вечером и ночью, пока он горит (ночью сон сильнее); ниже упрямства работы — несущий ветки сначала донесёт их',
      }),
      eveningTicks: seasons(
        'Вечер начинается за столько тиков до заката: с этого времени садятся у огня (шаг 1.10: зимой — раньше, короткий морозный день)',
        'тиков',
        0,
        200,
      ),
      nearTiles: int({
        min: 1,
        max: 5,
        unit: 'тайлов',
        doc: 'Сидят и спят у огня не дальше стольких тайлов от него (сбоку — лицом к огню); шаг 2.9: 3 — роду со странниками хватает мест (ADR-043)',
      }),
      crowdTiles: int({
        min: 1,
        max: 8,
        unit: 'тайлов',
        doc: 'Мест у огня не хватило: ложатся и садятся тесно, где придётся, — не дальше стольких тайлов от огня (и прямо над и под ним), лишь бы грело и не загораживало проходы (шаг 2.11)',
      }),
      sleepWalkTiles: int({
        min: 0,
        max: 200,
        unit: 'тайлов',
        doc: 'Спать идут к огню, если до него не дальше (тайлов травы); дальше — ложатся, где застала ночь',
      }),
      coldSleepWalkTiles: int({
        min: 0,
        max: 400,
        unit: 'тайлов',
        doc: 'Морозной ночью (холоднее coldSleepBelow) к огню спать идут и издалека — не дальше стольких тайлов травы (шаг 1.10)',
      }),
      coldSleepBelow: num({
        min: -50,
        max: 50,
        unit: '°',
        doc: 'Ночь морозная, если воздух холоднее этого: спать идут к огню издалека (иначе замёрзнут во сне)',
      }),
      heat: num({
        min: 0,
        max: 100,
        unit: '°',
        doc: 'Рядом с горящим костром теплее на столько градусов; к краю тепла (heatRadius) — ни на сколько (шаг 1.10)',
      }),
      rainOutTicks: int({
        min: 1,
        max: 10_000,
        unit: 'тиков',
        doc: 'Костёр без укрытия гаснет, если дождь льёт на него столько тиков подряд (подкладывай не подкладывай — дрова в нём намокли); в дождь его не развести; после дождя сохнет так же (шаг 1.10)',
      }),
      heatRadius: num({
        min: 1,
        max: 20,
        unit: 'тайлов',
        doc: 'Тепло горящего костра: полное до heatFullTiles, слабеет до нуля на таком расстоянии (шаг 2.9: 5 — ADR-043; шаг 2.11: 6 — греет и тесный круг, ADR-045)',
      }),
      heatFullTiles: num({
        min: 1,
        max: 10,
        unit: 'тайлов',
        doc: 'Полный жар костра — до стольких тайлов от огня (шаг 2.11: 3 — все три ряда у огня греются одинаково, иначе дальние ряды зимой замерзали сидя у огня; ADR-045)',
      }),
    },
    { doc: 'Костёр: дрова, огонь, вечер у огня (GDD §7.4, §13.3, шаг 1.9)' },
  ),
  social: obj(
    {
      talkTicks: obj(
        {
          min: int({ min: 1, max: 4000, unit: 'тиков', doc: 'от' }),
          max: int({ min: 1, max: 4000, unit: 'тиков', doc: 'до' }),
        },
        {
          doc: 'Разговор длится столько тиков',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      talkFillDays: num({
        min: 0.01,
        max: 10,
        unit: 'сут',
        doc: 'Разговор восполняет общение от 0 до 100 за столько суток (обоим)',
      }),
      reachTiles: num({
        min: 1,
        max: 200,
        unit: 'тайлов',
        doc: 'Поговорить идут к собеседнику не дальше этого (по пути)',
      }),
      seatedTiles: int({
        min: 1,
        max: 5,
        unit: 'тайлов',
        doc: 'Сидящие у огня беседуют, не вставая, если между ними не больше стольких тайлов (через костёр — 2)',
      }),
      awaitTicks: int({
        min: 1,
        max: 4000,
        unit: 'тиков',
        doc: 'Позванный ждёт подходящего собеседника не дольше этого',
      }),
      turnTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Собеседники говорят по очереди: реплика длится столько тиков (видно по жестам и пузырьку)',
      }),
      talkPoints: num({
        min: 0,
        max: 100,
        unit: 'пунктов',
        doc: 'Разговор меняет отношения на столько (× совместимость пары; ближе к +100 — меньше)',
      }),
      togetherPerDay: num({
        min: 0,
        max: 100,
        unit: 'пунктов',
        doc: 'Совместное время (сидят у огня, работают рядом) повышает отношения на столько за сутки вместе',
      }),
      togetherTiles: int({
        min: 1,
        max: 20,
        unit: 'тайлов',
        doc: '«Рядом» — не дальше стольких тайлов друг от друга',
      }),
      soulFactor: num({
        min: 0,
        max: 1,
        doc: 'Нужды души слабее насущных: полезность разговора и прогулки = нужда² × это (еда — нужда² × 1); зимой с пустой кучей сначала дрова, потом разговоры',
      }),
      chemistryWeight: num({
        min: 0,
        max: 1,
        doc: 'Химия пары (−1…+1, скрытая, своя на пару) меняет всё, что сближает двоих (разговор, совместное время): × (1 + это × химия)',
      }),
    },
    {
      doc: 'Общение и отношения (GDD §4.7, шаг 2.2): отношения знакомых −100…+100, разговор, совместное время',
    },
  ),
  leisure: obj(
    {
      fireFillDays: num({
        min: 0.01,
        max: 100,
        unit: 'сут',
        doc: 'Посиделки у огня восполняют досуг от 0 до 100 за столько суток',
      }),
      roamFillDays: num({
        min: 0.01,
        max: 100,
        unit: 'сут',
        doc: 'Прогулка восполняет досуг от 0 до 100 за столько суток',
      }),
      roamTiles: range(
        'Прогулка: идут к месту на таком расстоянии от себя (тайлов, по прямой)',
        1,
        64,
      ),
      gazeTicks: obj(
        {
          min: int({ min: 1, max: 4000, unit: 'тиков', doc: 'от' }),
          max: int({ min: 1, max: 4000, unit: 'тиков', doc: 'до' }),
        },
        {
          doc: 'Дойдя, гуляющий стоит и любуется столько тиков',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      roamTries: int({
        min: 1,
        max: 20,
        unit: 'мест',
        doc: 'Из стольких случайных мест выбирают самое красивое (вода и цветы рядом)',
      }),
    },
    { doc: 'Досуг (GDD §4.2, шаг 2.2): посиделки у огня, прогулки' },
  ),
  family: obj(
    {
      unionRelation: num({
        min: 0,
        max: 100,
        unit: 'пунктов',
        doc: 'Союз (GDD §4.7): двое свободных взрослых начинают жить вместе, когда отношения + химия выше этого',
      }),
      unionChemistry: num({
        min: 0,
        max: 100,
        unit: 'пунктов',
        doc: '«Химия» пары (−1…+1) прибавляет к отношениям столько × химия: с химией сходятся раньше, без неё — позже (ADR-038)',
      }),
      conception: num({
        min: 0,
        max: 100,
        unit: '%',
        doc: 'Шанс зачатия за сезон у пары (GDD §4.8: 25 %) — до множителей',
      }),
      plentyYears: num({
        min: 0,
        max: 10,
        unit: 'лет',
        doc: 'Еды (спелой на земле и в запасе) больше, чем на столько лет на человека, — множитель «изобилие»',
      }),
      plenty: num({ min: 0, max: 10, unit: '×', doc: 'Множитель «изобилие» (GDD §4.8: 1,4)' }),
      scarceSeasons: num({
        min: 0,
        max: 10,
        unit: 'сезонов',
        doc: 'Еды меньше, чем на столько сезонов на человека, — множитель «скудость»',
      }),
      scarce: num({ min: 0, max: 10, unit: '×', doc: 'Множитель «скудость» (GDD §4.8: 0,4)' }),
      landTightYears: num({
        min: 0,
        max: 10,
        unit: 'лет',
        doc: 'Годовой урожай всей земли (кусты, лещина, коренья) кормит человека меньше стольких лет — округа тесна, множитель landTight (шаг 2.11, GDD §4.9 «истощение округи»)',
      }),
      landTight: num({ min: 0, max: 10, unit: '×', doc: 'Множитель «округа тесна» (шаг 2.11)' }),
      landFamineYears: num({
        min: 0,
        max: 10,
        unit: 'лет',
        doc: 'Годовой урожай земли кормит человека меньше стольких лет — округа обобрана, множитель landFamine (шаг 2.11)',
      }),
      landFamine: num({
        min: 0,
        max: 10,
        unit: '×',
        doc: 'Множитель «округа обобрана» (шаг 2.11)',
      }),
      hunger: num({
        min: 0,
        max: 10,
        unit: '×',
        doc: 'Женщина голодает (бредёт, держась за живот) — множитель (GDD §4.8: 0,05)',
      }),
      room: num({
        min: 0,
        max: 10,
        unit: '×',
        doc: 'Есть место в доме (до этапа 3 — всегда: вместимость не ограничена) — множитель (GDD §4.8: 1,2)',
      }),
      age: obj(
        {
          primeTo: int({ min: 10, max: 60, unit: 'лет', doc: 'Молодость — до' }),
          prime: num({ min: 0, max: 10, unit: '×', doc: 'её множитель' }),
          matureTo: int({ min: 10, max: 60, unit: 'лет', doc: 'Зрелость — до' }),
          mature: num({ min: 0, max: 10, unit: '×', doc: 'её множитель' }),
          late: num({ min: 0, max: 10, unit: '×', doc: 'Позже (до конца детородного возраста)' }),
        },
        {
          doc: 'Возраст женщины (GDD §4.8: 17–30 ×1, 31–40 ×0,6, 41–45 ×0,15)',
          check: ({ primeTo, matureTo }) =>
            primeTo < matureTo
              ? null
              : `молодость (${primeTo}) должна кончаться раньше зрелости (${matureTo})`,
        },
      ),
      manyChildren: int({
        min: 1,
        max: 20,
        unit: 'детей',
        doc: '«Много детей» — столько и больше',
      }),
      manyChildrenFactor: num({ min: 0, max: 10, unit: '×', doc: 'их множитель (GDD §4.8: 0,6)' }),
      childLostYears: num({
        min: 0,
        max: 10,
        unit: 'лет',
        doc: '«Недавно умер ребёнок» — не дольше стольких лет назад',
      }),
      childLostFactor: num({ min: 0, max: 10, unit: '×', doc: 'его множитель (GDD §4.8: 1,3)' }),
      showSeasons: int({
        min: 0,
        max: 8,
        unit: 'сезонов',
        doc: 'Округлившийся силуэт беременной виден, когда прошло столько сезонов',
      }),
      restSeasons: int({
        min: 0,
        max: 8,
        unit: 'сезонов',
        doc: 'Последние столько сезонов беременная не делает тяжёлых работ (не носит ветки, не запасает еду)',
      }),
      birthDeath: num({
        min: 0,
        max: 100,
        unit: '%',
        doc: 'Риск смерти матери в родах (GDD §4.8: эпоха 0 — 8 %)',
      }),
      charmPopulation: int({
        min: 0,
        max: 1000,
        unit: 'жителей',
        doc: '«Оберег» первых поколений (GDD §2.5): пока жителей меньше стольких, смертельные случайности ослаблены',
      }),
      charm: num({
        min: 0,
        max: 1,
        unit: '×',
        doc: '…во столько раз: смертельные случайности — риск смерти в родах и детской хвори (GDD §2.5: на 50 %; голод, жажда, холод и старость — не случайности, ADR-043)',
      }),
      twins: num({ min: 0, max: 100, unit: '%', doc: 'Шанс близнецов (GDD §4.8: 2 %)' }),
      infantYears: int({
        min: 1,
        max: 10,
        unit: 'лет',
        doc: 'Младенец (GDD §4.3: 0–2 года) — до стольких лет; носят на руках',
      }),
      carrierWork: num({
        min: 0,
        max: 1,
        unit: '×',
        doc: 'С младенцем на руках работают вполсилы (GDD §4.3: 50 %): в руках умещается столько от стопки, работа длится в 1/это раз дольше',
      }),
      nursingRations: num({
        min: 0,
        max: 2,
        unit: 'доли',
        doc: 'Кормящий ест за двоих: сытость тратится быстрее на столько взрослых долей за каждого младенца (GDD §13.2: ребёнок — половина)',
      }),
      errandAge: int({
        min: 3,
        max: 14,
        unit: 'лет',
        doc: 'С этого возраста ребёнок берёт мелкие поручения (GDD §4.3: с 5 лет — хворост рядом со стоянкой)',
      }),
      childWork: num({
        min: 0.05,
        max: 1,
        unit: '×',
        doc: 'Эффективность ребёнка 5–7 лет на поручениях: меньше в руках и дольше работа',
      }),
      childErrandTiles: num({
        min: 1,
        max: 64,
        unit: 'тайлов',
        doc: 'Дальше стольких тайлов от стоянки ребёнок за хворостом не ходит',
      }),
      teenWork: obj(
        {
          min: num({ min: 0.1, max: 1, unit: '×', doc: 'В начале подросткового возраста (8 лет)' }),
          max: num({ min: 0.1, max: 1, unit: '×', doc: 'К совершеннолетию (14 лет)' }),
        },
        {
          doc: 'Эффективность подростка в работе (GDD §4.3: 30–60 %)',
          check: ({ min, max }) => (min <= max ? null : `от (${min}) больше, чем до (${max})`),
        },
      ),
      childDeath: num({
        min: 0,
        max: 100,
        unit: '%',
        doc: 'Детская смертность до childDeathAge лет в эпоху 0 (GDD §4.8: 30 %; оберег ослабляет вдвое)',
      }),
      childDeathAge: int({
        min: 1,
        max: 15,
        unit: 'лет',
        doc: 'Возраст, до которого действует детская смертность (GDD §4.8: до 5 лет)',
      }),
      childPlayUtility: num({
        min: 0,
        max: 1,
        doc: 'Полезность игры для ребёнка 3–7 лет',
      }),
      childFollowUtility: num({
        min: 0,
        max: 1,
        doc: 'Полезность «ходить хвостом» за родителем или опекуном для ребёнка 3–7 лет',
      }),
      childPlayTicks: obj(
        {
          min: int({ min: 1, max: 4000, unit: 'тиков', doc: 'от' }),
          max: int({ min: 1, max: 4000, unit: 'тиков', doc: 'до' }),
        },
        {
          doc: 'Сколько тиков ребёнок играет на месте',
          check: ({ min, max }) => (min <= max ? null : `от (${min}) больше, чем до (${max})`),
        },
      ),
      childPlayFillDays: num({
        min: 0.01,
        max: 100,
        unit: 'сут',
        doc: 'Игра восполняет досуг от 0 до 100 за столько суток',
      }),
      childFollowTiles: int({
        min: 1,
        max: 12,
        unit: 'тайлов',
        doc: 'Ребёнок держится не дальше стольких тайлов от родителя или опекуна',
      }),
      childFeedPoints: num({
        min: 0,
        max: 100,
        unit: 'пунктов',
        doc: 'Ниже этой сытости родители или опекун кормят ребёнка 3–7 лет',
      }),
      childFeedPortion: num({
        min: 1,
        max: 100,
        unit: 'пунктов',
        doc: 'Сколько сытости получает ребёнок за одно кормление от опекуна',
      }),
      childFeedMinGuardian: num({
        min: 0,
        max: 100,
        unit: 'пунктов',
        doc: 'Опекун делится едой, пока его собственная сытость не ниже этого порога',
      }),
      childReachTiles: num({
        min: 1,
        max: 64,
        unit: 'тайлов',
        doc: 'Ребёнок 3–7 лет не уходит за едой дальше стольких тайлов от себя',
      }),
    },
    { doc: 'Семья (GDD §4.7, §4.8, шаг 2.3): союз, зачатие, беременность, роды, младенец' },
  ),
  genetics: obj(
    {
      blendShift: int({
        min: 0,
        max: 50,
        unit: '%',
        doc: 'Кожа, рост, сложение (GDD §4.4): ребёнку — среднее родителей, и с таким шансом на ступень темнее (выше), с таким же — светлее (ниже)',
      }),
      talents: obj(
        {
          min: int({ min: 0, max: 100, doc: 'от' }),
          max: int({ min: 1, max: 100, doc: 'до' }),
        },
        {
          doc: 'Шкала скрытых задатков: Сила, Ловкость, Ум, Выносливость, Обаяние (GDD §4.4)',
          check: (value) =>
            value.min < value.max ? null : `«от» (${value.min}) не меньше, чем «до» (${value.max})`,
        },
      ),
      firstTalents: obj(
        {
          min: int({ min: 0, max: 100, doc: 'от' }),
          max: int({ min: 0, max: 100, doc: 'до' }),
        },
        {
          doc: 'Задатки пришедших со стороны (первой пары): случайно, поровну в этих пределах',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      talentSpread: int({
        min: 0,
        max: 10,
        unit: 'ед.',
        doc: 'Задаток ребёнка — среднее родителей ± случайное отклонение до стольких единиц (GDD §4.4: ±2)',
      }),
      mutation: num({
        min: 0,
        max: 100,
        unit: '%',
        doc: 'Шанс мутации задатка (GDD §4.4: 3 %): отклонение становится ± mutationSpread — рождается силач или гений',
      }),
      mutationSpread: int({
        min: 0,
        max: 10,
        unit: 'ед.',
        doc: 'Отклонение задатка при мутации (GDD §4.4: ±4)',
      }),
    },
    { doc: 'Генетика (GDD §4.4, шаг 2.5): видимые признаки, скрытые задатки, мутации' },
  ),
  character: obj(
    {
      count: obj(
        {
          min: int({ min: 0, max: 10, doc: 'от' }),
          max: int({ min: 0, max: 10, doc: 'до' }),
        },
        {
          doc: 'Сколько черт у жителя (GDD §4.5: 3–4), поровну в этих пределах',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      inherit: share('Каждая черта ребёнка с таким шансом — от отца или матери (GDD §4.5: 40 %)'),
      nurture: share(
        'С таким шансом — от событий детства и воспитания: складывается до совершеннолетия (GDD §4.5: 30 %); остальное — случайно',
      ),
      events: obj(
        {
          hunger: share('Ребёнок, переживший голод (сытость на нуле): шанс, что это сложит черту'),
          orphan: share('Ребёнок, потерявший отца или мать: шанс, что это сложит черту'),
        },
        {
          doc: 'События детства (GDD §4.5): шанс сложить ещё не сложившуюся черту — одну из тех, что ими формируются (formedBy в data/traits.json)',
        },
      ),
      same: num({
        min: 0,
        max: 1,
        doc: 'Совместимость (GDD §4.7): за каждую общую черту ценностей и общения у двоих',
      }),
      clash: num({
        min: 0,
        max: 1,
        doc: '…и минус за каждую пару противоположных (щедрый и жадный, общительный и замкнутый)',
      }),
      harmonyMax: num({
        min: 0,
        max: 1,
        doc: 'Вклад черт в совместимость ограничен ± этим числом (совместимость = 1 + химия + черты)',
      }),
      leastCompatibility: num({
        min: 0,
        max: 1,
        doc: 'Разговор без ссоры и время вместе сближают хотя бы на эту долю обычного',
      }),
      quarrel: obj(
        {
          factor: num({
            min: 0,
            max: 10,
            doc: 'Шанс ссоры в разговоре = −(вклад черт в совместимость) × это число: ссорятся только те, чьи черты не ладят; химия не ссорит',
          }),
          max: share('…но не больше'),
          points: num({
            min: 0,
            max: 100,
            unit: 'ед.',
            doc: 'Ссора отнимает от отношений столько',
          }),
        },
        {
          doc: 'Ссоры (шаг 2.6, GDD §4.7): несовместимые по чертам и вспыльчивые иногда ссорятся вместо разговора',
        },
      ),
    },
    {
      doc: 'Характер (GDD §4.5, шаг 2.6): сколько черт, откуда они берутся, совместимость и ссоры',
      check: (value) =>
        value.inherit + value.nurture <= 100
          ? null
          : `от родителей и воспитания вместе ${value.inherit + value.nurture} % — больше 100 %`,
    },
  ),
  skills: obj(
    {
      start: obj(
        {
          min: int({ min: 0, max: 100, doc: 'от' }),
          max: int({ min: 0, max: 100, doc: 'до' }),
        },
        {
          doc: 'Пришедшие со стороны (первая пара, 18–22 года) уже кое-что умеют: каждый действующий навык — случайно в этих пределах (не выше потолка)',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      perDay: num({
        min: 0,
        max: 100,
        unit: 'ед.',
        doc: 'Рост от практики (GDD §4.6): столько единиц за сутки работы при задатке-середине, ровном настроении, без учителя — и далеко от потолка',
      }),
      talent: obj(
        {
          rateMin: num({ min: 0, max: 10, unit: '×', doc: 'скорость роста при задатке 1' }),
          rateMax: num({ min: 0, max: 10, unit: '×', doc: 'скорость роста при задатке 10' }),
          ceilingMin: int({ min: 1, max: 100, unit: 'ед.', doc: 'потолок навыка при задатке 1' }),
          ceilingMax: int({ min: 1, max: 100, unit: 'ед.', doc: 'потолок навыка при задатке 10' }),
        },
        {
          doc: 'Задатки — потолок и скорость обучения (GDD §4.4); ведущий задаток навыка — talent в data/skills.json; между 1 и 10 — по прямой. У потолка рост замедляется: × (1 − навык / потолок)',
          check: (value) =>
            value.ceilingMin <= value.ceilingMax
              ? null
              : `потолок при задатке 1 (${value.ceilingMin}) выше, чем при 10 (${value.ceilingMax})`,
        },
      ),
      teen: num({
        min: 0,
        max: 10,
        unit: '×',
        doc: 'Подросток 8–14 лет растит навык быстрее (GDD §4.3: ×2)',
      }),
      watch: num({
        min: 0,
        max: 10,
        unit: '×',
        doc: 'Ребёнок 3–14 лет, который не работает сам, а смотрит рядом на работу умелого, учится с такой долей обычной практики (× учитель)',
      }),
      teach: obj(
        {
          radius: int({
            min: 0,
            max: 64,
            unit: 'тайлов',
            doc: '«рядом» — не дальше стольких тайлов',
          }),
          gap: int({
            min: 0,
            max: 100,
            unit: 'ед.',
            doc: 'учит тот, кто умеет хотя бы на столько больше ученика',
          }),
          min: num({ min: 1, max: 10, unit: '×', doc: 'множитель у учителя чуть лучше ученика' }),
          max: num({ min: 1, max: 10, unit: '×', doc: '…и у того, кто лучше на fullGap и больше' }),
          fullGap: int({
            min: 1,
            max: 100,
            unit: 'ед.',
            doc: 'разница, дающая наибольший множитель',
          }),
        },
        {
          doc: 'Учитель (GDD §4.6): работа рядом с умелым, который занят тем же делом, растит навык ×1,5–2',
          check: (value) =>
            value.min <= value.max ? null : `min (${value.min}) больше, чем max (${value.max})`,
        },
      ),
      speed: obj(
        {
          min: num({ min: 0.1, max: 10, unit: '×', doc: 'у новичка (навык 0)' }),
          max: num({ min: 0.1, max: 10, unit: '×', doc: 'у легенды (навык 100)' }),
        },
        {
          doc: 'Навык влияет на скорость дела: каждое действие этого навыка (поднять, сорвать горсть, положить) идёт быстрее во столько раз; между — по прямой',
        },
      ),
      reach: int({
        min: 0,
        max: 400,
        unit: '%',
        doc: '…и на отдачу: умелый знает, где искать, — добирает охапку дальше от первой находки (items.gatherTiles), на столько процентов дальше при навыке 100',
      }),
      decay: obj(
        {
          graceDays: int({
            min: 0,
            max: 1000,
            unit: 'сут',
            doc: 'навык держится столько суток без практики',
          }),
          perYear: num({ min: 0, max: 100, unit: 'ед.', doc: 'потом убывает на столько за год' }),
          elder: num({
            min: 0,
            max: 100,
            unit: '×',
            doc: 'у стариков физические навыки (physical) убывают во столько раз быстрее',
          }),
        },
        { doc: 'Угасание без практики (GDD §4.6)' },
      ),
      levels: obj(
        {
          apprentice: int({ min: 0, max: 100, doc: 'подмастерье — с' }),
          adept: int({ min: 0, max: 100, doc: 'умелец — с' }),
          master: int({ min: 0, max: 100, doc: 'мастер — с' }),
          legend: int({ min: 0, max: 100, doc: 'легенда — с' }),
        },
        {
          doc: 'Уровни мастерства (GDD §4.6): новичок 0–20, подмастерье 20–50, умелец 50–80, мастер 80–95, легенда 95+',
          check: (value) =>
            value.apprentice < value.adept &&
            value.adept < value.master &&
            value.master < value.legend
              ? null
              : 'уровни должны идти по возрастанию',
        },
      ),
      everyTicks: int({
        min: 1,
        max: 400,
        unit: 'тиков',
        doc: 'Практику и учителей проверяют раз в столько тиков (за всё прошедшее время сразу)',
      }),
    },
    {
      doc: 'Навыки (GDD §4.6, шаг 2.7): рост от практики, задатки, учитель, угасание, влияние на работу',
      check: (value) =>
        value.start.max <= value.talent.ceilingMax
          ? null
          : `начальный навык (${value.start.max}) выше потолка (${value.talent.ceilingMax})`,
    },
  ),
  aging: obj(
    {
      work: decline(
        'Сила старика (GDD §4.3: «скорость и сила падают»): доля работы взрослого — сколько несёт и как скоро делает',
      ),
      speed: decline('Скорость ходьбы старика относительно взрослого'),
      deathFrom: int({
        min: 0,
        max: 150,
        unit: 'лет',
        doc: 'С этого возраста возможна смерть от старости (GDD §4.3: «с 45 лет ежегодный шанс растёт»)',
      }),
      deathChance: num({
        min: 0,
        max: 100,
        unit: '%',
        doc: 'Шанс умереть от старости за год в возрасте deathFrom',
      }),
      deathGrowth: num({
        min: 1,
        max: 3,
        unit: '×',
        doc: 'С каждым следующим годом шанс больше во столько раз (средняя жизнь эпохи 0 — около 35 лет, GDD §4.3)',
      }),
    },
    {
      doc: 'Старость (GDD §4.3, шаг 2.8): слабеют с 50 лет, с 45 — растёт шанс умереть от старости',
    },
  ),
  burial: obj(
    {
      groundTiles: range(
        'Место погребения выбирается за пределами стоянки: на таком расстоянии от её середины, тайлов',
        1,
        30,
      ),
      groundRoom: int({
        min: 1,
        max: 25,
        unit: 'тайлов',
        doc: 'Сколько из 25 тайлов вокруг места погребения (5 × 5) должны быть свободной сушей — место под могилы',
      }),
      plotStep: int({
        min: 1,
        max: 5,
        unit: 'тайлов',
        doc: 'Могилы рядами через столько тайлов (между ними — проход для провожающих)',
      }),
      groundSpread: int({
        min: 1,
        max: 64,
        unit: 'тайлов',
        doc: 'Кладбище заполнилось или ближние участки недостижимы — растёт до стольких тайлов от середины',
      }),
      buryUtility: num({
        min: 0,
        max: 5,
        doc: 'Полезность «похоронить» для взрослого (выше работы, ниже голода и сна ночью)',
      }),
      liftTicks: int({ min: 1, max: 1000, unit: 'тиков', doc: 'Поднять тело' }),
      buryTicks: int({
        min: 1,
        max: 4000,
        unit: 'тиков',
        doc: 'Опустить в землю и насыпать холм с камнем',
      }),
      mournUtility: num({
        min: 0,
        max: 5,
        doc: 'Полезность «проводить» для близких умершего, пока его несут и хоронят',
      }),
      mournTiles: int({
        min: 1,
        max: 10,
        unit: 'тайлов',
        doc: 'Провожающие встают не дальше стольких тайлов от могилы',
      }),
      mournWaitTicks: int({
        min: 1,
        max: 4000,
        unit: 'тиков',
        doc: 'Дольше стольких тиков на похоронах не ждут (тело так и не принесли)',
      }),
      lingerTicks: int({
        min: 0,
        max: 1000,
        unit: 'тиков',
        doc: 'После погребения провожающие стоят у могилы ещё столько',
      }),
      friendRelation: int({
        min: -100,
        max: 100,
        doc: 'Близкие — это родня и знакомые с отношением не ниже этого: они провожают и навещают могилу',
      }),
      visitKin: num({
        min: 0,
        max: 5,
        unit: '×',
        doc: 'Навестить могилу родного: во сколько раз полезнее прогулки (досуг; первый год)',
      }),
      visitFriend: num({ min: 0, max: 5, unit: '×', doc: 'То же — могилу друга' }),
      visitYears: num({
        min: 0,
        max: 100,
        unit: 'лет',
        doc: 'За столько лет горе стихает до visitFloor (после первого года)',
      }),
      visitFloor: num({
        min: 0,
        max: 5,
        unit: '×',
        doc: 'Стихшее горе: множитель к visitKin, visitFriend',
      }),
      visitTicks: obj(
        {
          min: int({ min: 1, max: 1000, unit: 'тиков', doc: 'от' }),
          max: int({ min: 1, max: 1000, unit: 'тиков', doc: 'до' }),
        },
        {
          doc: 'Сколько стоят у могилы',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      freshDays: int({
        min: 0,
        max: 1000,
        unit: 'сут',
        doc: 'Столько суток холм свежий (тёмная земля), потом зарастает травой',
      }),
    },
    {
      doc: 'Погребение и траур (GDD §4.3, шаг 2.8): тело несут к месту погребения, близкие собираются, могила с камнем; потом навещают',
    },
  ),
  kinship: obj(
    {
      depth: int({
        min: 1,
        max: 8,
        unit: 'поколений',
        doc: 'Общих предков ищут на столько поколений вглубь (GDD §4.4: на глубину 4 поколений)',
      }),
      banGeneration: int({
        min: 1,
        max: 20,
        unit: 'поколение',
        doc: 'Запрет близкородственных браков — с этого поколения (GDD §2.5: с третьего; первая пара и странники — первое)',
      }),
      banAbove: num({
        min: 0,
        max: 1,
        doc: 'Брак запрещён, если коэффициент родства больше этого (GDD §4.4: ближе троюродного; троюродные — 1/32 = 0,03125, двоюродные — 1/8, братья и сёстры — 1/2)',
      }),
      frailFeature: id({
        doc: 'Особенность «слабое здоровье» ребёнка близкой родни — запись data/heredity.json (GDD §4.4)',
      }),
      frailFactor: num({
        min: 0,
        max: 10,
        unit: '×',
        doc: 'Шанс ребёнку родни родиться со слабым здоровьем = коэффициент родства родителей × это (брат и сестра — 50 %, двоюродные — 12,5 %)',
      }),
    },
    {
      doc: 'Родство (GDD §4.4, §2.5, шаг 2.9): коэффициент родства по общим предкам, запрет браков с третьего поколения',
    },
  ),
  animals: obj(
    {
      watchTicks: int({ min: 1, max: 100, unit: 'тиков', doc: 'Животные оглядываются раз в' }),
      alertTicks: int({ min: 12, max: 200, unit: 'тиков', doc: 'Насторожившись, смотрят до' }),
      calmTicks: int({
        min: 1,
        max: 1000,
        unit: 'тиков',
        doc: 'После тревоги снова настораживаются не раньше чем через',
      }),
      campPerPerson: num({
        min: 0,
        max: 2,
        unit: 'тайлов',
        doc: 'Чем больше людей, тем дальше от стоянки держится дичь: на каждого жителя (GDD §3.2: стада уходят от шума)',
      }),
      loverFactor: num({
        min: 0.1,
        max: 1,
        unit: '×',
        doc: 'Любителя животных подпускают ближе: во сколько раз',
      }),
      strayPercent: percent('Пришлые появляются, когда вида осталось меньше этой доли предела'),
      leastWater: int({
        min: 1,
        max: 1000,
        unit: 'тайлов',
        doc: 'В водоёме меньше этого рыбы нет',
      }),
      placeTries: int({ min: 1, max: 100, doc: 'Сколько мест стадо примеряет, выбирая пастбище' }),
      shoreTiles: int({
        min: 0,
        max: 20,
        unit: 'тайлов',
        doc: 'Пьют по берегу не дальше от вожака',
      }),
      drinkLeadTicks: int({ min: 0, max: 100, unit: 'тиков', doc: 'Идут к воде до рассвета за' }),
      drinkTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Стоят у воды' }),
    },
    { doc: 'Дикие животные (шаг 3.7, GDD §3.2): общие числа; виды — data/animals.json' },
  ),
  predators: obj(
    {
      lightTiles: num({
        min: 1,
        max: 20,
        unit: 'тайлов',
        doc: 'Круг света горящего костра (в ширину; в глубину — в полтора раза меньше, как на экране): хищник в него не входит (GDD §9.2)',
      }),
      ringTiles: num({
        min: 0.5,
        max: 10,
        unit: 'тайлов',
        doc: 'Стая кружит вокруг света не дальше этого от его края',
      }),
      campTiles: int({
        min: 1,
        max: 40,
        unit: 'тайлов',
        doc: 'Стоянка: кто дальше от костра и один в темноте — на того нападают и при горящем костре (GDD §2.5: лагерь у огня не трогают)',
      }),
      aloneTiles: int({ min: 1, max: 20, unit: 'тайлов', doc: 'Один — это когда ближе никого' }),
      fromYear: int({ min: 1, max: 100, doc: 'Стая подходит к стоянке не раньше этого года' }),
      visitChance: percent('Голодная стая приходит к стоянке зимней ночью'),
      hungry: percent('Приходит, когда сытость стаи ниже'),
      prowlTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Кружит вокруг света' }),
      darkTicks: int({
        min: 0,
        max: 400,
        unit: 'тиков',
        doc: 'Костёр погас: нападают не раньше чем через столько после того, как подошли',
      }),
      raidTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Нападение длится не дольше' }),
      calmDays: int({
        min: 0,
        max: 1000,
        unit: 'дней',
        doc: 'После встречи с людьми обходит их стороной',
      }),
      chaseTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Гонится за добычей не дольше' }),
      chaseTiles: int({ min: 1, max: 64, unit: 'тайлов', doc: 'Чует добычу не дальше' }),
      sparePercent: percent('Не охотится на вид, которого осталось меньше этой доли предела'),
      winterLuck: num({
        min: 0,
        max: 1,
        unit: '×',
        doc: 'Удача охоты зимой: добыча сторожится, снег держит — стая голодает',
      }),
      feastTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Ест добычу' }),
      remainsTicks: int({ min: 1, max: 4000, unit: 'тиков', doc: 'Туша лежит на земле' }),
    },
    {
      doc: 'Хищники (шаг 3.9, GDD §9.2): общие числа; повадки вида — data/animals.json, «Хищник»',
    },
  ),
  danger: obj(
    {
      noticeTiles: num({ min: 1, max: 30, unit: 'тайлов', doc: 'Зверя замечают ближе' }),
      wardPeople: int({
        min: 0,
        max: 100,
        doc: '«Оберег» первых поколений (GDD §2.5): пока жителей меньше…',
      }),
      wardPercent: percent('…смертельный удар зверя оставляет в живых с этим шансом'),
      wardHealth: int({ min: 1, max: 100, doc: '…и с таким здоровьем' }),
      weakFactor: num({
        min: 1,
        max: 5,
        unit: '×',
        doc: 'Ребёнку и старику удар тяжелее во столько раз',
      }),
      stand: num({
        min: 0,
        max: 10,
        doc: 'Встречает зверя тот, чья смелость (черты × копьё) не меньше',
      }),
      spearCourage: num({ min: 1, max: 5, unit: '×', doc: 'С копьём смелее' }),
      runFactor: num({ min: 1, max: 3, unit: '×', doc: 'Бегут быстрее шага' }),
      standTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Стоят с копьём у края света' }),
      hideTicks: int({ min: 1, max: 400, unit: 'тиков', doc: 'Жмутся к огню' }),
      strikeTicks: int({ min: 1, max: 100, unit: 'тиков', doc: 'Удар копьём с замахом' }),
      spearHit: percent('Копьё попадает'),
      skillHit: percent('…и на столько чаще у мастера охоты (навык 100)'),
      handHit: percent('Без копья — головнёй, палкой'),
      strikeLearn: num({ min: 0, max: 10, doc: 'Навык охоты растёт с каждым ударом на' }),
      woundDays: num({
        min: 0.1,
        max: 100,
        unit: 'дней',
        doc: 'Рана в 10 очков здоровья затягивается за',
      }),
      woundPace: num({
        min: 0.1,
        max: 1,
        unit: '×',
        doc: 'Шаг раненого при ране в 50 очков (меньше рана — ближе к обычному)',
      }),
      safety: obj(
        {
          calm: percent('Днём, поодиночке'),
          fire: int({ min: 0, max: 100, doc: 'У горящего костра спокойнее на' }),
          people: int({ min: 0, max: 100, doc: 'Рядом с людьми — на' }),
          peopleTiles: int({ min: 1, max: 20, unit: 'тайлов', doc: '…когда кто-то ближе' }),
          roof: int({ min: 0, max: 100, doc: 'Спящему под крышей — на (шаг 3.3)' }),
          dark: int({ min: 0, max: 100, doc: 'В темноте без огня тревожнее на' }),
          beast: int({ min: 0, max: 100, doc: 'Зверь рядом — на' }),
          wound: int({ min: 0, max: 100, doc: 'Раненому — на' }),
          everyTicks: int({ min: 1, max: 100, unit: 'тиков', doc: 'Чувство меняется раз в' }),
          rise: num({ min: 0.1, max: 100, doc: 'Успокаивается каждый раз не больше чем на' }),
          fall: num({ min: 0.1, max: 100, doc: 'Пугается каждый раз не больше чем на' }),
          scared: percent('Ниже этого страх портит настроение'),
          mood: num({ min: 0, max: 5, doc: 'На сколько за каждое очко ниже' }),
        },
        {
          doc: 'Потребность «безопасность» (GDD §4.2): к чему стремится чувство и как быстро меняется',
        },
      ),
    },
    {
      doc: 'Люди и опасность (шаг 3.9, GDD §9.2, §4.2, §2.5): кто бежит, кто встречает, раны, безопасность',
    },
  ),
  wanderers: obj(
    {
      years: obj(
        {
          min: num({ min: 0, max: 50, unit: 'лет', doc: 'не раньше чем через' }),
          max: num({ min: 0, max: 50, unit: 'лет', doc: 'не позже чем через' }),
        },
        {
          doc: 'Странники приходят после прошлых (или после сотворения мира) не раньше и не позже (GDD §2.5: раз в 2–5 лет)',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      spreadYears: num({
        min: 0.01,
        max: 50,
        unit: 'лет',
        doc: 'После «не раньше» при обычной заметности стоянки ждать их в среднем столько (с каждым днём шанс один и тот же)',
      }),
      group: obj(
        {
          one: int({ min: 0, max: 100, doc: 'один' }),
          two: int({ min: 0, max: 100, doc: 'двое' }),
          three: int({ min: 0, max: 100, doc: 'трое' }),
        },
        {
          doc: 'Сколько их приходит — веса (GDD §2.5: 1–3 чужака)',
          check: (value) =>
            value.one + value.two + value.three > 0 ? null : 'хотя бы один вес больше нуля',
        },
      ),
      age: range('Возраст странника, лет', 0, 80),
      noFire: num({
        min: 0,
        max: 1,
        unit: '×',
        doc: 'Заметность стоянки, когда костёр не горит (GDD §2.5: дым виден издалека)',
      }),
      perPerson: num({
        min: 0,
        max: 1,
        unit: '×',
        doc: 'Заметность растёт на столько с каждым жителем сверх первых двоих (GDD §2.5: число людей)',
      }),
      mostVisible: num({ min: 1, max: 10, unit: '×', doc: 'Заметность не больше этого' }),
      tightAppeal: num({
        min: 0,
        max: 1,
        unit: '×',
        doc: 'Шанс прихода, когда земле «тесно» (урожай на рот меньше family.landTightYears): голодная стоянка не притягивает (GDD §4.9, шаг 2.12); срок «непременно через years.max» тогда не действует',
      }),
      famineAppeal: num({
        min: 0,
        max: 1,
        unit: '×',
        doc: 'Шанс прихода, если в стоянке кто-то умер от голода за последние hungerYears лет (шаг 2.12)',
      }),
      hungerYears: num({
        min: 0,
        max: 50,
        unit: 'лет',
        doc: 'Столько лет после смерти от голода стоянка «голодная» для странников',
      }),
      strangerRelation: num({
        min: -100,
        max: 100,
        doc: 'Отношения местных с пришедшим поначалу (GDD §8.7: «чужак — сначала сторонятся»)',
      }),
      companions: num({
        min: -100,
        max: 100,
        doc: 'Отношения пришедших вместе друг с другом',
      }),
      strangerYears: num({
        min: 0,
        max: 50,
        unit: 'лет',
        doc: 'Столько лет пришедший — «чужак» для тех, с кем ещё не сблизился (слово в карточке)',
      }),
      welcomeTiles: int({
        min: 1,
        max: 20,
        unit: 'тайлов',
        doc: 'Странника принимают, когда он подошёл к середине стоянки на столько тайлов',
      }),
    },
    {
      doc: 'Странники (GDD §2.5, §4.9, шаг 2.9): приходят с края карты к костру, приносят новую кровь',
    },
  ),
  journal: obj(
    {
      keepYears: int({
        min: 0,
        max: 1000,
        unit: 'лет',
        doc: 'Будничные записи (время суток, погода, светлячки, еда, разговоры без ссор, визиты к могилам) хранятся целиком столько полных лет, потом остаётся только их число за год',
      }),
    },
    {
      doc: 'Журнал событий (шаг 2.10, ADR-044): вехи жизни хранятся всегда, будни — сводкой',
    },
  ),
  mood: obj(
    {
      needs: obj(
        {
          food: num({ min: 0, max: 10, doc: 'сытость' }),
          water: num({ min: 0, max: 10, doc: 'жажда' }),
          sleep: num({ min: 0, max: 10, doc: 'сон' }),
          warmth: num({ min: 0, max: 10, doc: 'тепло' }),
          social: num({ min: 0, max: 10, doc: 'общение' }),
          leisure: num({ min: 0, max: 10, doc: 'досуг' }),
        },
        {
          doc: 'Настроение (GDD §4.2) = взвешенное среднее потребностей (0–100) с этими весами + воспоминания; черты (весёлый, угрюмый) умножают итог',
        },
      ),
      memories: obj(
        {
          union: moodMemory('Сошлись, стали жить вместе'),
          child: moodMemory('Родился ребёнок (GDD: «родился сын +15 на год»)'),
          lossKin: moodMemory(
            'Умер близкий: мать, отец, супруг(а), ребёнок (GDD: «умерла мать −20 на сезон»)',
          ),
          loss: moodMemory('Умер знакомый'),
          nearDeath: moodMemory('Чуть не умер'),
          fainted: moodMemory('Упал без сил'),
          firstFire: moodMemory('Развёл первый костёр стоянки'),
          mauled: moodMemory('Ранен зверем (шаг 3.9)'),
          slayer: moodMemory('Одолел зверя (шаг 3.9)'),
        },
        { doc: 'Воспоминания-модификаторы (GDD §4.2): пока память свежа, прибавляют или отнимают' },
      ),
      neutral: int({
        min: 0,
        max: 100,
        doc: 'Ровное настроение: выше — работа спорится, ниже — валится из рук',
      }),
      work: int({
        min: 0,
        max: 100,
        unit: '%',
        doc: 'Скорость работы (GDD §4.2: ±25 %): при настроении 100 — быстрее на столько, при 0 — медленнее; рост навыков — так же',
      }),
    },
    {
      doc: 'Настроение (GDD §4.2, шаг 2.7): из потребностей и воспоминаний; влияет на скорость работы и учения',
    },
  ),
  wear: obj(
    {
      perStep: num({
        min: 0.01,
        max: 100,
        doc: 'Сколько износа добавляет тайлу один проход жителя (GDD §6.1 — 1; у нас ходят втрое реже, ADR-052)',
      }),
      decayPercent: num({
        min: 0,
        max: 100,
        unit: '%',
        doc: 'Сколько износа зарастает за сутки (GDD §6.1)',
      }),
      most: num({ min: 1, max: 650, doc: 'Больше этого износ не растёт' }),
      keepShare: num({
        min: 0.1,
        max: 1,
        doc: 'Покрытие зарастает, когда износ упал ниже этой доли его порога (data/covers.json), — чтобы тропа не мигала у самого порога',
      }),
      noBuildAbove: num({
        min: 0,
        max: 650,
        doc: 'На тайлах с износом больше этого строить нельзя: дорога защищена (GDD §6.1, п. 5)',
      }),
      graveTiles: int({
        min: 0,
        max: 5,
        unit: 'тайлов',
        doc: 'Вокруг могил земля не протаптывается: тропа не идёт через кладбище',
      }),
    },
    { doc: 'Износ земли и тропы (шаг 3.6, GDD §6.1); стадии покрытия — data/covers.json' },
  ),
  weather: obj(
    {
      seasonTemp: seasons('Температура сезона (средняя за сутки в ясную погоду)', '°', -50, 50),
      phaseTemp: phases('К ней прибавляется по времени суток', '°', -30, 30),
      kindTemp: weathers('…и по погоде', '°', -30, 30),
      spellTicks: obj(
        {
          min: int({ min: 1, max: 100_000, unit: 'тиков', doc: 'от' }),
          max: int({ min: 1, max: 100_000, unit: 'тиков', doc: 'до' }),
        },
        {
          doc: 'Погода держится столько тиков, потом меняется (может остаться той же)',
          check: (value) =>
            value.min <= value.max ? null : `«от» (${value.min}) больше, чем «до» (${value.max})`,
        },
      ),
      chances: obj(
        {
          spring: weathers('весна', '', 0, 1000),
          summer: weathers('лето', '', 0, 1000),
          autumn: weathers('осень', '', 0, 1000),
          winter: weathers('зима', '', 0, 1000),
        },
        {
          doc: 'Какая погода придёт следом — веса по сезонам (дождь и снег — только после облаков: из ясной погоды сначала набегают тучи)',
          check: (value) => {
            for (const season of SEASON_IDS) {
              const weights = value[season];
              if (weights.clear + weights.cloudy + weights.rain + weights.snow <= 0) {
                return `${SEASON_NAMES[season]}: все веса нулевые`;
              }
            }
            return null;
          },
        },
      ),
    },
    {
      doc: 'Погода и температура (GDD §3.2, шаг 1.10): температура = сезон + время суток + погода',
    },
  ),
  map: obj(
    {
      width: int({ min: 16, max: 1024, unit: 'тайлов', doc: 'Ширина карты' }),
      height: int({ min: 16, max: 1024, unit: 'тайлов', doc: 'Высота карты' }),
      chunkSize: int({
        min: 8,
        max: 128,
        unit: 'тайлов',
        doc: 'Сторона чанка: карта рисуется и кешируется квадратами (GDD §2.2)',
      }),
      lakePercent: int({
        min: 0,
        max: 100,
        unit: '%',
        doc: 'Доля миров с озером вместо реки, пересекающей карту',
      }),
      forestPercent: int({ min: 5, max: 80, unit: '%', doc: 'Доля суши под лесом' }),
      bushes: range('Ягодных кустов на опушках (гарантия — не меньше нижнего числа)', 1, 200),
      boulders: range('Валунов', 0, 100),
      forage: range('Подножного корма — лещины и кореньев у опушек (шаг 1.10)', 0, 200),
      meadowDecorPercent: int({
        min: 0,
        max: 50,
        unit: '%',
        doc: 'Цветы и высокая трава: доля свободных тайлов луга',
      }),
      camp: obj(
        {
          size: int({ min: 3, max: 15, unit: 'тайлов', doc: 'сторона' }),
          waterDistance: int({ min: 1, max: 40, unit: 'тайлов', doc: 'до воды не дальше' }),
          forestDistance: int({ min: 1, max: 40, unit: 'тайлов', doc: 'до леса не дальше' }),
        },
        {
          doc: 'Сухое место под стоянку — квадрат суши без препятствий у воды и леса (GDD §3.1, п. 9)',
        },
      ),
    },
    {
      doc: 'Карта (GDD §2.2, §3.1, §3.3)',
      check: ({ width, height, chunkSize }) =>
        width % chunkSize === 0 && height % chunkSize === 0
          ? null
          : `стороны карты (${width}×${height}) должны делиться на сторону чанка (${chunkSize})`,
    },
  ),
});

export type Balance = Infer<typeof balanceSchema>;

// ── resources.json ─────────────────────────────────────────────────────────────────────────

/** Categories of resources (GDD §5.2). Mechanics depend on them: food is eaten. */
export const RESOURCE_CATEGORIES = ['food', 'material', 'product'] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

const resourcesSchema = table({
  id: id({ doc: 'Идентификатор: snake_case латиницей, на него ссылаются код и другие таблицы' }),
  name: text({ maxLength: 40, doc: 'Название для игрока' }),
  category: oneOf(RESOURCE_CATEGORIES, {
    names: { food: 'еда', material: 'материал', product: 'изделие' },
    doc: 'Категория (GDD §5.2)',
  }),
  era: int({
    min: 0,
    max: 5,
    doc: 'Эпоха, с которой ресурс встречается: 0 — стоянка … 5 — цивилизация',
  }),
  stack: int({
    min: 1,
    max: 1000,
    unit: 'шт.',
    doc: 'Стопка: столько лежит на одном тайле и столько уносят руки (GDD §5.1). Еда считается в рационах (§13.2)',
  }),
  spoilDays: nullable(
    num({
      min: 0.25,
      max: 1000,
      unit: 'сут',
      doc: 'Через сколько суток портится под навесом (GDD §5.1, §13.2)',
    }),
    'не портится',
  ),
  sprite: external(EXTERNAL_KINDS.sprite, 'спрайт', {
    doc: 'Спрайт: как стопка выглядит на земле, он же значок',
  }),
  pile: nullable(
    external(EXTERNAL_KINDS.sprite, 'спрайт', {
      doc: 'Как стопка выглядит в куче у стоянки: спрайт со ступенями размера — анимации small, medium и idle (полная стопка)',
    }),
    'в куче — тот же значок, сложенный по одному на каждую треть стопки',
  ),
  carry: nullable(
    external(EXTERNAL_KINDS.sprite, 'спрайт', {
      doc: 'Как ношу держат в руках: спрайт поверх жителя (руки — перекраска кожи жителя), точка привязки — на линии плеч',
    }),
    'в руках — значок ресурса над головой',
  ),
});

export type Resource = Infer<typeof resourcesSchema>[number];

// ── terrain.json ───────────────────────────────────────────────────────────────────────────

const terrainSchema = table(
  {
    id: id({ doc: 'Идентификатор типа земли' }),
    name: text({ maxLength: 40, doc: 'Название для игрока' }),
    look: external(EXTERNAL_KINDS.terrainLook, 'вид земли', {
      doc: 'Как земля выглядит: id вида из TERRAIN_LOOKS (src/art/terrain.ts) — тайлы, вариации, переходы',
    }),
    walkable: bool({ doc: 'Можно ли по ней ходить' }),
    speed: nullable(
      num({
        min: 0.1,
        max: 3,
        unit: '×',
        doc: 'Скорость ходьбы относительно травы: ×1 — тайл за walkTicksPerTile тиков (GDD §6.1)',
      }),
      'непроходимо',
    ),
  },
  {
    check: ({ walkable, speed }) => {
      if (walkable && speed === null) return 'у проходимой земли нужна скорость (speed)';
      if (!walkable && speed !== null) return 'у непроходимой земли скорость — null';
      return null;
    },
  },
);

export type Terrain = Infer<typeof terrainSchema>[number];

// ── covers.json ────────────────────────────────────────────────────────────────────────────

/** Where a cover may lie (step 3.6): everywhere; on the ways outside the camp; on the camp itself. */
export const COVER_PLACES = ['anywhere', 'ways', 'camp'] as const;

const coversSchema = table(
  {
    id: id({ doc: 'Идентификатор покрытия' }),
    name: text({ maxLength: 40, doc: 'Название для игрока' }),
    look: nullable(
      external(EXTERNAL_KINDS.coverLook, 'вид покрытия', {
        doc: 'Как покрытие выглядит: id вида из COVER_LOOKS (src/art/trails.ts)',
      }),
      'земля видна как есть',
    ),
    from: num({
      min: 0,
      max: 600,
      doc: 'С какого износа тайла появляется (GDD §6.1); первая строка — нетронутая земля, 0',
    }),
    place: oneOf(COVER_PLACES, {
      names: { anywhere: 'везде', ways: 'вне стоянки', camp: 'на стоянке' },
      doc: 'Где бывает: на стоянке, где сидят и спят у огня, троп нет — есть вытоптанная площадка',
    }),
    speed: num({
      min: 0.1,
      max: 3,
      unit: '×',
      doc: 'Во сколько раз идти быстрее, чем по той же земле без покрытия (GDD §6.1)',
    }),
    wetSpeed: num({
      min: 0.1,
      max: 3,
      unit: '×',
      doc: 'То же в дождь: дорогу развозит (GDD §6.1)',
    }),
    bare: bool({ doc: 'Голая земля: цветы и высокая трава на тайле вытоптаны' }),
  },
  { check: ({ look, bare }) => (bare && look === null ? 'у голой земли нужен вид (look)' : null) },
);

/** A cover of a tile by its wear (step 3.6, GDD §6.1): trampled grass, a trail, a road. */
export type Cover = Infer<typeof coversSchema>[number];

// ── objects.json ───────────────────────────────────────────────────────────────────────────

/**
 * Where the map generator puts an object (src/sim/mapgen.ts): in the forest, at its edge (berry
 * bushes), scattered over the land (boulders), on meadows (flowers). Mechanics depend on it.
 */
export const OBJECT_PLACES = ['forest', 'edge', 'scatter', 'meadow', 'forage'] as const;
export type ObjectPlace = (typeof OBJECT_PLACES)[number];

const objectsSchema = table(
  {
    id: id({ doc: 'Идентификатор вида объекта; объекты на карте ссылаются на него' }),
    name: text({ maxLength: 40, doc: 'Название для игрока' }),
    sprite: external(EXTERNAL_KINDS.sprite, 'спрайт', {
      doc: 'Спрайт: как объект выглядит на карте',
    }),
    walkable: bool({
      doc: 'Можно ли пройти через тайл с этим объектом (цветы — да, дерево — нет)',
    }),
    states: list(id({ doc: 'Состояние' }), {
      min: 1,
      max: 16,
      doc: 'Состояния объекта, первое — начальное. Состояние рисуется анимацией спрайта с тем же именем (ягодный куст: ripe — с ягодами, empty — пустой), а если такой нет — первой анимацией; trodden — вытоптан на тропе, не виден',
    }),
    place: nullable(
      oneOf(OBJECT_PLACES, {
        names: {
          forest: 'лес',
          edge: 'опушка',
          scatter: 'россыпь',
          meadow: 'луг',
          forage: 'корм у опушки',
        },
        doc: 'Где объект появляется при сотворении карты',
      }),
      'не появляется при сотворении карты',
    ),
    weight: int({
      min: 0,
      max: 1000,
      doc: 'Как часто среди объектов того же места: дубов 56 на 26 берёз. 0 — если место не задано',
    }),
    harvest: nullable(
      obj(
        {
          food: ref('resources', { doc: 'Какая еда (ресурс категории «еда»)' }),
          rations: num({
            min: 0.25,
            max: 1000,
            unit: 'рационов',
            doc: 'Урожай за год (шаг 1.11): столько наливается на объекте в сезон созревания, долями по дням',
          }),
          empty: id({ doc: 'Состояние, когда всё собрано (одно из states)' }),
          seasons: list(oneOf(SEASON_IDS, { names: SEASON_NAMES, doc: 'Сезон' }), {
            min: 1,
            max: 4,
            doc: 'В какие сезоны еду можно собрать (шаг 1.10); в начале другого сезона несобранное осыпается (шаг 1.11)',
          }),
          ripens: oneOf(SEASON_IDS, {
            names: SEASON_NAMES,
            doc: 'Сезон созревания (шаг 1.11): в начале каждого его дня наливается доля годового урожая; в его первый день прошлогодний остаток осыпается',
          }),
        },
        {
          doc: 'Еда, которую собирают и съедают на месте (шаг 1.4): малина — ягоды; плодоносит раз в год (шаг 1.11)',
        },
      ),
      'с объекта нечего собрать',
    ),
    litter: nullable(
      obj(
        {
          resource: ref('resources', { doc: 'Что падает (ресурс)' }),
          max: int({
            min: 1,
            max: 100,
            unit: 'шт.',
            doc: 'Сколько падает за раз: от 1 до стольких',
          }),
          everyDays: num({
            min: 1,
            max: 10_000,
            unit: 'сут',
            doc: 'В среднем раз в столько суток с одного объекта (если рядом есть свободный тайл)',
          }),
        },
        {
          doc: 'Что падает с объекта на соседний свободный тайл (шаг 1.7): дубы и берёзы роняют ветки',
        },
      ),
      'ничего не роняет',
    ),
  },
  {
    check: ({ states, place, weight, harvest }) => {
      if (new Set(states).size !== states.length) return 'состояния повторяются';
      if (place === null && weight !== 0) return 'вес без места (place) — должен быть 0';
      if (place !== null && weight === 0) return 'у объекта с местом (place) вес больше 0';
      if (harvest !== null && !states.includes(harvest.empty)) {
        return `состояние «${harvest.empty}» (harvest.empty) не из списка states: ${states.join(', ')}`;
      }
      if (harvest !== null && new Set(harvest.seasons).size !== harvest.seasons.length) {
        return 'сезоны harvest.seasons повторяются';
      }
      if (harvest !== null && !(harvest.seasons as readonly string[]).includes(harvest.ripens)) {
        return `сезон созревания «${harvest.ripens}» (harvest.ripens) не из сезонов сбора: ${harvest.seasons.join(', ')}`;
      }
      if (harvest !== null && harvest.empty === states[0]) {
        return `harvest.empty не может быть начальным состоянием «${states[0]}» — объект появляется с едой`;
      }
      return null;
    },
  },
);

export type MapObjectDef = Infer<typeof objectsSchema>[number];

// ── names.json ─────────────────────────────────────────────────────────────────────────────

/** A syllable of a name: a few Cyrillic letters. */
const syllable = (doc: string) => text({ maxLength: 12, doc });

const namesSchema = table(
  {
    id: id({ doc: 'Идентификатор культурного набора имён (GDD §8.6)' }),
    name: text({ maxLength: 40, doc: 'Чьи это имена — для игрока' }),
    roots: list(syllable('корень с большой буквы: «Рад»'), {
      min: 2,
      doc: 'Корни имён: имя — корень и окончание («Рад» + «омир» = Радомир)',
    }),
    male: list(syllable('окончание: «омир»'), { min: 2, doc: 'Окончания мужских имён' }),
    female: list(syllable('окончание: «ава»'), { min: 2, doc: 'Окончания женских имён' }),
    skip: list(syllable('имя целиком'), {
      doc: 'Имена, которые не даются: сочетания, которые звучат плохо',
    }),
  },
  {
    check: ({ roots, male, female }) => {
      const repeated = [roots, male, female].flatMap((part) =>
        part.filter((item, index) => part.indexOf(item) !== index),
      );
      if (repeated.length > 0) return `слоги повторяются: ${repeated.join(', ')}`;
      const lower = roots.filter((root) => root.charAt(0) !== root.charAt(0).toUpperCase());
      return lower.length > 0
        ? `корни должны начинаться с большой буквы: ${lower.join(', ')}`
        : null;
    },
  },
);

export type NameSet = Infer<typeof namesSchema>[number];

// ── looks.json ─────────────────────────────────────────────────────────────────────────────

/**
 * The visible genes of a villager (GDD §4.4) and how each is inherited — mechanics, so here, not
 * in the table: `blend` — the mean of the parents ± a step (the variants in the file go along a
 * scale: light → dark, short → tall); `dominance` — two alleles, one from each parent, the one
 * nearer the top of the file shows (the variants go from the most dominant to the most hidden).
 */
export const LOOK_GENES = ['skin', 'hair', 'eyes', 'height', 'build'] as const;
export type LookGene = (typeof LOOK_GENES)[number];
export const GENE_MODELS: Readonly<Record<LookGene, 'blend' | 'dominance'>> = {
  skin: 'blend',
  hair: 'dominance',
  eyes: 'dominance',
  height: 'blend',
  build: 'blend',
};

const looksSchema = table({
  id: id({ doc: 'Идентификатор варианта признака' }),
  gene: oneOf(LOOK_GENES, {
    names: { skin: 'кожа', hair: 'волосы', eyes: 'глаза', height: 'рост', build: 'сложение' },
    doc: 'Какой это признак. Порядок вариантов в файле важен: кожа, рост, сложение — по шкале (ребёнку — среднее родителей); волосы и глаза — от самого сильного аллеля к самому скрытому',
  }),
  name: text({
    maxLength: 30,
    doc: 'Название для игрока, в согласии со словом признака: «волосы рыжие», «рост высокий»',
  }),
  ramp: nullable(
    external(EXTERNAL_KINDS.ramp, 'рампа палитры', {
      doc: 'Цвет на спрайте: рампа палитры, в которую перекрашиваются кожа или волосы жителя',
    }),
    'на спрайте пока не виден (полный конструктор внешности — шаг 5.4)',
  ),
  weight: int({
    min: 0,
    max: 1000,
    doc: 'Как часто вариант (аллель) встречается у пришедших со стороны — вес среди вариантов признака',
  }),
});

export type LookVariant = Infer<typeof looksSchema>[number];

// ── heredity.json ──────────────────────────────────────────────────────────────────────────

/** Rare marks (by which a family is known through the generations) and heritable features. */
export const HEREDITY_KINDS = ['mark', 'feature'] as const;
/**
 * What a heritable feature already changes (step 2.5); `none` — it waits for its system (`waits`).
 * `conception`, `twins` — the mother's chances of conceiving and of twins; `child_death` — the
 * villager's own childhood mortality; `old_age` (step 2.8) — its chance to die of old age.
 */
export const HEREDITY_EFFECTS = ['none', 'conception', 'twins', 'child_death', 'old_age'] as const;
export type HeredityEffect = (typeof HEREDITY_EFFECTS)[number];

const heredityFactor = num({
  min: 0,
  max: 10,
  unit: '×',
  doc: 'Во сколько раз меняет то, на что влияет (1 — пока ни на что)',
});

const heredityChance = int({
  min: 0,
  max: 100,
  unit: '%',
  doc: 'Шанс у пришедшего со стороны, и у ребёнка, которому не досталась от родителей (GDD §4.4: приметы — 2–5 %)',
});

const heredityInherit = int({
  min: 0,
  max: 100,
  unit: '%',
  doc: 'Шанс перейти ребёнку от каждого родителя, у которого она есть (GDD §4.4: приметы — 50 %, особенности — 30–50 %)',
});

const heredityWaits = nullable(
  text({ maxLength: 60, doc: 'Какую систему ждёт: на что повлияет, когда та появится' }),
  'уже действует',
);

const heredityAffects = oneOf(HEREDITY_EFFECTS, {
  names: {
    none: 'пока ни на что',
    conception: 'зачатие (у матери)',
    twins: 'близнецы (у матери)',
    child_death: 'детская смертность',
    old_age: 'смерть от старости',
  },
  doc: 'На что влияет сейчас',
});

const heredityName = text({ maxLength: 30, doc: 'Название для игрока' });

const heredityKind = oneOf(HEREDITY_KINDS, {
  names: { mark: 'особая примета', feature: 'наследственная особенность' },
  doc: 'Особая примета (видна, по ней узнают род) или наследственная особенность',
});

const heredityId = id({ doc: 'Идентификатор приметы или особенности' });

const hereditySchema = table(
  {
    id: heredityId,
    kind: heredityKind,
    name: heredityName,
    chance: heredityChance,
    inherit: heredityInherit,
    affects: heredityAffects,
    factor: heredityFactor,
    waits: heredityWaits,
  },
  {
    check: ({ affects, factor, waits }) => {
      if (affects === 'none' && factor !== 1)
        return 'то, что ни на что не влияет, — с множителем 1';
      if (affects === 'none' && waits === null)
        return 'ни на что не влияет — напишите, чего ждёт (waits)';
      if (affects !== 'none' && waits !== null) return 'уже действует — waits должно быть null';
      return null;
    },
  },
);

export type Heredity = Infer<typeof hereditySchema>[number];

// ── traits.json ────────────────────────────────────────────────────────────────────────────

/** The groups of traits of GDD §4.5. */
export const TRAIT_GROUPS = [
  'work',
  'mind',
  'social',
  'courage',
  'values',
  'ambition',
  'special',
] as const;
export type TraitGroup = (typeof TRAIT_GROUPS)[number];

/**
 * The activities of the mind (src/sim/minds.ts `ACTIVITY`, but `order`) — what traits weigh and
 * skills are practised by. The list is checked against the mind's by src/sim/traits.test.ts.
 */
export const MIND_ACTIVITIES = [
  'rest',
  'sleep',
  'eat',
  'drink',
  'haul',
  'kindle',
  'stoke',
  'sit',
  'warm',
  'scout',
  'store',
  'talk',
  'roam',
  'play',
  'follow',
  'feed',
  'bury',
  'mourn',
  'visit',
  'supply',
  'craft',
  'equip',
  'timber',
  'build',
] as const;
export type MindActivity = (typeof MIND_ACTIVITIES)[number];

/** Those of them the board of needs hands out (step 3.2, src/sim/board.ts): work for the settlement. */
export const WORK_ACTIVITIES = [
  'haul',
  'store',
  'scout',
  'supply',
  'craft',
  'equip',
  'timber',
  'build',
] as const satisfies readonly MindActivity[];
export type WorkActivity = (typeof WORK_ACTIVITIES)[number];

/**
 * What a trait weighs (step 2.6): the utility of an activity of src/sim/minds.ts (`character` —
 * the factor «character» of GDD §2.3), or `roam_reach` — how far one strolls; with step 2.7 —
 * `mood` (a factor of the mood, GDD §4.2) and `learning` (how fast its skills grow); with step 3.9 —
 * `courage` (who faces a beast and who runs, src/sim/alarm.ts).
 */
export const TRAIT_TARGETS = [
  ...MIND_ACTIVITIES,
  'roam_reach',
  'mood',
  'learning',
  'courage',
] as const;
export type TraitTarget = (typeof TRAIT_TARGETS)[number];

/** Events of a childhood that shape a trait (GDD §4.5): hunger, the loss of a parent. */
export const CHILDHOOD_EVENTS = ['hunger', 'orphan'] as const;
export type ChildhoodEvent = (typeof CHILDHOOD_EVENTS)[number];

const traitsSchema = table(
  {
    id: id({ doc: 'Идентификатор черты' }),
    name: text({ maxLength: 30, doc: 'Название для игрока о мужчине: «трудолюбивый»' }),
    nameF: text({ maxLength: 30, doc: '…о женщине: «трудолюбивая»' }),
    noun: text({
      maxLength: 30,
      doc: 'Существительное для ленты: «перенял от отца трудолюбие» — в винительном падеже то же, что в именительном',
    }),
    group: oneOf(TRAIT_GROUPS, {
      names: {
        work: 'труд',
        mind: 'ум',
        social: 'общение',
        courage: 'смелость',
        values: 'ценности',
        ambition: 'амбиции',
        special: 'особые',
      },
      doc: 'Группа черт (GDD §4.5); ценности и общение решают совместимость двоих (GDD §4.7)',
    }),
    opposite: nullable(
      ref('traits', { doc: 'Черта-антагонист: двух сразу не бывает' }),
      'нет пары',
    ),
    weight: int({
      min: 0,
      max: 1000,
      doc: 'Как часто выпадает случайно (вес среди черт); 0 — только приобретается',
    }),
    formedBy: list(
      oneOf(CHILDHOOD_EVENTS, {
        names: { hunger: 'голод в детстве', orphan: 'потеря родителя' },
      }),
      { doc: 'Какие события детства могут её сложить (GDD §4.5)' },
    ),
    effects: list(
      obj({
        on: oneOf(TRAIT_TARGETS, {
          doc: 'Занятие (его полезность), roam_reach — как далеко уходит гулять, mood — настроение (множитель), learning — скорость роста навыков, courage — смелость перед зверем',
        }),
        factor: num({ min: 0, max: 10, unit: '×', doc: 'Множитель' }),
      }),
      { doc: 'На что влияет: множитель «характер» полезности занятий (GDD §2.3)' },
    ),
    harmony: num({
      min: -1,
      max: 1,
      doc: 'Что прибавляет к совместимости каждого разговора с её носителем (весёлый +, вспыльчивый −)',
    }),
    hint: text({ maxLength: 60, doc: 'Чем проявляется, для карточки и сцены data' }),
    waits: nullable(
      text({ maxLength: 60, doc: 'Какую систему ждёт: на что повлияет, когда та появится' }),
      'уже действует',
    ),
  },
  {
    check: ({ effects, harmony, waits }) => {
      const acts = effects.length > 0 || harmony !== 0;
      if (!acts && waits === null) return 'ни на что не влияет — напишите, чего ждёт (waits)';
      if (acts && waits !== null) return 'уже действует — waits должно быть null';
      return null;
    },
  },
);

export type TraitDef = Infer<typeof traitsSchema>[number];

// ── skills.json ────────────────────────────────────────────────────────────────────────────

/** The hidden talents of GDD §4.4 (src/sim/genetics.ts `TALENTS`): the ceiling and speed of skills. */
export const TALENT_IDS = ['strength', 'agility', 'mind', 'stamina', 'charm'] as const;
export type TalentId = (typeof TALENT_IDS)[number];

const skillsSchema = table(
  {
    id: id({ doc: 'Идентификатор навыка' }),
    name: text({ maxLength: 30, doc: 'Название для игрока: «собирательство»' }),
    nameIn: text({
      maxLength: 40,
      doc: 'С предлогом в предложном падеже, для ленты: «стал умельцем в собирательстве»',
    }),
    talent: oneOf(TALENT_IDS, {
      names: {
        strength: 'Сила',
        agility: 'Ловкость',
        mind: 'Ум',
        stamina: 'Выносливость',
        charm: 'Обаяние',
      },
      doc: 'Ведущий задаток: потолок и скорость роста навыка (GDD §4.4)',
    }),
    physical: bool({ doc: 'Физический навык: в старости угасает быстро (GDD §4.6)' }),
    activities: list(oneOf(MIND_ACTIVITIES, { doc: 'Занятие разума (src/sim/minds.ts)' }), {
      doc: 'Какие занятия его упражняют — и идут быстрее у умелого',
    }),
    hint: text({ maxLength: 80, doc: 'Чем проявляется, для карточки и сцены data' }),
    waits: nullable(
      text({ maxLength: 60, doc: 'Какую систему ждёт: какие занятия его упражнять будут' }),
      'уже действует',
    ),
  },
  {
    check: ({ activities, waits }) => {
      if (activities.length === 0 && waits === null)
        return 'его ничто не упражняет — напишите, чего ждёт (waits)';
      if (activities.length > 0 && waits !== null) return 'уже действует — waits должно быть null';
      return null;
    },
  },
);

export type SkillDef = Infer<typeof skillsSchema>[number];

// ── chronicle.json ─────────────────────────────────────────────────────────────────────────

/** Levels of importance of the chronicle (GDD §11.4): everyday life, notable, epochal. */
export const CHRONICLE_LEVELS = ['daily', 'notable', 'epochal'] as const;
export type ChronicleLevel = (typeof CHRONICLE_LEVELS)[number];

/**
 * Words a template of the chronicle may hold (src/ui/chronicle.ts fills them): `{name}` — who it is
 * about, `{other}` — the second one, `{names}` — a list, `{parents}`, `{age}`, `{reason}`, `{need}`,
 * `{note}` (twins, a gift, frail), `{mourners}`, `{level}`, `{skill}`, `{count}`, `{animals}` (step 3.7:
 * what happened to a species — data/animals.json). `{a|b}` — the word
 * by the sex of `{name}`: the first for a man, the second for a woman.
 */
export const CHRONICLE_WORDS = [
  'name',
  'other',
  'names',
  'parents',
  'age',
  'reason',
  'need',
  'note',
  'mourners',
  'level',
  'skill',
  'count',
  'item',
  'animals',
  'building',
  'builders',
] as const;

/** A wrong `{…}` in a template, or null. */
function templateProblem(template: string): string | null {
  const open = (template.match(/\{/g) ?? []).length;
  const close = (template.match(/\}/g) ?? []).length;
  if (open !== close) return 'скобки { } не парные';
  for (const [, inner] of template.matchAll(/\{([^{}]*)\}/g)) {
    if (inner!.includes('|')) {
      if (inner!.split('|').length !== 2)
        return `«{${inner}}»: нужно ровно два варианта — «{муж|жен}»`;
      continue;
    }
    if (!(CHRONICLE_WORDS as readonly string[]).includes(inner!)) {
      return `неизвестное слово «{${inner}}»; можно: ${CHRONICLE_WORDS.map((w) => `{${w}}`).join(', ')}`;
    }
  }
  return null;
}

const chronicleSchema = table(
  {
    id: id({ doc: 'Вид записи летописи (src/ui/chronicle.ts решает, какое событие какого вида)' }),
    level: oneOf(CHRONICLE_LEVELS, {
      names: { daily: 'быт', notable: 'значимое', epochal: 'эпохальное' },
      doc: 'Уровень важности (GDD §11.4): фильтр летописи',
    }),
    milestone: bool({ doc: 'Веха (GDD §11.5): запись выделена золотом' }),
    text: text({
      maxLength: 120,
      doc: 'Шаблон: {name}, {other}, {names}, {parents}, {age}, {reason}, {need}, {note}, {mourners}, {level}, {skill}, {count}, {item}, {animals}, {building}, {builders}; {муж|жен} — слово по полу {name}',
    }),
  },
  {
    check: ({ text: template }) => templateProblem(template),
  },
);

export type ChronicleKind = Infer<typeof chronicleSchema>[number];

// ── animals.json ───────────────────────────────────────────────────────────────────────────

/** Where animals live: on the land one can walk, in lakes and rivers. */
export const HABITATS = ['land', 'water'] as const;

const animalSprite = (doc: string) => external(EXTERNAL_KINDS.sprite, 'спрайт', { doc });
const inOrder = (min: number, max: number) =>
  min <= max ? null : `«от» (${min}) больше, чем «до» (${max})`;

/** What a predator's victim dies of (a member of `DEATH_REASONS`, src/sim/events.ts). */
export const BEAST_DEATHS = ['wolf', 'bear'] as const;

const predatorSchema = nullable(
  obj(
    {
      death: oneOf(BEAST_DEATHS, {
        names: { wolf: 'загрыз волк', bear: 'задрал медведь' },
        doc: 'Причина смерти того, кого убил',
      }),
      hunts: list(ref('animals'), { doc: 'на кого охотится' }),
      hungerDays: num({ min: 0.5, max: 100, unit: 'дней', doc: 'сытости хватает на' }),
      huntsBelow: percent('охотится, когда сытость ниже'),
      kill: percent('бросок удачен'),
      meal: int({ min: 1, max: 100, doc: 'добыча прибавляет сытости' }),
      avoids: num({ min: 0, max: 40, unit: 'тайлов', doc: 'уходит от человека ближе' }),
      raids: bool({ doc: 'голодной зимой идёт к стоянке' }),
      sleepsWinter: bool({ doc: 'спит зимой в берлоге' }),
      temper: percent('встретив человека вплотную, не уходит, а бросается'),
      bite: obj(
        {
          chance: percent('достаёт'),
          min: int({ min: 1, max: 100, doc: 'здоровья от' }),
          max: int({ min: 1, max: 100, doc: 'здоровья до' }),
        },
        { doc: 'Удар по человеку', check: ({ min, max }) => inOrder(min, max) },
      ),
      bites: int({ min: 1, max: 20, doc: 'после стольких ударов отступает' }),
      falls: percent('удар копья валит насмерть (иначе отступает раненым)'),
    },
    { doc: 'Хищник (шаг 3.9, GDD §9.2)' },
  ),
  'не хищник',
);

const animalsSchema = table({
  id: id({ doc: 'Идентификатор вида животных' }),
  name: text({ maxLength: 30, doc: 'Название для игрока' }),
  habitat: oneOf(HABITATS, {
    names: { land: 'суша', water: 'вода' },
    doc: 'Где живёт: земля, до которой можно дойти от стоянки, или водоём',
  }),
  sprites: obj(
    {
      male: animalSprite('взрослый самец'),
      female: animalSprite('самка и подросший самец'),
      young: animalSprite('детёныш до года'),
    },
    { doc: 'Спрайты' },
  ),
  group: obj(
    {
      min: int({ min: 1, max: 50, doc: 'меньше — остаток прибивается к другой группе' }),
      max: int({ min: 1, max: 50, doc: 'больше — группа делится; 1 — живёт поодиночке' }),
    },
    { doc: 'Стадо, косяк', check: ({ min, max }) => inOrder(min, max) },
  ),
  spread: int({ min: 1, max: 20, unit: 'тайлов', doc: 'Как далеко расходятся от места группы' }),
  starts: percent('Сколько в новом мире — доля предела, который кормит земля'),
  tilesEach: num({
    min: 1,
    max: 10_000,
    unit: 'тайлов',
    doc: 'Сколько суши (воды) кормит одно животное: предел численности — площадь / это число (GDD §3.2)',
  }),
  most: num({
    min: 1,
    max: 1000,
    unit: 'животных',
    doc: 'И не больше, сколько бы земли ни было (медведь — редкий одиночка)',
  }),
  young: obj(
    {
      seasons: list(oneOf(SEASON_IDS, { names: SEASON_NAMES, doc: 'сезон' }), {
        doc: 'в начале каких сезонов',
      }),
      chance: percent('шанс у каждой взрослой самки, пока есть место'),
      min: int({ min: 1, max: 100, doc: 'детёнышей от' }),
      max: int({ min: 1, max: 100, doc: 'детёнышей до' }),
      males: percent('самцов среди них'),
    },
    { doc: 'Рождаемость (GDD §3.2)', check: ({ min, max }) => inOrder(min, max) },
  ),
  years: obj(
    {
      adult: num({ min: 0.25, max: 20, unit: 'лет', doc: 'взрослый с' }),
      lifeMin: num({ min: 1, max: 100, unit: 'лет', doc: 'живёт от' }),
      lifeMax: num({ min: 1, max: 100, unit: 'лет', doc: 'живёт до' }),
    },
    { doc: 'Возраст', check: ({ lifeMin, lifeMax }) => inOrder(lifeMin, lifeMax) },
  ),
  pace: obj(
    {
      walk: int({ min: 1, max: 100, unit: 'тиков/тайл', doc: 'шагом' }),
      run: num({ min: 1, max: 100, unit: 'тиков/тайл', doc: 'бегом (человек идёт 4)' }),
    },
    { doc: 'Скорость' },
  ),
  shy: obj(
    {
      notice: num({ min: 0, max: 30, unit: 'тайлов', doc: 'настораживается: человек ближе' }),
      flee: num({ min: 0, max: 30, unit: 'тайлов', doc: 'убегает: человек ближе (0 — не боится)' }),
      camp: num({ min: 0, max: 60, unit: 'тайлов', doc: 'держится от середины стоянки дальше' }),
      runTiles: int({ min: 1, max: 60, unit: 'тайлов', doc: 'сколько пробегает, убегая' }),
    },
    {
      doc: 'Пугливость: люди и шум стоянки (GDD §3.2)',
      check: ({ notice, flee }) =>
        flee <= notice ? null : 'убегает раньше, чем замечает: flee больше notice',
    },
  ),
  drinks: bool({ doc: 'Ходит на рассвете к воде' }),
  leaps: int({
    min: 0,
    max: 100,
    unit: '%',
    doc: 'Выпрыгивает из воды: шанс вместо очередного движения (на рассвете и закате ×3, зимой — нет)',
  }),
  returnYears: num({
    min: 1,
    max: 100,
    unit: 'лет',
    doc: 'Когда вида почти не осталось, пришлые появляются с края земли в среднем через',
  }),
  came: text({ maxLength: 60, doc: 'Строка ленты: пришли с края земли' }),
  gone: text({ maxLength: 60, doc: 'Строка ленты: не осталось ни одного' }),
  predator: predatorSchema,
});

export type AnimalSpecies = Infer<typeof animalsSchema>[number];

// ── All tables ─────────────────────────────────────────────────────────────────────────────

/** Every table: its file and schema. The scene `data` documents the tables from here. */
export const TABLES = {
  balance: { file: 'data/balance.json', schema: balanceSchema },
  resources: { file: 'data/resources.json', schema: resourcesSchema },
  terrain: { file: 'data/terrain.json', schema: terrainSchema },
  covers: { file: 'data/covers.json', schema: coversSchema },
  objects: { file: 'data/objects.json', schema: objectsSchema },
  names: { file: 'data/names.json', schema: namesSchema },
  looks: { file: 'data/looks.json', schema: looksSchema },
  heredity: { file: 'data/heredity.json', schema: hereditySchema },
  traits: { file: 'data/traits.json', schema: traitsSchema },
  skills: { file: 'data/skills.json', schema: skillsSchema },
  chronicle: { file: 'data/chronicle.json', schema: chronicleSchema },
  abilities: { file: 'data/abilities.json', schema: abilitiesSchema },
  recipes: { file: 'data/recipes.json', schema: recipesSchema },
  gear: { file: 'data/gear.json', schema: gearSchema(MIND_ACTIVITIES, TALENT_IDS) },
  materials: { file: 'data/materials.json', schema: materialsSchema },
  animals: { file: 'data/animals.json', schema: animalsSchema },
  buildings: { file: 'data/buildings.json', schema: buildingsSchema(EXTERNAL_KINDS.sprite) },
  board: {
    file: 'data/board.json',
    schema: boardSchema(
      WORK_ACTIVITIES,
      external(EXTERNAL_KINDS.sprite, 'спрайт', { doc: 'Значок в окне' }),
    ),
  },
} as const satisfies Record<string, TableSchema<unknown>>;

export type Ability = Infer<typeof abilitiesSchema>[number];
export type Recipe = Infer<typeof recipesSchema>[number];
export type GearDef = Infer<(typeof TABLES)['gear']['schema']>[number];
export type Material = Infer<typeof materialsSchema>[number];
export type BuildingDef = Infer<(typeof TABLES)['buildings']['schema']>[number];
export type NeedDef = Infer<(typeof TABLES)['board']['schema']>[number];

export type TableName = keyof typeof TABLES;
/** Raw contents of the files, as parsed from JSON. */
export type RawTables = { readonly [K in TableName]: unknown };

/** A table of records with ids: in file order, and by id. */
export interface Table<T extends { readonly id: string }> {
  /** Records in the order of the file. */
  readonly records: readonly T[];
  has(id: string): boolean;
  /** The record with this id; an unknown id is a bug in the code, so it throws. */
  get(id: string): T;
}

function makeTable<T extends { readonly id: string }>(
  records: readonly T[],
  file: string,
): Table<T> {
  const byId = new Map(records.map((record) => [record.id, record]));
  return {
    records,
    has: (key) => byId.has(key),
    get(key) {
      const record = byId.get(key);
      if (!record) throw new Error(`Нет записи «${key}» в таблице ${file}`);
      return record;
    },
  };
}

export interface GameData {
  readonly balance: Balance;
  readonly resources: Table<Resource>;
  readonly terrain: Table<Terrain>;
  /** Covers of trodden ground by wear (step 3.6, GDD §6.1); the first — untouched land. */
  readonly covers: Table<Cover>;
  readonly objects: Table<MapObjectDef>;
  /** Syllables of names (step 2.1, GDD §8.6): a set per culture; the first is the people of the camp. */
  readonly names: Table<NameSet>;
  /** Variants of the visible genes (step 2.5, GDD §4.4), in the order of the file. */
  readonly looks: Table<LookVariant>;
  /** Rare marks and heritable features (step 2.5, GDD §4.4). */
  readonly heredity: Table<Heredity>;
  /** Traits of character (step 2.6, GDD §4.5). */
  readonly traits: Table<TraitDef>;
  /** Skills (step 2.7, GDD §4.6). */
  readonly skills: Table<SkillDef>;
  /** Kinds of entries of the chronicle: level and template (step 2.10, GDD §11.4). */
  readonly chronicle: Table<ChronicleKind>;
  /** What the settlement can do (step 3.1; from stage 4 on — discovered). */
  readonly abilities: Table<Ability>;
  /** How things are made (step 3.1, GDD §7.4), in the order they are wanted. */
  readonly recipes: Table<Recipe>;
  /** What a thing carried by a villager gives it (step 3.1), by the id of its resource. */
  readonly gear: Table<GearDef>;
  /** Where raw materials come from (step 3.1), by the id of the resource. */
  readonly materials: Table<Material>;
  /** Species of wild animals (step 3.7, GDD §3.2). */
  readonly animals: Table<AnimalSpecies>;
  /** What people build (step 3.3, GDD §6.2–6.4), from the simplest. */
  readonly buildings: Table<BuildingDef>;
  /** Needs of the settlement (step 3.2, GDD §2.3), in the order the board counts them. */
  readonly board: Table<NeedDef>;
  /**
   * References to sprites and looks of the ground. src/data cannot check them (it does not
   * import src/art): tests/data.test.ts and the scene `data` do, with `checkExternalRefs`.
   */
  readonly external: readonly ExternalRef[];
}

/**
 * Read and check all tables. Any problem — a missing or unknown field, a wrong type, a value
 * out of range, a repeated id, a reference to a missing record — throws a `DataError` that
 * lists every problem with its file, record and field. The result is frozen.
 */
export function loadTables(raw: RawTables): GameData {
  const { values, issues, external: refs } = readTables(TABLES, raw);
  if (issues.length > 0) throw new DataError(issues);
  return deepFreeze({
    balance: values.balance,
    resources: makeTable(values.resources, TABLES.resources.file),
    terrain: makeTable(values.terrain, TABLES.terrain.file),
    covers: makeTable(values.covers, TABLES.covers.file),
    objects: makeTable(values.objects, TABLES.objects.file),
    names: makeTable(values.names, TABLES.names.file),
    looks: makeTable(values.looks, TABLES.looks.file),
    heredity: makeTable(values.heredity, TABLES.heredity.file),
    traits: makeTable(values.traits, TABLES.traits.file),
    skills: makeTable(values.skills, TABLES.skills.file),
    chronicle: makeTable(values.chronicle, TABLES.chronicle.file),
    abilities: makeTable(values.abilities, TABLES.abilities.file),
    recipes: makeTable(values.recipes, TABLES.recipes.file),
    gear: makeTable(values.gear, TABLES.gear.file),
    materials: makeTable(values.materials, TABLES.materials.file),
    animals: makeTable(values.animals, TABLES.animals.file),
    buildings: makeTable(values.buildings, TABLES.buildings.file),
    board: makeTable(values.board, TABLES.board.file),
    external: refs,
  });
}
