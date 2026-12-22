/**
 * Every text the player sees (step 1.6): one module, so that the words of the game live in one
 * place, read alike everywhere and can be translated one day without hunting through the code.
 * The interface (src/app, src/ui, src/render) writes no Russian of its own — a test guards it
 * (tests/architecture.test.ts). The words of the content (names of resources, objects, sprites)
 * live with the content itself, in data/*.json and src/art/sprites.
 *
 * Pure functions and constants without the browser: tools (`npm run sim`) and tests use them too.
 * Only types are imported: the module loads before the game and its data tables (src/main.ts
 * tells with its words that a broken table stopped the game), so it computes nothing of the
 * world — dates come in as a calendar date (src/app/dates.ts turns a tick into words).
 *
 * Sections: numbers and plural forms · dates and the time of day · villagers · events of the
 * journal · saves · the title menu · the observer's panel · debug scenes.
 */

import type { BuildWork } from '../data/buildTables.ts';
import type { LookGene } from '../data/tables.ts';
import type { Blocked } from '../sim/board.ts';
import type { CalendarDate, DayPhase, Season } from '../sim/calendar.ts';
import type { Cause, DeathReason, WorldEvent } from '../sim/events.ts';
import type { Talent } from '../sim/genetics.ts';
import type { Activity, Considered, Decision, Hold, PlanStep, Why } from '../sim/minds.ts';
import type { Deadly, Need } from '../sim/needs.ts';
import type { Memory } from '../sim/profile.ts';
import type { LoadError, LoadWarning } from '../sim/save.ts';
import type { SkillLevel } from '../sim/skills.ts';
import type { TraitOrigin, TraitSource } from '../sim/traits.ts';
import type { Plan, Sex, Villager } from '../sim/villagers.ts';
import type { WeatherKind } from '../sim/weather.ts';
import type { MapLayer } from './mapLayers.ts';
import type { Urgency } from './needsView.ts';

// ── Numbers and plural forms ─────────────────────────────────────────────────────────────────

/** The three Russian forms of a noun after a number: one (1, 21), few (2–4), many (5–20, 11–14). */
export type Forms = readonly [one: string, few: string, many: string];

/** Nouns counted in the interface, tools and debug scenes. */
export const FORMS = {
  tick: ['тик', 'тика', 'тиков'],
  year: ['год', 'года', 'лет'],
  season: ['сезон', 'сезона', 'сезонов'],
  day: ['день', 'дня', 'дней'],
  tile: ['тайл', 'тайла', 'тайлов'],
  ration: ['рацион', 'рациона', 'рационов'],
  point: ['пункт', 'пункта', 'пунктов'],
  world: ['мир', 'мира', 'миров'],
  frame: ['кадр', 'кадра', 'кадров'],
  sprite: ['спрайт', 'спрайта', 'спрайтов'],
  villager: ['житель', 'жителя', 'жителей'],
  armful: ['охапка', 'охапки', 'охапок'],
  branch: ['ветка', 'ветки', 'веток'],
  person: ['человек', 'человека', 'человек'],
  entry: ['запись', 'записи', 'записей'],
} as const satisfies Record<string, Forms>;

/**
 * The form of a noun after `n`: 1 мир, 2 мира, 5 миров, 11 миров, 21 мир. A fraction takes the
 * «few» form: 2,5 тика.
 */
export function plural(n: number, forms: Forms): string {
  if (!Number.isInteger(n)) return forms[1];
  const tens = Math.abs(n) % 100;
  const units = tens % 10;
  if (tens >= 11 && tens <= 14) return forms[2];
  if (units === 1) return forms[0];
  if (units >= 2 && units <= 4) return forms[1];
  return forms[2];
}

/** Whole numbers with spaces between thousands: 9 000. */
export function formatCount(value: number): string {
  return value.toLocaleString('ru-RU');
}

/** A number and its noun: «5 миров», «9 000 тиков». */
export function countOf(n: number, forms: Forms): string {
  return `${formatCount(n)} ${plural(n, forms)}`;
}

/** The first letter capital: «год 2…» → «Год 2…». */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Speed of the game as shown: «пауза», «×5». */
export function speedName(speed: number): string {
  return speed === 0 ? 'пауза' : `×${speed}`;
}

/** A zoom step as shown: «×0,5», «×2». */
export function zoomName(zoom: number): string {
  return `×${String(zoom).replace('.', ',')}`;
}

// ── Dates and the time of day ────────────────────────────────────────────────────────────────

export const SEASON_NAME: Record<Season, string> = {
  spring: 'весна',
  summer: 'лето',
  autumn: 'осень',
  winter: 'зима',
};

/** «весной», «летом»… — in a season. */
export const SEASON_WHEN: Record<Season, string> = {
  spring: 'весной',
  summer: 'летом',
  autumn: 'осенью',
  winter: 'зимой',
};

export const PHASE_NAME: Record<DayPhase, string> = {
  dawn: 'рассвет',
  day: 'день',
  dusk: 'закат',
  night: 'ночь',
};

/** The parts of a calendar date a text needs. */
export type DateParts = Pick<CalendarDate, 'year' | 'season' | 'dayOfSeason'>;

/** «год 2 · лето · день 1 из 3». */
export function dateText(now: DateParts, daysPerSeason: number): string {
  return `год ${now.year} · ${SEASON_NAME[now.season]} · день ${now.dayOfSeason} из ${daysPerSeason}`;
}

/** «год 2, лето, день 1» — a short date, for the lines of the event feed. */
export function shortDateText(now: DateParts): string {
  return `год ${now.year}, ${SEASON_NAME[now.season]}, день ${now.dayOfSeason}`;
}

// ── Villagers ────────────────────────────────────────────────────────────────────────────────

export const WHO: Record<Sex, string> = { male: 'мужчина', female: 'женщина' };

/** «Мужчина», «Женщина» — the title of a villager's card. */
export const WHO_TITLE: Record<Sex, string> = {
  male: 'Мужчина',
  female: 'Женщина',
};

/** A villager in words: «мужчина (житель 1)». */
export function villagerName(sex: Sex | undefined, id: number): string {
  return sex ? `${WHO[sex]} (житель ${id})` : `житель ${id}`;
}

const WALKS_TO = {
  wander: 'гуляет у стоянки',
  order: 'идёт, куда послали',
  come: 'идёт к стоянке',
  eat: 'идёт к малине',
  drink: 'идёт к воде',
  wood: 'идёт за дровами',
  fire: 'несёт дрова к костру',
  sit: 'идёт к костру',
  bed: 'идёт спать к костру',
  scout: 'ищет еду: идёт в незнакомые места',
  pick: 'идёт собирать еду впрок',
  talk: 'идёт поговорить',
  roam: 'гуляет',
  play: 'бежит играть',
  follow: 'идёт за старшими',
  fetch_food: 'идёт за едой для ребёнка',
  feed: 'несёт еду ребёнку',
  body: 'идёт к телу умершего',
  bear: 'несёт тело к месту погребения',
  mourn: 'идёт к могиле',
  quarry: 'идёт за сырьём',
  bench: 'идёт в мастерскую',
  ready: 'идёт в мастерскую за готовой вещью',
  timber: 'идёт к дереву',
  site: 'идёт на стройку',
  hide: 'бежит к огню',
  defend: 'бежит навстречу зверю',
  shield: 'спасает ребёнка',
} as const;

/**
 * Words for a resource a villager handles (step 1.7): «идёт за ветками» (`with` — after «за»),
 * «несёт 6 веток» (`forms` — after a number). The names of resources are content
 * (data/resources.json, «Ветки»); a resource without words here is named by its name.
 */
const HANDLED: Readonly<Record<string, { with: string; what: string; forms: Forms }>> = {
  branches: {
    with: 'ветками',
    what: 'ветки',
    forms: ['ветку', 'ветки', 'веток'],
  },
  // What a building is made of (step 3.3).
  poles: { with: 'жердями', what: 'жерди', forms: ['жердь', 'жерди', 'жердей'] },
  boughs: {
    with: 'густыми ветвями',
    what: 'густые ветви',
    forms: ['охапку густых ветвей', 'охапки густых ветвей', 'охапок густых ветвей'],
  },
  // Food in the hands and in the store (step 1.11b) — handfuls.
  berries: {
    with: 'ягодами',
    what: 'ягоды',
    forms: ['горсть ягод', 'горсти ягод', 'горстей ягод'],
  },
  nuts: {
    with: 'орехами',
    what: 'орехи',
    forms: ['горсть орехов', 'горсти орехов', 'горстей орехов'],
  },
  // Raw materials and things made (step 3.1).
  stones: { with: 'камнями', what: 'камни', forms: ['камень', 'камня', 'камней'] },
  flint: { with: 'кремнем', what: 'кремень', forms: ['кремень', 'кремня', 'кремней'] },
  sticks: { with: 'палками', what: 'палки', forms: ['палку', 'палки', 'палок'] },
  bast: { with: 'лыком', what: 'лыко', forms: ['полосу лыка', 'полосы лыка', 'полос лыка'] },
  hand_axe: { with: 'рубилом', what: 'рубило', forms: ['рубило', 'рубила', 'рубил'] },
  stone_knife: {
    with: 'каменным ножом',
    what: 'каменный нож',
    forms: ['каменный нож', 'каменных ножа', 'каменных ножей'],
  },
  stake_spear: { with: 'копьём', what: 'копьё', forms: ['копьё', 'копья', 'копий'] },
  bast_basket: { with: 'корзиной', what: 'корзину', forms: ['корзину', 'корзины', 'корзин'] },
};

function handled(resource: string, name: (resource: string) => string) {
  const words = HANDLED[resource];
  if (words) return words;
  const what = name(resource).toLowerCase();
  return { with: what, what, forms: [what, what, what] as Forms };
}

/** «6 веток» — how many of a resource, in words. */
export function resourceCount(
  resource: string,
  count: number,
  name: (resource: string) => string,
): string {
  return `${count} ${plural(count, handled(resource, name).forms)}`;
}

/** What is built (data/buildings.json), in the cases the texts need. */
export const BUILT: Readonly<Record<string, { what: string; of: string }>> = {
  lean_to: { what: 'навес', of: 'навеса' },
  hut: { what: 'шалаш', of: 'шалаша' },
};

/** Work on a building by its stage (step 3.3): «ставит каркас шалаша». */
const BUILDS: Readonly<Record<BuildWork, (of: string) => string>> = {
  marking: (of) => `размечает место для ${of}`,
  clearing: (of) => `расчищает место для ${of}`,
  frame: (of) => `ставит каркас ${of}`,
  covering: (of) => `кладёт ветви на крышу ${of}`,
};

/**
 * What a villager is doing, in words. `name` — the name of a resource (data/resources.json; the
 * module does not load the tables).
 */
export function doingOf(villager: Villager, name: (resource: string) => string): string {
  const action = villager.action;
  switch (action.kind) {
    case 'idle':
      return 'отдыхает';
    case 'walk':
      if (action.purpose === 'fetch' && action.source?.kind === 'item') {
        return `идёт за ${handled(action.source.resource, name).with}`;
      }
      if (action.purpose === 'carry' && villager.load) {
        const { activity } = villager.plan;
        const to =
          activity === 'store' ? 'в запас' : activity === 'supply' ? 'в мастерскую' : 'в кучу';
        return `несёт ${resourceCount(villager.load.resource, villager.load.count, name)} ${to}`;
      }
      if (action.purpose === 'fetch' || action.purpose === 'carry') return 'носит в кучу';
      if (action.purpose === 'eat' && action.source?.kind === 'store') return 'идёт к запасу еды';
      if (action.purpose === 'pick' && villager.load) {
        return `несёт ${resourceCount(villager.load.resource, villager.load.count, name)}, собирает ещё`;
      }
      if (action.purpose === 'fire' && villager.load) {
        return `несёт к костру ${resourceCount(villager.load.resource, villager.load.count, name)}`;
      }
      if (action.purpose === 'mourn' && villager.plan.activity === 'mourn') {
        return 'идёт проводить умершего';
      }
      if (action.purpose === 'feed' && villager.load) {
        return `несёт ребёнку ${resourceCount(villager.load.resource, villager.load.count, name)}`;
      }
      if (action.source?.kind === 'quarry' || action.source?.kind === 'ready') {
        return `идёт за ${handled(action.source.resource, name).with}`;
      }
      if (action.source?.kind === 'bench') {
        return `идёт мастерить ${handled(action.source.recipe, name).what}`;
      }
      if (action.source?.kind === 'site' && villager.load) {
        return `несёт ${resourceCount(villager.load.resource, villager.load.count, name)} на стройку`;
      }
      if (action.source?.kind === 'door') return 'идёт спать под крышу';
      return WALKS_TO[action.purpose];
    case 'pick_up':
      return `подбирает ${handled(action.resource, name).what}`;
    case 'put_down':
      return villager.plan.activity === 'store' || villager.plan.activity === 'feed'
        ? `складывает ${handled(action.resource, name).what} в запас`
        : villager.plan.activity === 'supply'
          ? `складывает ${handled(action.resource, name).what} в мастерской`
          : `складывает ${handled(action.resource, name).what} в кучу`;
    case 'eat':
      return `ест ${name(action.food).toLowerCase()}`;
    case 'eat_stored':
      return `ест ${name(action.food).toLowerCase()} из запаса`;
    case 'pick':
      return villager.plan.activity === 'feed'
        ? `собирает ${name(action.food).toLowerCase()} для ребёнка`
        : `собирает ${name(action.food).toLowerCase()} впрок`;
    case 'drink':
      return 'пьёт';
    case 'sleep':
      if (villager.inside !== null) return 'спит под крышей';
      return action.fainted ? 'лежит без сил' : 'спит';
    case 'fell':
      return 'рубит молодое дерево на жерди';
    case 'unload':
      return 'складывает ношу у стройки';
    case 'build':
      return BUILDS[action.stage](BUILT[action.def]?.of ?? action.def);
    case 'take':
      return villager.plan.activity === 'feed'
        ? `берёт ${handled(action.resource, name).what} из запаса`
        : 'берёт дрова из кучи';
    case 'kindle':
      return 'разводит огонь';
    case 'stoke':
      return 'подкладывает дрова в костёр';
    case 'sit':
      return villager.plan.activity === 'warm' ? 'греется у костра' : 'сидит у костра';
    case 'talk':
      return action.seated ? 'беседует у костра' : 'разговаривает';
    case 'await':
      return 'ждёт собеседника';
    case 'gaze':
      return 'гуляет: любуется округой';
    case 'play':
      return 'играет';
    case 'feed':
      return 'кормит ребёнка';
    case 'lift':
      return 'поднимает тело умершего';
    case 'bury':
      return 'предаёт тело земле';
    case 'mourn':
      return action.funeral ? 'провожает умершего' : 'стоит у могилы';
    case 'collect':
      return `добывает ${handled(action.resource, name).what}`;
    case 'craft':
      return `мастерит ${handled(action.recipe, name).what}`;
    case 'equip':
      return `берёт себе ${handled(action.resource, name).what}`;
    case 'cower':
      return villager.plan.activity === 'shield' ? 'прикрывает ребёнка' : 'жмётся к огню';
    case 'guard':
      return hasSpear(villager) ? 'стоит с копьём против зверя' : 'стоит против зверя';
    case 'strike':
      return hasSpear(villager) ? 'бьёт зверя копьём' : 'отбивается от зверя';
    case 'carried':
      return carriedText(villager);
  }
}

function hasSpear(villager: Villager): boolean {
  return villager.gear.some((thing) => thing.resource === 'stake_spear');
}

/** Where an infant is (step 2.3): in whose arms — by kinship, no name (no cases to decline). */
function carriedText(villager: Villager): string {
  if (villager.carrier === null) return 'лежит один — некому взять на руки';
  if (villager.carrier === villager.mother) return 'на руках у матери';
  if (villager.carrier === villager.father) return 'на руках у отца';
  return 'на руках у взрослых';
}

/** Visible genes as the player calls them (step 2.5): the card, the scene `data`. */
export const GENE_NAME: Record<LookGene, string> = {
  skin: 'кожа',
  hair: 'волосы',
  eyes: 'глаза',
  height: 'рост',
  build: 'сложение',
};

/** Hidden talents (step 2.5, GDD §4.4), as the card shows them. */
export const TALENT_NAME: Record<Talent, string> = {
  strength: 'Сила',
  agility: 'Ловкость',
  mind: 'Ум',
  stamina: 'Выносливость',
  charm: 'Обаяние',
};

/** A child born gifted (a mutation, step 2.5): «на редкость сильный» / «сильная». */
const GIFTED: Record<Talent, readonly [string, string]> = {
  strength: ['сильный', 'сильная'],
  agility: ['ловкий', 'ловкая'],
  mind: ['смышлёный', 'смышлёная'],
  stamina: ['выносливый', 'выносливая'],
  charm: ['обаятельный', 'обаятельная'],
};

/** «на редкость сильный и смышлёный» — the gifts of a newborn; '' — none. */
export function giftedText(sex: Sex, gifted: readonly Talent[]): string {
  if (gifted.length === 0) return '';
  const words = gifted.map((talent) => GIFTED[talent][sex === 'male' ? 0 : 1]);
  const list =
    words.length === 1 ? words[0]! : `${words.slice(0, -1).join(', ')} и ${words.at(-1)!}`;
  return `на редкость ${list}`;
}

/** Names of the scales of a villager, as in its card. */
export const SCALE_NAME = {
  food: 'Сытость',
  water: 'Жажда',
  sleep: 'Сон',
  warmth: 'Тепло',
  social: 'Общение',
  leisure: 'Досуг',
  health: 'Здоровье',
  mood: 'Настроение',
  safety: 'Безопасность',
} as const;

/** A line of the debug panel for a villager (`debug=needs`): doing what, its scales. */
export function needsLine(villager: Villager, name: (resource: string) => string): string {
  const round = (value: number) => Math.round(value);
  return `${villagerName(villager.sex, villager.id)}: ${doingOf(villager, name)} · сытость ${round(villager.needs.food)} · жажда ${round(villager.needs.water)} · сон ${round(villager.needs.sleep)} · тепло ${round(villager.needs.warmth)} · общение ${round(villager.needs.social)} · досуг ${round(villager.needs.leisure)} · безопасность ${round(villager.safety)} · здоровье ${round(villager.health)}`;
}

// ── The mind of a villager: plans and decisions (step 1.8, `debug=mind`) ────────────────────

/** Names of activities, as the journal of decisions shows them. */
export const ACTIVITY_NAME: Record<Activity, string> = {
  rest: 'отдых',
  sleep: 'сон',
  eat: 'еда',
  drink: 'питьё',
  haul: 'работа',
  kindle: 'развести огонь',
  stoke: 'подложить дров',
  sit: 'у огня',
  warm: 'греться',
  scout: 'разведка',
  store: 'запас',
  talk: 'разговор',
  roam: 'прогулка',
  play: 'игра',
  follow: 'за старшими',
  feed: 'покормить ребёнка',
  bury: 'похоронить',
  mourn: 'проводить',
  visit: 'к могиле',
  supply: 'сырьё для вещей',
  craft: 'мастерить',
  equip: 'взять вещь',
  timber: 'жерди и ветви',
  build: 'строить',
  come: 'к стоянке',
  order: 'приказ',
  hide: 'спасаться у огня',
  defend: 'встретить зверя',
  shield: 'увести ребёнка',
};

/** Steps of plans, in the words of the journal. */
const STEP_NAME: Record<PlanStep, string> = {
  stand: 'постоять',
  stroll: 'прогуляться',
  sleep: 'спать',
  go: 'дойти',
  eat: 'есть',
  drink: 'пить',
  fetch: 'дойти до веток',
  pick_up: 'поднять',
  gather: 'набрать ещё',
  carry: 'донести до кучи',
  put_down: 'сложить',
  fetch_wood: 'дойти до дров',
  take: 'взять',
  to_fire: 'донести до костра',
  kindle: 'развести огонь',
  stoke: 'подложить',
  sit: 'сесть у огня',
  bed: 'лечь у огня',
  pick: 'собрать',
  talk: 'поговорить',
  gaze: 'полюбоваться',
  play: 'поиграть',
  fetch_food: 'взять еду',
  to_child: 'подойти к ребёнку',
  feed: 'покормить',
  lift: 'поднять тело',
  to_grave: 'отнести к месту погребения',
  bury: 'предать земле',
  mourn: 'постоять у могилы',
  collect: 'добыть сырьё',
  craft: 'сделать вещь',
  equip: 'взять готовую вещь',
  to_site: 'донести до стройки',
  unload: 'сложить у стройки',
  build: 'поработать на стройке',
  cower: 'переждать у огня',
  guard: 'стоять против зверя',
};

/** A score of the mind: «0,52». */
export function score(value: number): string {
  return value.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * An option of a decision: «еда 0,52», «питьё ≤ 0,12» (its upper bound: not worth a search),
 * «еда — негде», «сон 0,19 — сейчас», «работа — в деле (порог 0,30)» (the plan under way and its bar).
 */
function optionText(option: Considered): string {
  const name = ACTIVITY_NAME[option.kind];
  if (option.current && (option.kind === 'rest' || option.kind === 'sleep')) {
    return `${name} ${score(option.utility)} — сейчас`;
  }
  if (option.current) return `${name} — в деле (порог ${score(option.utility)})`;
  if (option.nowhere) return `${name} — негде`;
  if (option.kind !== 'rest' && option.kind !== 'sleep') {
    return option.searched
      ? `${name} ${score(option.utility)}`
      : `${name} ≤ ${score(option.utility)}`;
  }
  return `${name} ${score(option.utility)}`;
}

const WHY_TEXT: Record<Exclude<Why, 'chose'>, (from: string, plan: string) => string> = {
  done: (from, plan) => `${from}: сделано → ${plan}`,
  failed: (from, plan) => `${from}: не вышло (источник пропал, нет пути или места) → ${plan}`,
  order: () => 'приказ наблюдателя',
  faint: () => 'упал без сил → сон',
  invited: (_from, plan) => `позвали → ${plan}`,
  came: () => 'странник увидел стоянку → к стоянке',
  alarm: (_from, plan) => `зверь рядом → ${plan}`,
};

export const MIND = {
  title: (who: string) => `Решения: ${who}`,
  more: (n: number) => `…и ещё ${n} — раньше`,
  empty: 'Ещё ничего не решал — отдыхает с начала мира',
  /** The plan under way: its activity, worth, the steps ahead and what breaks it off. */
  now: (plan: Plan, hold: Hold, bar: number) => {
    const ahead =
      plan.steps.length > 0
        ? ` · дальше: ${plan.steps.map((step) => STEP_NAME[step]).join(' → ')}`
        : '';
    const name = ACTIVITY_NAME[plan.activity];
    let keeps: string;
    if (hold === 'fixed') keeps = 'не передумывает';
    else if (hold === 'loose') keeps = 'уступит всему, что полезнее';
    else keeps = `бросит ради того, что полезнее ${score(bar)}`;
    const worth = plan.activity === 'order' ? '' : ` ${score(plan.utility)}`;
    return `Сейчас: ${name}${worth} · ${keeps}${ahead}`;
  },
  /** A decision in two lines: when and what was decided; what else was weighed. */
  decision: (decision: Decision, when: string): [string, string] => {
    const plan = ACTIVITY_NAME[decision.plan];
    const from = decision.from === null ? '—' : ACTIVITY_NAME[decision.from];
    if (decision.why !== 'chose') return [`${when} · ${WHY_TEXT[decision.why](from, plan)}`, ''];
    const over = decision.bar === null ? '' : ` (порог ${score(decision.bar)})`;
    const first = decision.ahead ? ` — сначала, перед «${ACTIVITY_NAME[decision.ahead]}»` : '';
    return [
      `${when} · ${from} → ${plan} ${score(decision.utility)}${over}${first}`,
      decision.options.map(optionText).join(' · '),
    ];
  },
  /** When: «12-й день, закат». */
  when: (day: number, phase: DayPhase) => `${day}-й день, ${PHASE_NAME[phase]}`,
} as const;

export const DIED_OF: Record<DeathReason, string> = {
  old_age: 'старость',
  hunger: 'голод',
  thirst: 'жажда',
  cold: 'холод',
  childbirth: 'роды',
  childhood: 'детская хворь',
  wolf: 'задрал волк',
  bear: 'задрал медведь',
};

/** Beasts in the cases the lines need (step 3.9), by species of data/animals.json. */
const BEAST: Readonly<Record<string, { nom: string; acc: string; many: string; gen: string }>> = {
  wolf: { nom: 'волк', acc: 'волка', many: 'волков', gen: 'волка' },
  bear: { nom: 'медведь', acc: 'медведя', many: 'медведя', gen: 'медведя' },
};
const beast = (species: string) =>
  BEAST[species] ?? { nom: 'зверь', acc: 'зверя', many: 'зверя', gen: 'зверя' };

/** Lines about beasts for the feed and the chronicle (step 3.9). */
export const BEAST_TEXT = {
  /** «К стоянке вышла голодная волчья стая — огонь её не пускает». */
  came: (lit: boolean) =>
    lit
      ? 'К стоянке вышла голодная волчья стая — огонь её не пускает'
      : 'К стоянке вышла голодная волчья стая, а костёр не горит',
  /** «встретил в лесу медведя». */
  met: (species: string) => beast(species).many,
  /** «напал волк». */
  attacked: (species: string) => `напал ${beast(species).nom}`,
  /** «волка копьём», «волков». */
  struck: (species: string, killed: boolean) =>
    killed ? `${beast(species).acc} копьём` : beast(species).many,
  /** The line of the card about a wound: «Рана от волка — затянется за 3 дня». */
  wound: (species: string, days: number) => {
    const left = Math.max(1, Math.round(days));
    return `Рана от ${beast(species).gen} — затянется за ${left} ${plural(left, ['день', 'дня', 'дней'])}`;
  },
} as const;

/** «от голода» — what a villager nearly died of (step 2.1). */
export const NEAR_DEATH_OF: Record<Deadly, string> = {
  food: 'от голода',
  water: 'от жажды',
  warmth: 'от холода',
};

/** «умерла на 104-й день — голод» — of a dead villager; `day` — the day of the world, from 1. */
export function deathNote(sex: Sex, day: number, reason: DeathReason): string {
  return `${sex === 'male' ? 'умер' : 'умерла'} на ${day}-й день — ${DIED_OF[reason]}`;
}

/** «58 лет», «1 год», «меньше года» — an age in whole years. */
export function yearsText(years: number): string {
  return years < 1 ? 'меньше года' : `${years} ${plural(years, ['год', 'года', 'лет'])}`;
}

// ── Events of the journal ────────────────────────────────────────────────────────────────────

const SEASON_CAME: Record<Season, string> = {
  spring: 'наступила весна',
  summer: 'наступило лето',
  autumn: 'наступила осень',
  winter: 'наступила зима',
};

const PHASE_CAME: Record<DayPhase, string> = {
  dawn: 'рассвет',
  day: 'взошло солнце',
  dusk: 'закат',
  night: 'наступила ночь',
};

const RAN_OUT: Record<Need, string> = {
  food: 'голодает',
  water: 'мучается жаждой',
  sleep: 'валится с ног от усталости',
  warmth: 'замерзает',
  social: 'тоскует без общения',
  leisure: 'скучает — нет досуга',
};

const NEED_GONE: Record<Need, string> = {
  food: 'кончилась сытость',
  water: 'кончилась вода',
  sleep: 'кончились силы — не спал',
  warmth: 'кончилось тепло — обморожение',
  social: 'давно ни с кем не говорил',
  leisure: 'давно не отдыхал душой',
};

const RULE_CAUSE: Record<Extract<Cause, { kind: 'rule' }>['rule'], string> = {
  genesis: 'начало всего',
  calendar: 'ход времени',
  fuel: 'прогорели дрова',
  weather: 'погода переменилась сама',
  rain: 'залило дождём',
  age: 'старость',
  wanderers: 'стоянку увидели издалека',
  wilds: 'жизнь дикой природы',
  hunger: 'голодная зима: добычи в лесу мало',
};

/** An event of the journal in words, as the debug journal shows it. */
export function describeEvent(event: WorldEvent): string {
  switch (event.type) {
    case 'world_created':
      return `сотворён мир (зерно ${event.seed})`;
    case 'year_started':
      return `начался год ${event.year}`;
    case 'season_started':
      return SEASON_CAME[event.season];
    case 'phase_started':
      return event.phase === 'dawn' ? `рассвет дня ${event.day}` : PHASE_CAME[event.phase];
    case 'fireflies_rose':
      return `вылетели светлячки: ${event.count}`;
    case 'fireflies_gone':
      return `светлячки исчезли: ${event.count}`;
    case 'villager_arrived':
      return `${event.sex === 'male' ? 'пришёл мужчина' : 'пришла женщина'} ${event.name} (житель ${event.villager})`;
    case 'villager_nearly_died':
      return `житель ${event.villager} чуть не ${event.sex === 'male' ? 'умер' : 'умерла'} ${NEAR_DEATH_OF[event.need]}`;
    case 'need_ran_out':
      return `житель ${event.villager} ${RAN_OUT[event.need]}`;
    case 'villager_fainted':
      return `${event.sex === 'male' ? 'упал' : 'упала'} без сил житель ${event.villager}`;
    case 'villager_died':
      return `${event.sex === 'male' ? 'умер' : 'умерла'} житель ${event.villager} ${event.name}: ${DIED_OF[event.reason]}, ${yearsText(event.age)}`;
    case 'villager_buried':
      return `${event.sex === 'male' ? 'погребён' : 'погребена'} житель ${event.villager} ${event.name} (хоронил житель ${event.by}${event.mourners.length > 0 ? `, провожали ${event.mourners.join(', ')}` : ''})`;
    case 'wanderers_seen':
      return `с края земли к стоянке идут странники: ${event.names.map((name, i) => `${name} (житель ${event.villagers[i]})`).join(', ')}`;
    case 'animals_came':
      return `с края земли пришли животные: ${event.species}, ${event.count}`;
    case 'animals_gone':
      return `не осталось животных: ${event.species}`;
    case 'beasts_came':
      return event.villager === 0
        ? `к стоянке вышли звери: ${beast(event.species).nom}, ${event.count} (${event.lit ? 'костёр горит' : 'костёр не горит'})`
        : `житель ${event.villager} столкнулся со зверем: ${beast(event.species).nom}, ${event.count}`;
    case 'villager_mauled':
      return `${event.sex === 'male' ? 'ранен' : 'ранена'} житель ${event.villager}: ${beast(event.species).nom}, −${event.points} здоровья`;
    case 'beast_struck':
      return `житель ${event.villager} ${event.killed ? bySex(event.sex, 'убил', 'убила') : bySex(event.sex, 'отогнал', 'отогнала')}: ${beast(event.species).nom}`;
    case 'grave_visited':
      return `житель ${event.villager} пришёл к могиле жителя ${event.dead}`;
    case 'item_crafted':
      return `житель ${event.villager} ${event.sex === 'male' ? 'сделал' : 'сделала'} ${HANDLED[event.item]?.what ?? event.item}${event.own ? ' себе' : ' для других'}${event.first ? ' (первое изделие этого вида)' : ''}`;
    case 'building_begun':
      return `житель ${event.villager} разметил место: ${BUILT[event.def]?.what ?? event.def} (постройка ${event.building})`;
    case 'building_finished':
      return `готов ${BUILT[event.def]?.what ?? event.def} (постройка ${event.building}): строили жители ${event.builders.join(', ')}, дней ${String(event.days).replace('.', ',')}`;
    case 'gear_worn':
      return `у жителя ${event.villager} износилось: ${HANDLED[event.item]?.what ?? event.item}`;
    case 'fire_lit':
      return `${event.sex === 'male' ? 'развёл' : 'развела'} костёр житель ${event.villager}${event.first ? ' (первый костёр стоянки)' : ''}`;
    case 'fire_out':
      return `костёр погас (сжёг ${formatCount(event.burned)} ${plural(event.burned, ['охапку', 'охапки', 'охапок'])})`;
    case 'weather_changed':
      return `погода: ${WEATHER_NAME[event.from]} → ${WEATHER_NAME[event.to]}`;
    case 'food_found':
      if (event.stored) {
        return `житель ${event.villager} ест из запаса (${FOOD_NAME[event.food] ?? event.food})`;
      }
      return `житель ${event.villager} ест (${FOOD_NAME[event.food] ?? event.food}) в ${String(event.distance).replace('.', ',')} тайла от стоянки`;
    case 'food_stored':
      return `житель ${event.villager} сложил в запас: ${FOOD_NAME[event.food] ?? event.food}, ${event.count} ${plural(event.count, ['горсть', 'горсти', 'горстей'])}`;
    case 'villagers_talked':
      return `житель ${event.villager} ${event.quarrel ? 'ссорится' : 'говорит'} с жителем ${event.other}${event.seated ? ' у костра' : ''} (отношения ${String(event.relation).replace('.', ',')})`;
    case 'skill_level':
      return `житель ${event.villager}: навык ${event.skill} — ${SKILL_LEVEL[event.level].male}${event.teacher === null ? '' : ` (учил житель ${event.teacher})`}`;
    case 'trait_formed':
      return `у жителя ${event.villager} сложилась черта ${event.trait} (${TRAIT_ORIGIN_WORD[event.origin]}${event.from === null ? '' : `, ${FROM_GENITIVE[event.from]}`})`;
    case 'villagers_united':
      return `жители ${event.villager} и ${event.other} стали жить вместе (отношения ${String(event.relation).replace('.', ',')})`;
    case 'villager_conceived':
      return `жительница ${event.villager} ждёт ребёнка от жителя ${event.father} (шанс сезона ${Math.round(event.chance * 100)} %)`;
    case 'villager_born':
      return `${event.sex === 'male' ? 'родился' : 'родилась'} ${event.name} (житель ${event.villager}), мать ${event.mother}, отец ${event.father}${event.twin ? ' — близнецы' : ''}${event.gifted.length > 0 ? ` — мутация: ${event.gifted.map((t) => TALENT_NAME[t]).join(', ')}` : ''}`;
  }
}

/** Food gathered on objects in words (step 1.11: the journal) — by resource id. */
const FOOD_NAME: Readonly<Record<string, string>> = {
  berries: 'ягоды',
  nuts: 'орехи',
  roots: 'коренья',
};

/** Kinds of weather in words (step 1.10): the journal, the panel. */
export const WEATHER_NAME: Record<WeatherKind, string> = {
  clear: 'ясно',
  cloudy: 'облачно',
  rain: 'дождь',
  snow: 'снег',
};

/** «−6°», «+12°», «0°» — a temperature for the panel (step 1.10), rounded to a degree. */
export function temperatureText(degrees: number): string {
  const whole = Math.round(degrees);
  if (whole === 0) return '0°';
  return `${whole > 0 ? '+' : '−'}${Math.abs(whole)}°`;
}

/**
 * The cause of an event in words; `source` — the event it points to, already in words
 * (`describeEvent`), when the cause is an event; `needName` — the name of a need of the settlement.
 */
export function describeCause(
  cause: Cause,
  source: string | null,
  needName: (id: string) => string = (id) => id,
): string {
  if (cause.kind === 'rule') return RULE_CAUSE[cause.rule];
  if (cause.kind === 'need') return `у жителя ${cause.villager} ${NEED_GONE[cause.need]}`;
  if (cause.kind === 'decision') {
    // Step 3.2: work for the settlement names the need it is for (data/board.json).
    const need = cause.need === undefined ? '' : ` (нужда «${needName(cause.need)}»)`;
    return `решение жителя ${cause.villager}: ${ACTIVITY_NAME[cause.activity]}${need}`;
  }
  return source === null ? `#${cause.event}` : `#${cause.event} ${source}`;
}

/** Who an event of the feed is about: its sex and name (step 2.1), as far as the feed knows. */
export interface FeedWho {
  sex: Sex;
  name: string;
}

/**
 * A line of the observer's event feed: the event told for a viewer, with who it was (by name —
 * step 2.1); null — not for the feed. (Which events go to the feed is decided by src/ui/feed.ts.)
 */
export function feedText(event: WorldEvent, who: FeedWho | undefined): string | null {
  // Not seen arriving (a test's journal): by the sex the event carries, if any.
  const sex = who?.sex ?? ('sex' in event ? event.sex : undefined);
  const name = who?.name ?? (sex ? WHO[sex] : 'житель');
  const female = sex === 'female';
  switch (event.type) {
    case 'villager_arrived':
      // Step 2.9: after the creation — a wanderer taken in at the camp.
      return event.tick === 0
        ? `${female ? 'Пришла' : 'Пришёл'} ${name}`
        : `${female ? 'Странница' : 'Странник'} ${name} ${female ? 'пришла' : 'пришёл'} к костру`;
    case 'need_ran_out':
      return event.need === 'sleep' ? null : `${capitalize(name)} ${RAN_OUT[event.need]}`;
    case 'villager_nearly_died':
      return `${capitalize(name)} чуть не ${female ? 'умерла' : 'умер'} ${NEAR_DEATH_OF[event.need]}`;
    case 'villager_fainted':
      return `${capitalize(name)} ${female ? 'упала' : 'упал'} без сил — не спал${female ? 'а' : ''}`;
    case 'villager_died':
      return `${female ? 'Умерла' : 'Умер'} ${name}, ${yearsText(event.age)} — ${DIED_OF[event.reason]}`;
    case 'beasts_came':
      return event.villager === 0
        ? BEAST_TEXT.came(event.lit)
        : `${capitalize(name)} ${female ? 'встретила' : 'встретил'} в лесу ${BEAST_TEXT.met(event.species)}`;
    case 'villager_mauled':
      return `${capitalize(name)} ${female ? 'ранена' : 'ранен'} — ${BEAST_TEXT.attacked(event.species)}`;
    case 'beast_struck':
      return `${capitalize(name)} ${event.killed ? bySex(event.sex, 'убил', 'убила') : bySex(event.sex, 'отогнал', 'отогнала')} ${BEAST_TEXT.struck(event.species, event.killed)}`;
    case 'fire_lit':
      return event.first
        ? `${capitalize(name)} ${female ? 'развела' : 'развёл'} первый костёр`
        : `${capitalize(name)} ${female ? 'развела' : 'развёл'} костёр`;
    case 'fire_out':
      return event.cause.kind === 'rule' && event.cause.rule === 'rain'
        ? 'Костёр залило дождём'
        : 'Костёр погас — прогорели дрова';
    case 'villager_conceived':
      return `${capitalize(name)} ждёт ребёнка`;
    case 'villager_born': {
      const born = event.sex === 'female' ? 'Родилась' : 'Родился';
      const twin = event.twin ? ' — двойня' : '';
      const gift = giftedText(event.sex, event.gifted);
      return `${born} ${event.name}${twin}${gift === '' ? '' : `, ${gift}`}`;
    }
    default:
      return null;
  }
}

/**
 * The first thing of its kind (step 3.1): «Зоран сделал первое рубило». `first` — of the recipe
 * (data/recipes.json).
 */
export function firstItemText(who: FeedWho | undefined, sex: Sex, first: string): string {
  return `${capitalize(who?.name ?? WHO[sex])} ${bySex(sex, 'сделал', 'сделала')} ${first}`;
}

/** A building is begun (step 3.3): «Зоран разметил место под шалаш». */
export function buildingBegunText(who: FeedWho | undefined, sex: Sex, def: string): string {
  const name = capitalize(who?.name ?? WHO[sex]);
  return `${name} ${bySex(sex, 'разметил', 'разметила')} место под ${BUILT[def]?.what ?? def}`;
}

/** It is finished (step 3.3): «Шалаш готов — строили Зоран, Весана и ещё 2». */
export function buildingFinishedText(
  def: string,
  builders: readonly (FeedWho | undefined)[],
): string {
  const what = capitalize(BUILT[def]?.what ?? def);
  const names = builders.flatMap((who) => (who ? [who.name] : []));
  if (names.length === 0) return `${what} готов`;
  const shown = names.length > 3 ? [...names.slice(0, 2), `ещё ${names.length - 2}`] : names;
  const list =
    shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(', ')} и ${shown.at(-1)!}`;
  return `${what} готов — ${names.length === 1 ? 'построено в одиночку:' : 'строили'} ${list}`;
}

/**
 * A burial for the feed (step 2.8): «Зоран погребён — проводили Весана, Турена и Ладко»; more than
 * three — «… и ещё 2»; none came — «Зоран погребён».
 */
export function burialText(
  dead: FeedWho | undefined,
  sex: Sex,
  mourners: readonly (FeedWho | undefined)[],
): string {
  const buried = `${dead?.name ?? WHO[sex]} ${bySex(sex, 'погребён', 'погребена')}`;
  const names = mourners.map((who) => who?.name ?? 'житель');
  if (names.length === 0) return buried;
  const shown = names.length > 3 ? names.slice(0, 2) : names;
  const rest = names.length - shown.length;
  const list =
    rest > 0
      ? `${shown.join(', ')} и ещё ${rest}`
      : shown.length === 1
        ? shown[0]!
        : `${shown.slice(0, -1).join(', ')} и ${shown.at(-1)!}`;
  return `${buried} — ${names.length === 1 ? bySex(mourners[0]?.sex ?? 'male', 'проводил', 'проводила') : 'проводили'} ${list}`;
}

/**
 * Wanderers seen coming (step 2.9) for the feed: «К стоянке идёт странник Мирослав», «К стоянке идут
 * странники: Мирослав и Добра».
 */
export function wanderersText(names: readonly string[], sexes: readonly Sex[]): string {
  if (names.length === 1) {
    return `К стоянке ${bySex(sexes[0] ?? 'male', 'идёт странник', 'идёт странница')} ${names[0]}`;
  }
  const women = sexes.every((sex) => sex === 'female');
  const list = `${names.slice(0, -1).join(', ')} и ${names.at(-1)}`;
  return `К стоянке идут ${women ? 'странницы' : 'странники'}: ${list}`;
}

/** «Зоран и Весана поссорились» — a quarrel for the feed (step 2.6). */
export function quarrelText(a: FeedWho | undefined, b: FeedWho | undefined): string {
  return `${a?.name ?? 'житель'} и ${b?.name ?? 'житель'} поссорились`;
}

/** The words of a trait of data/traits.json (the texts do not import the data). */
export interface TraitWords {
  /** «трудолюбивый». */
  name: string;
  /** «трудолюбивая». */
  nameF: string;
  /** «трудолюбие» — the same in the accusative. */
  noun: string;
}

/**
 * Levels of mastery (step 2.7, GDD §4.6) by the sex: the name and «стал кем» (the instrumental).
 */
export const SKILL_LEVEL: Record<
  SkillLevel,
  { male: string; female: string; maleAs: string; femaleAs: string }
> = {
  novice: { male: 'новичок', female: 'новичок', maleAs: 'новичком', femaleAs: 'новичком' },
  apprentice: {
    male: 'подмастерье',
    female: 'подмастерье',
    maleAs: 'подмастерьем',
    femaleAs: 'подмастерьем',
  },
  adept: { male: 'умелец', female: 'умелица', maleAs: 'умельцем', femaleAs: 'умелицей' },
  master: { male: 'мастер', female: 'мастерица', maleAs: 'мастером', femaleAs: 'мастерицей' },
  legend: { male: 'легенда', female: 'легенда', maleAs: 'легендой', femaleAs: 'легендой' },
};

/** A level of mastery by the sex: «умелец» / «умелица». */
export function levelName(level: SkillLevel, sex: Sex): string {
  return sex === 'female' ? SKILL_LEVEL[level].female : SKILL_LEVEL[level].male;
}

/** Whom one learned from, for the feed: «у отца», «у матери», «у Зорана». */
export type TeacherWord = 'mother' | 'father' | 'other' | null;

/**
 * A skill's new level for the feed (step 2.7): «Даним стал подмастерьем в собирательстве, учась у
 * отца», «Весана стала мастерицей в собирательстве».
 */
export function skillLevelText(
  who: FeedWho | undefined,
  sex: Sex,
  level: SkillLevel,
  nameIn: string,
  teacher: TeacherWord,
): string {
  const name = capitalize(who?.name ?? WHO[sex]);
  const as = sex === 'female' ? SKILL_LEVEL[level].femaleAs : SKILL_LEVEL[level].maleAs;
  const from =
    teacher === 'mother'
      ? ', учась у матери'
      : teacher === 'father'
        ? ', учась у отца'
        : teacher === 'other'
          ? ', учась у старших'
          : '';
  return `${name} ${bySex(sex, 'стал', 'стала')} ${as} ${nameIn}${from}`;
}

/** Where a trait came from, for the debug journal. */
const TRAIT_ORIGIN_WORD: Record<TraitOrigin, string> = {
  birth: 'случайно',
  parent: 'от родителя',
  nurture: 'воспитание',
  hunger: 'голод в детстве',
  orphan: 'потеря родителя',
};

/** «матери», «отца», «старших». */
const FROM_GENITIVE: Record<TraitSource, string> = {
  mother: 'матери',
  father: 'отца',
  elder: 'старших',
};

/** A trait by the sex: «трудолюбивый» / «трудолюбивая». */
export function traitName(words: TraitWords, sex: Sex): string {
  return sex === 'female' ? words.nameF : words.name;
}

/**
 * A trait formed (step 2.6) for the feed: «Пережив голод, Малуша обрела запасливость», «Лишившись
 * отца, Зорен рано обрёл самостоятельность», «Зорен перенял от матери трудолюбие», «Зорен вырос —
 * трудолюбивый».
 */
export function traitFormedText(
  who: FeedWho | undefined,
  sex: Sex,
  origin: TraitOrigin,
  from: TraitSource | null,
  words: TraitWords,
): string {
  const name = who?.name ?? WHO[sex];
  const gained = bySex(sex, 'обрёл', 'обрела');
  switch (origin) {
    case 'hunger':
      return `Пережив голод, ${name} ${gained} ${words.noun}`;
    case 'orphan':
      return `Лишившись ${FROM_GENITIVE[from ?? 'elder']}, ${name} рано ${gained} ${words.noun}`;
    case 'nurture':
    case 'parent':
      return `${capitalize(name)} ${bySex(sex, 'перенял', 'переняла')} от ${FROM_GENITIVE[from ?? 'elder']} ${words.noun}`;
    case 'birth':
      return `${capitalize(name)} ${bySex(sex, 'вырос', 'выросла')} — ${traitName(words, sex)}`;
  }
}

/** «Зоран и Весана стали жить вместе» — a union for the feed (step 2.3), by the names it knows. */
export function unionText(a: FeedWho | undefined, b: FeedWho | undefined): string {
  return `${a?.name ?? 'житель'} и ${b?.name ?? 'жительница'} стали жить вместе`;
}

// ── The chronicle, the family tree, the population (step 2.10, GDD §11.4) ───────────────────

/** A list of names: «Весана», «Весана и Зоран», «Весана, Зоран и Турена». */
export function namesList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} и ${names.at(-1)!}`;
}

/**
 * The words of the chronicle's templates (data/chronicle.json) that are made here: who the parents
 * are, what is special about a newborn, who saw the dead off.
 */
export const CHRONICLE_WORDS = {
  /** «мать — Весана, отец — Зоран». */
  parents: (mother: string | null, father: string | null) =>
    [mother === null ? null : `мать — ${mother}`, father === null ? null : `отец — ${father}`]
      .filter((part) => part !== null)
      .join(', '),
  /** «, двойня, на редкость сильная, слабые лёгкие» — or ''. */
  note: (sex: Sex, twin: boolean, gifted: readonly Talent[], frail: boolean) => {
    const parts: string[] = [];
    if (twin) parts.push('двойня');
    const gift = giftedText(sex, gifted);
    if (gift !== '') parts.push(gift);
    if (frail) parts.push('слабые лёгкие — дитя родни');
    return parts.length === 0 ? '' : ` (${parts.join(', ')})`;
  },
  /** « — проводили Весана, Турена и ещё 3» — or ''. */
  mourners: (who: readonly FeedWho[]) => {
    if (who.length === 0) return '';
    const names = who.map((one) => one.name);
    const shown = names.length > 3 ? names.slice(0, 2) : names;
    const rest = names.length - shown.length;
    const list = rest > 0 ? `${shown.join(', ')} и ещё ${rest}` : namesList(shown);
    const saw = who.length === 1 ? bySex(who[0]!.sex, 'проводил', 'проводила') : 'проводили';
    return ` — ${saw} ${list}`;
  },
  age: (years: number) => yearsText(years),
  reason: (reason: DeathReason) => DIED_OF[reason],
  /** A need that ran out: «голодает»; nearly died of: «от голода». */
  need: (need: Need) => RAN_OUT[need],
  nearDeath: (need: Deadly) => NEAR_DEATH_OF[need],
  /** «стал умельцем в собирательстве»: the level in the instrumental. */
  level: (level: SkillLevel, sex: Sex) =>
    sex === 'female' ? SKILL_LEVEL[level].femaleAs : SKILL_LEVEL[level].maleAs,
  count: (people: number) => countOf(people, FORMS.person),
  /** One not known by name (a test's journal). */
  someone: (sex: Sex | undefined) => (sex ? WHO[sex] : 'житель'),
} as const;

/** The window of history: the chronicle, the family tree, the population (step 2.10). */
/** «из 13 веток», «из 21 ветки» — the genitive after a number; `forms` as in data/board.json. */
export function genitive(n: number, forms: readonly string[]): string {
  return n % 10 === 1 && n % 100 !== 11 ? forms[1]! : forms[2]!;
}

/** The window «Нужды поселения» (step 3.2): its needs are named in data/board.json. */
export const NEEDS = {
  button: 'Нужды',
  buttonTitle: 'Чего не хватает поселению и кто чем занят',
  title: 'Нужды поселения',
  close: 'Закрыть',
  why: 'Зачем',
  workers: 'Заняты',
  people: 'Кто чем занят',
  goTo: (name: string) => `${name}: показать на карте`,
  urgency: {
    urgent: 'срочно',
    needed: 'нужно',
    later: 'терпит',
    waits: 'ждёт',
    met: 'хватает',
    idle: 'не нужно',
  } satisfies Record<Urgency, string>,
  /** Why nothing can be done about a need now. */
  blocked: {
    season: 'Сейчас не взять: орехи поспеют осенью',
    no_wood: 'Сухих веток поблизости не осталось — ждут, пока нападают новые',
    wood_first: 'Сначала — дрова: в куче их слишком мало',
    no_fire: 'Сначала — огонь: костёр не горит',
    no_place: 'Рядом с костром нет ровного свободного места для постройки',
  } satisfies Record<Blocked, string>,
  /** «есть 3 из 13 веток, ещё 10 несут»; `left` — «осталось 3 вещи». */
  count(
    need: { have: number; want: number; coming: number },
    unit: readonly string[],
    shows: 'stock' | 'left',
  ): string {
    const { have, want, coming } = need;
    if (shows === 'left') {
      return `Лежит на земле: ${countOf(want, unit as unknown as Forms)}${coming > 0 ? `, за ${coming} уже идут` : ''}`;
    }
    return `Есть ${have} из ${want} ${genitive(want, unit)}${coming > 0 ? `, ещё ${coming} на подходе` : ''}`;
  },
  voices: (voices: number, people: number) =>
    voices === people
      ? 'Просят все'
      : `${plural(voices, ['Просит', 'Просят', 'Просят'])} ${voices} из ${people}`,
  summary(open: number, busy: number): string {
    if (open === 0) return 'Всего хватает — можно и отдохнуть.';
    const needs = `${countOf(open, ['нужда', 'нужды', 'нужд'])} ${plural(open, ['не закрыта', 'не закрыты', 'не закрыто'])}`;
    const work =
      busy === 0
        ? 'за общее дело сейчас никто не взялся'
        : `за общим делом ${countOf(busy, FORMS.person)}`;
    return `${needs}, ${work}. Вождя ещё нет: чем громче просят люди, тем срочнее нужда.`;
  },
  quiet(met: readonly string[], idle: readonly string[]): string {
    const parts = [];
    if (met.length > 0) parts.push(`Хватает: ${met.join(', ')}.`);
    if (idle.length > 0) parts.push(`Сейчас не нужно: ${idle.join(', ')}.`);
    return parts.join(' ');
  },
  forNeed: (short: string) => `общее дело: ${short}`,
  own: (villager: Villager) =>
    villager.plan.activity === 'kindle' || villager.plan.activity === 'stoke'
      ? 'общее дело: огонь в костре'
      : 'свои дела',
  /** The line of the card: for whose sake the villager works. */
  task: (short: string, have: number, want: number, voices: number) =>
    `Ради чего: ${short} — было ${have} из ${want}, ${plural(voices, ['просил', 'просили', 'просили'])} ${countOf(voices, FORMS.person)}`,
};

export const HISTORY = {
  button: 'Летопись',
  buttonTitle: 'Летопись, родословное древо и население по годам (клавиша L)',
  title: 'История рода',
  tabs: { chronicle: 'Летопись', tree: 'Древо', population: 'Население' },
  close: 'Закрыть',
  /** The filter of the chronicle by importance (GDD §11.4). */
  filterLabel: 'Показывать',
  filter: { daily: 'всё', notable: 'значимое', epochal: 'эпохальное' },
  filterTitle: {
    daily: 'Все записи: быт, значимое и эпохальное',
    notable: 'Значимое и эпохальное: союзы, рождения, смерти, странники',
    epochal: 'Только вехи рода',
  },
  levelName: { daily: 'быт', notable: 'значимое', epochal: 'эпохальное' },
  year: (year: number) => `Год ${year}`,
  entries: (n: number) => countOf(n, FORMS.entry),
  entryHint: 'Щелчок — камера летит к месту, открывается карточка',
  empty: 'Пока летописать нечего',
  milestone: 'Веха',
  /** The family tree. */
  treeHint:
    'Щелчок по человеку — его карточка. Сверху — первая пара и пришлые, ниже — их дети и внуки. Бледные — умершие',
  lensLabel: 'Подсветить',
  lens: { none: 'ничего', hair: 'цвет волос', eyes: 'цвет глаз', kin: 'родню' },
  lensTitle: {
    none: 'Без подсветки',
    hair: 'Откуда у выбранного цвет волос: у кого из предков он виден или скрыт',
    eyes: 'Откуда у выбранного цвет глаз: у кого из предков он виден или скрыт',
    kin: 'Кто родня выбранному и насколько близкая; с кем ему нельзя в союз',
  },
  lensPick: 'Выберите человека щелчком — подсветка покажется от него',
  lensOf: (name: string) => `от: ${name}`,
  /** Years of life under a portrait: «3 — 61», «12 —», «до мира — 40» (years of the world). */
  lifeYears: (born: number | null, died: number | null) =>
    `${born === null ? 'до мира' : born} — ${died === null ? '' : died}`.trim(),
  /** The same in words, for the hint: «родился в год 3, умер в год 61». */
  lifeTitle: (sex: Sex, born: number | null, died: number | null) =>
    `${bySex(sex, 'родился', 'родилась')} ${born === null ? 'до сотворения мира' : `в год ${born}`}${died === null ? '' : `, ${bySex(sex, 'умер', 'умерла')} в год ${died}`}`,
  generation: (n: number) => `${n}-е поколение`,
  came: (sex: Sex) => bySex(sex, 'пришлый', 'пришлая'),
  founder: 'из первой пары',
  frail: 'слабые лёгкие',
  /** What the lens says of a person. */
  shows: (value: string) => value,
  carries: (value: string) => `скрыто: ${value}`,
  kinship: (percent: number) => `родство ${percent.toLocaleString('ru-RU')} %`,
  forbidden: 'союз нельзя',
  self: 'выбран',
  stats: (people: number, alive: number, generations: number) =>
    `${countOf(people, FORMS.person)} в древе · живы ${formatCount(alive)} · поколений ${formatCount(generations)}`,
  /** The population chart. */
  chartTitle: 'Жителей на конец года',
  chartPeople: 'жителей',
  chartBorn: 'рождения',
  chartDied: 'смерти',
  chartCame: 'пришли',
  chartYear: 'год',
  chartSummary: (now: number, most: number, mostYear: number, born: number, died: number) =>
    `Сейчас ${countOf(now, FORMS.person)} · больше всего — ${formatCount(most)} (год ${mostYear}) · родились ${formatCount(born)} · умерли ${formatCount(died)}`,
} as const;

// ── The villager's card (step 2.1) ───────────────────────────────────────────────────────────

/** A word by the sex: «пришёл» / «пришла». */
function bySex(sex: Sex, male: string, female: string): string {
  return sex === 'female' ? female : male;
}

/** Whom one lost (step 2.8: «потерял отца»), by the sex of the dead: the accusative. */
const LOST_KIN = {
  mother: 'мать',
  father: 'отца',
  husband: 'мужа',
  wife: 'жену',
  son: 'сына',
  daughter: 'дочь',
} as const;

/** The kin of one who remembers: its mother, father, spouse, children by ids. */
export type KinIds = Pick<Villager, 'mother' | 'father' | 'spouse' | 'children'>;

/** Who the dead `id` (of sex `sex`) was to one with kin `kin`; null — not kin. */
function lostKin(kin: KinIds, id: number, sex: Sex): keyof typeof LOST_KIN | null {
  if (kin.mother === id) return 'mother';
  if (kin.father === id) return 'father';
  if (kin.spouse === id) return sex === 'female' ? 'wife' : 'husband';
  if (kin.children.includes(id)) return sex === 'female' ? 'daughter' : 'son';
  return null;
}

/**
 * What a villager remembers, in words (./profile.ts `Memory`), without the date. `kin` — its kin
 * (step 2.8: the death of a relative — «Потерял отца — Зоран, старость»).
 */
export function memoryText(memory: Memory, sex: Sex, kin?: KinIds): string {
  switch (memory.kind) {
    case 'arrived':
      return memory.tick === 0
        ? `${bySex(sex, 'Пришёл', 'Пришла')} к стоянке в день сотворения мира`
        : `${bySex(sex, 'Пришёл к стоянке странником', 'Пришла к стоянке странницей')}`;
    case 'first_fire':
      return `${bySex(sex, 'Развёл', 'Развела')} первый костёр стоянки`;
    case 'fainted':
      return `${bySex(sex, 'Упал', 'Упала')} без сил — долго не ${bySex(sex, 'спал', 'спала')}`;
    case 'near_death':
      return `Чуть не ${bySex(sex, 'умер', 'умерла')} ${NEAR_DEATH_OF[memory.need]}`;
    case 'loss': {
      const lost = kin ? lostKin(kin, memory.villager, memory.sex) : null;
      return lost
        ? `${bySex(sex, 'Потерял', 'Потеряла')} ${LOST_KIN[lost]} — ${memory.name}, ${DIED_OF[memory.reason]}`
        : `${bySex(memory.sex, 'Умер', 'Умерла')} ${memory.name} — ${DIED_OF[memory.reason]}`;
    }
    case 'union':
      return `${bySex(sex, 'Стал жить вместе с женой', 'Стала жить вместе с мужем')} — ${memory.name}`;
    case 'child':
      return `${bySex(memory.sex, 'Родился сын', 'Родилась дочь')} ${memory.name}`;
    case 'born':
      return `${bySex(sex, 'Родился', 'Родилась')} у стоянки`;
    case 'mauled':
      return `${bySex(sex, 'Ранен', 'Ранена')} — ${BEAST_TEXT.attacked(memory.species)}`;
    case 'slayer':
      return `${memory.killed ? bySex(sex, 'Убил', 'Убила') : bySex(sex, 'Отогнал', 'Отогнала')} ${BEAST_TEXT.struck(memory.species, memory.killed)}`;
  }
}

/**
 * Why a villager does what it does — the reason of its plan for a viewer (from its journal of
 * decisions: the last decision says how the plan came; the scales say what presses now).
 * `decision` — the last of the journal (undefined — it has decided nothing yet); `night` — it is
 * night now.
 */
export function whyOf(villager: Villager, decision: Decision | undefined, night: boolean): string {
  const sex = villager.sex;
  const value = (need: Need) => Math.round(villager.needs[need]);
  if (villager.action.kind === 'carried') return 'младенец — сам ещё не ходит';
  if (!decision) return `ещё ничего не ${bySex(sex, 'решал', 'решала')} — отдыхает с начала мира`;
  if (decision.why === 'faint') {
    return `${bySex(sex, 'упал', 'упала')} без сил — долго не ${bySex(sex, 'спал', 'спала')}`;
  }
  const before =
    decision.ahead === null || decision.plan !== villager.plan.activity
      ? ''
      : ` — сначала это, потом ${AHEAD_WORDS[decision.ahead]}`;
  switch (villager.plan.activity) {
    case 'rest':
      return decision.why === 'failed'
        ? 'задуманное не вышло — отдыхает и думает, что дальше'
        : 'свои нужды утолены, посильного дела сейчас нет';
    case 'sleep':
      return night
        ? 'ночь — время спать'
        : `${bySex(sex, 'устал', 'устала')} — сон ${value('sleep')}`;
    case 'eat':
      return `${bySex(sex, 'проголодался', 'проголодалась')} — сытость ${value('food')}${before}`;
    case 'drink':
      return `хочет пить — жажда ${value('water')}${before}`;
    case 'haul':
      return villager.task?.need === 'scattered'
        ? 'на земле лежит брошенное — пропадёт, если не прибрать'
        : 'под деревьями лежат ветки — их нужно снести в кучу для костра';
    case 'kindle':
      return 'костёр не горит, а в куче есть дрова';
    case 'stoke':
      return 'костёр прогорает — нужны дрова';
    case 'sit':
      return 'вечер — время посидеть у огня';
    case 'warm':
      return `${bySex(sex, 'замёрз', 'замёрзла')} — тепло ${value('warmth')}`;
    case 'scout':
      return `вся знакомая еда собрана — ищет новую${before}`;
    case 'store':
      return villager.load?.resource === 'berries' ||
        (villager.action.kind === 'pick' && villager.action.food === 'berries')
        ? 'собирает ягоды у стоянки в общий запас'
        : 'осень — запасает еду на зиму';
    case 'talk':
      return decision.why === 'invited'
        ? `${bySex(sex, 'с ним', 'с ней')} заговорили`
        : `хочется поговорить — общение ${value('social')}`;
    case 'roam':
      return `хочется отдохнуть душой — досуг ${value('leisure')}`;
    case 'play':
      return 'ребёнок играет у стоянки';
    case 'follow':
      return 'держится рядом со старшими';
    case 'feed':
      return 'ребёнок проголодался — несёт ему еду';
    case 'bury':
      return 'умер человек — тело надо предать земле';
    case 'mourn':
      return `умер близкий человек — ${bySex(sex, 'пришёл', 'пришла')} проводить`;
    case 'visit':
      return 'тоскует по ушедшему близкому — навещает могилу';
    case 'supply':
      return 'не всем хватает орудий и корзин — нужно сырьё для них';
    case 'craft':
      return 'сырьё готово — с орудиями и корзиной работа спорится';
    case 'equip':
      return 'в мастерской лежит готовая вещь, а такой у себя нет';
    case 'timber':
      return 'людям негде спать под крышей — для стройки нужны жерди и ветви';
    case 'build':
      return 'людям негде спать под крышей — вместе стройка идёт быстрее';
    case 'come':
      return `${bySex(sex, 'странник', 'странница')} — ${bySex(sex, 'увидел', 'увидела')} дым стоянки и идёт к людям`;
    // Step 3.9: a beast by the camp or in the forest — each by its courage.
    case 'hide':
      return 'рядом зверь — страшно, у огня спокойнее';
    case 'defend':
      return `рядом зверь — ${bySex(sex, 'решил', 'решила')} защищать своих`;
    case 'shield':
      return 'рядом зверь — надо увести ребёнка к огню';
    case 'order':
      return 'так велел наблюдатель';
  }
}

/** What a villager put off for a precaution (`Decision.ahead`): «потом за едой». */
const AHEAD_WORDS: Readonly<Record<string, string>> = {
  eat: 'за едой',
  drink: 'к воде',
  scout: 'на разведку',
  rest: 'отдых',
  sleep: 'сон',
  haul: 'работа',
  kindle: 'огонь',
  stoke: 'дрова в костёр',
  sit: 'к огню',
  warm: 'греться',
  store: 'запасы',
  talk: 'поговорить',
  roam: 'прогулка',
  play: 'поиграть',
  follow: 'за старшими',
  feed: 'покормить ребёнка',
  craft: 'мастерить',
  supply: 'за сырьём',
  timber: 'за жердями',
  build: 'стройка',
};

/**
 * A relation −100…+100 in a word (step 2.2): hostility, dislike, acquaintance, liking, friendship,
 * closeness. The edges are the card's, not the game's (GDD §4.7 gives only the number).
 */
export function relationWord(value: number): string {
  if (value <= -60) return 'вражда';
  if (value <= -20) return 'неприязнь';
  if (value < 15) return 'знакомы';
  if (value < 40) return 'симпатия';
  if (value < 70) return 'дружба';
  return 'близость';
}

/** «+45», «−12», «0». */
function signed(value: number): string {
  if (value === 0) return '0';
  return `${value > 0 ? '+' : '−'}${Math.abs(value)}`;
}

/** The words of the villager's card (step 2.1, GDD §11.4). */
/** Where the body of one who died is (step 2.8), for its card. */
const REST_TEXT = {
  lying: 'Тело лежит, ещё не погребено',
  carried: 'Тело несут к месту погребения',
  burying: 'Тело предают земле',
  buried: 'Покоится в могиле с камнем у стоянки',
} as const;

export const CARD = {
  /** «мужчина, 20 лет». */
  who: (sex: Sex, years: number) => `${WHO[sex]}, ${countOf(years, FORMS.year)}`,
  /** A child (step 2.3): «девочка, меньше года», «мальчик, 2 года». */
  child: (sex: Sex, years: number) =>
    `${bySex(sex, 'мальчик', 'девочка')}, ${years < 1 ? 'меньше года' : countOf(years, FORMS.year)}`,
  /** A teenager (8–14, step 2.4): «подросток, 10 лет». */
  teen: (_sex: Sex, years: number) => `подросток, ${countOf(years, FORMS.year)}`,
  /** An elder (50+, step 2.4): «старик, 54 года» / «пожилая женщина, 54 года». */
  elder: (sex: Sex, years: number) =>
    `${bySex(sex, 'старик', 'пожилая женщина')}, ${countOf(years, FORMS.year)}`,
  /** A woman with child (step 2.3). */
  expecting: 'ждёт ребёнка',
  /** One who died (step 2.8): «мужчина, прожил 58 лет — старость». */
  deadWho: (sex: Sex, years: number, reason: DeathReason) =>
    `${WHO[sex]}, ${years < 1 ? bySex(sex, 'не прожил и года', 'не прожила и года') : `${bySex(sex, 'прожил', 'прожила')} ${countOf(years, FORMS.year)}`} — ${DIED_OF[reason]}`,
  /**
   * The years of a life (step 2.8, what the grave keeps): «годы жизни: 3 — 61»; one who came from
   * nowhere at the creation — «годы жизни: до сотворения мира — 38».
   */
  lifeYears: (born: number | null, died: number) =>
    `годы жизни: ${born === null ? 'до сотворения мира' : born} — ${died}`,
  /** Where its body is (step 2.8). */
  rest: (kind: 'lying' | 'carried' | 'burying' | 'buried') => REST_TEXT[kind],
  /**
   * Where it comes from: the first pair came at the creation; a wanderer (step 2.9) — when it came;
   * the born — their date of birth and generation (step 2.9: «родилась: год 12, весна · 3-е поколение»).
   */
  origin: (sex: Sex, came: number | null, date: string, generation: number) =>
    came === 0
      ? `${bySex(sex, 'пришёл', 'пришла')} при сотворении мира`
      : came !== null
        ? `${bySex(sex, 'пришёл странником', 'пришла странницей')}: ${date}`
        : `${bySex(sex, 'родился', 'родилась')}: ${date} · ${generation}-е поколение`,
  now: 'Сейчас',
  why: 'Почему',
  needs: 'Нужды',
  family: 'Семья',
  mother: 'Мать',
  father: 'Отец',
  spouse: (sex: Sex) => bySex(sex, 'Жена', 'Муж'),
  children: 'Дети',
  unknownMother: 'неизвестна',
  unknownFather: 'неизвестен',
  none: 'нет',
  /** A relative in the list: «Любава», a dead one — «Любава †». */
  kin: (name: string, alive: boolean) => (alive ? name : `${name} †`),
  kinTitle: (name: string) => `Открыть карточку: ${name}`,
  /** Relations with acquaintances (step 2.2, GDD §4.7). */
  relations: 'Отношения',
  /** A relation in words and its number: «дружба, +45». */
  /** A relation (step 2.2); with a newcomer not yet close (step 2.9, GDD §8.7) — «чужак». */
  relation: (value: number, stranger = false) =>
    `${stranger && value < 15 ? 'чужак' : relationWord(value)}, ${signed(Math.round(value))}`,
  relationsEmpty: (sex: Sex) => `Пока ни с кем не ${bySex(sex, 'знаком', 'знакома')}`,
  relationsMore: (n: number) => `…и ещё ${n}`,
  /** Genes (step 2.5, GDD §4.4). */
  heredity: 'Наследственность',
  looks: 'Облик',
  carries: 'Несёт скрытое',
  figure: 'Стать',
  marks: 'Приметы',
  features: 'Особенности',
  talents: 'Задатки',
  /** «кожа смуглая, волосы рыжие, глаза серые». */
  lookList: (looks: readonly (readonly [string, string])[]) =>
    looks.map(([gene, name]) => `${gene} ${name}`).join(', '),
  /** «Сила 7 · Ум 9». */
  talentList: (talents: readonly (readonly [string, number])[]) =>
    talents.map(([name, value]) => `${name} ${value}`).join(' · '),
  /** Character (step 2.6, GDD §4.5). */
  character: 'Характер',
  /** Where a trait came from: «в отца», «перенял от матери», «после голода в детстве». */
  traitOrigin: (origin: TraitOrigin, from: TraitSource | null, sex: Sex) => {
    switch (origin) {
      case 'birth':
        return 'от рождения';
      case 'parent':
        return from === 'mother' ? 'в мать' : 'в отца';
      case 'nurture':
        return `${bySex(sex, 'перенял', 'переняла')} от ${FROM_GENITIVE[from ?? 'elder']}`;
      case 'hunger':
        return 'после голода в детстве';
      case 'orphan':
        return `рано без ${FROM_GENITIVE[from ?? 'elder']}`;
    }
  },
  /** A trait with where it came from and what it does: «в отца · чаще берётся за работу». */
  traitLine: (origin: string, hint: string) => `${origin} · ${hint}`,
  /** Traits the childhood has yet to form. */
  forming: (n: number) =>
    n === 1 ? 'ещё одна черта сложится к 15 годам' : `ещё ${n} черты сложатся к 15 годам`,
  formingTitle: 'складывается',
  /** A trait that waits for its system: shown, but it does nothing yet. */
  traitWaits: 'пока ни в чём не видно',
  /** Skills (step 2.7, GDD §4.6). */
  skills: 'Навыки',
  /** «34 · подмастерье». */
  skillLine: (value: number, level: SkillLevel, sex: Sex) =>
    `${Math.floor(value)} · ${levelName(level, sex)}`,
  /** Whom it learns from now: «учится у матери», «учится у отца», «учитель — Зоран». */
  learnsFrom: (kin: 'mother' | 'father' | null, name: string) =>
    kin === 'mother' ? 'учится у матери' : kin === 'father' ? 'учится у отца' : `учитель — ${name}`,
  /** The mood in a word (step 2.7, GDD §4.2). */
  moodWord: (value: number) =>
    value < 25
      ? 'тяжело на душе'
      : value < 45
        ? 'не в духе'
        : value < 65
          ? 'ровное'
          : value < 85
            ? 'хорошее'
            : 'отличное',
  /** A memory colouring the mood: «Родилась дочь Турена +15». */
  moodPart: (memory: string, points: number) =>
    `${memory} ${points > 0 ? '+' : '−'}${Math.abs(points)}`,
  /** Its traits colour the mood: «весёлый нрав». */
  fear: (sex: Sex) => bySex(sex, 'напуган', 'напугана'),
  moodTraits: (nouns: readonly string[]) => nouns.join(', '),
  /** Things of its own (step 3.1): «Рубило — прослужит долго». */
  things: 'Вещи',
  thingsEmpty: 'Пока нет — ни корзины, ни орудий',
  /** How worn a thing is, by the share of its uses left (0…1). */
  wear: (left: number) =>
    left > 0.6 ? 'прослужит долго' : left > 0.2 ? 'ещё послужит' : 'скоро износится',
  memory: 'Память',
  memoryEmpty: (sex: Sex) => `Пока ничего не ${bySex(sex, 'запомнил', 'запомнила')}`,
  portrait: (name: string) => `Портрет: ${name}`,
} as const;

// ── Saves ────────────────────────────────────────────────────────────────────────────────────

const DAMAGED: Record<NonNullable<LoadError['reason']>, string> = {
  unreadable: 'не удалось прочитать',
  cut: 'файл обрезан или испорчен',
  no_version: 'нет номера версии',
  no_world: 'в нём нет мира',
  no_header: 'не хватает заголовка',
  header_mismatch: 'заголовок не совпадает с миром',
  hash_mismatch: 'данные мира изменены или испорчены (не сходится контрольная сумма)',
};

/** Why a save did not open — for the player (src/sim/save.ts gives the code). */
export function loadErrorText(error: LoadError): string {
  const found = error.versions?.found ?? '?';
  const current = error.versions?.current ?? '?';
  switch (error.code) {
    case 'empty':
      return 'Сохранение пустое.';
    case 'not_save':
      return 'Это не сохранение «Первого костра».';
    case 'damaged':
      return `Сохранение повреждено: ${DAMAGED[error.reason ?? 'unreadable']}.`;
    case 'too_new':
      return `Сохранение сделано более новой версией игры (формат ${found}, а эта версия понимает до ${current}).`;
    case 'too_old':
      return `Сохранение сделано старой версией игры (формат ${found}, а эта версия — ${current}): с тех пор мир устроен иначе, и перенести его нельзя.`;
  }
}

/** A warning about a save that did open. */
export function loadWarningText(warning: LoadWarning): string {
  switch (warning.code) {
    case 'data_changed':
      return 'Числа в таблицах данных изменились после сохранения — мир продолжится по новым.';
  }
}

/**
 * Size of save text for people: «1,7 МБ», «16 КБ» — about the size of the same save as a file
 * (save text is almost all Latin letters and digits: a byte each).
 */
export function storedSize(length: number): string {
  const kilobytes = length / 1024;
  return kilobytes < 1024
    ? `${Math.max(1, Math.round(kilobytes))} КБ`
    : `${(kilobytes / 1024).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} МБ`;
}

/** Messages of the autosave slot and of saving. */
export const SAVE_TEXT = {
  noStorage:
    'Браузер не даёт игре хранилище (частный режим или запрет данных сайтов) — автосохранения не будет. Сохраняйте мир в файл.',
  storageFull: (size: string) =>
    `Хранилище браузера переполнено (сохранение — ${size}): автосохранение не записано. Сохраните мир в файл.`,
  storageRefused: (why: string) =>
    `Браузер не дал записать автосохранение (${why}). Сохраните мир в файл.`,
  notSaved: (why: string) => `Мир не сохранился: ${why}.`,
  savedToFile: (name: string) => `Сохранено в файл «${name}»`,
} as const;

// ── The title menu ───────────────────────────────────────────────────────────────────────────

export const MENU = {
  gameTitle: 'ПЕРВЫЙ КОСТЁР',
  gameTagline: 'симулятор эволюции цивилизации',
  label: 'Меню',
  details: (detail: string) => `Подробности: ${detail}`,
  /** «год 2 · зима · день 2 из 3, зерно 7» — a world in one line (`date` — `dateOf`). */
  worldLine: (date: string, seed: number) => `${date}, зерно ${seed}`,
  savedProblemTitle: 'Сохранённый мир не открылся',
  savedProblemText: (why: string) =>
    `${why} Можно начать новый мир или загрузить сохранение из файла.`,
  noStorageTitle: 'Мир не будет сохраняться сам',
  eraseText: (world: string) => `Текущий мир (${world}) сотрётся.`,
  cancel: 'Отмена',
  continueTitle: 'Продолжить',
  continueSeed: (seed: number, tick: number) => `зерно ${seed} · тик ${formatCount(tick)}`,
  seedLabel: 'Зерно мира',
  seedWord: 'зерно',
  reroll: 'Случайное зерно',
  begin: 'Начать',
  seedError: (max: number) => `Зерно — целое число от 0 до ${formatCount(max)}`,
  newTitle: 'Новый мир',
  newTagline: 'одно зерно — одна история',
  newAsk: 'Начать новый мир?',
  newYes: 'Начать новый',
  newFailed: 'Новый мир не начался',
  fileFailed: (name: string) => `Файл «${name}» не открылся`,
  fileProblemText: (why: string) => `${why} Можно выбрать другой файл или начать новый мир.`,
  openAsk: (name: string, world: string) => `Открыть «${name}» (${world})?`,
  openYes: 'Открыть',
  loadTitle: 'Загрузить из файла',
  loadSub: 'мир, сохранённый в файл (.json)',
} as const;

// ── The observer's panel (step 1.6) ──────────────────────────────────────────────────────────

export const HUD = {
  population: (n: number) => `${formatCount(n)}`,
  populationTitle: (n: number) => `Жителей: ${formatCount(n)}`,
  phaseTitle: (phase: DayPhase) => `Время суток: ${PHASE_NAME[phase]}`,
  /** The weather in the top bar (step 1.10): «Погода: снег, −8°». */
  weatherTitle: (kind: WeatherKind, degrees: number) =>
    `Погода: ${WEATHER_NAME[kind]}, ${temperatureText(degrees)}`,
  speedLabel: 'Скорость',
  speedTitle: (speed: number, key: string) =>
    speed === 0 ? `Пауза (${key})` : `Скорость ×${speed} (клавиша ${key})`,
  pauseKey: 'пробел',
  lagging: 'не успевает',
  laggingTitle: 'Компьютер не успевает считать мир на этой скорости — он идёт медленнее',
  menu: 'Мир',
  menuTitle: 'Мир: сохранение, клавиши, выход в меню',
  feedTitle: 'События',
  feedToggle: 'Свернуть или развернуть события',
  cardTitle: (sex: Sex | undefined, id: number) =>
    sex ? `${WHO_TITLE[sex]} · житель ${id}` : `Житель ${id}`,
  /** The card of a dead villager (step 2.1): its name, of what and when it died. */
  deadTitle: (name: string) => `${name} †`,
  feedEmpty: 'Пока ничего не случилось',
  feedHint: 'Щелчок по событию — камера летит к месту',
  close: 'Закрыть',
  doing: (text: string) => text,
  chosenHint: 'Щелчок по жителю — выбрать, по пустому месту — снять выбор',
  /** The world panel (the «Мир» menu). */
  tick: (tick: number) => `тик\u00a0${formatCount(tick)}`,
  keysSpeed: 'пробел — пауза, 1–4 — скорость',
  zoomLine: (zoom: number) =>
    `масштаб ${zoomName(zoom)} (колесо, щипок, +/−) · карту двигать мышью, пальцем, WASD/стрелками`,
  fromUrl: (seed: number) => `Зерно ${seed}, из адреса`,
  savedAt: (date: string, tick: number) => `Сохранён: ${date}, тик\u00a0${formatCount(tick)}`,
  notSavedYet: 'Ещё не сохранялся',
  hintUrl:
    'Мир задан адресом и сам не сохраняется. Чтобы вернуться к нему позже — сохраните в файл.',
  hintSaved: 'Сохраняется сам: раз в игровой год и при закрытии вкладки.',
  toFile: 'Сохранить в файл',
  toMenu: 'В меню',
  bubbles: (on: boolean) => `Пузырьки мыслей: ${on ? 'вкл' : 'выкл'} (B)`,
  bubblesTitle: 'Значки над головами: чего хочет житель. Клавиша B — включить или выключить',
  /** The layer of the map (step 3.6): «Слой карты: износ земли (L)». */
  layer: (name: string | null) => `Слой карты: ${name ?? 'нет'} (L)`,
  layerTitle: 'Что показать поверх карты. Клавиша L — следующий слой',
  warn: (text: string) => `⚠ ${text}`,
  debug: (text: string) => `Отладка: ${text}`,
} as const;

/**
 * The layers of the map (step 3.6): the name, what it tells, and a word for each step of colour
 * (src/render/mapLenses.ts), from the least.
 */
export const LAYERS: Readonly<
  Record<MapLayer, { name: string; note: string; steps: readonly string[] }>
> = {
  wear: {
    name: 'износ земли',
    note: 'Где ходят чаще — там земля вытоптана',
    steps: ['следы', 'примято', 'тропа', 'дорога'],
  },
};

/** Debug clicks on the world (`debug=1`, step 1.3). */
export const DEBUG = {
  chosen: (sex: Sex | undefined, id: number) =>
    `${sex === 'female' ? 'выбрана' : 'выбран'} ${villagerName(sex, id)}`,
  goes: (who: string, x: number, y: number) => `${who} идёт к тайлу (${x}, ${y})`,
  goesSteps: (who: string, x: number, y: number, steps: number) =>
    `${who} идёт к тайлу (${x}, ${y}): шагов ${steps}`,
  howTo: 'щелчок по жителю — выбрать, по карте — отправить его туда',
  howToShort: 'щелчок по жителю — выбрать, по карте — отправить туда',
  refused: (x: number, y: number, why: string) => `тайл (${x}, ${y}): ${why}`,
  why: {
    blocked: 'туда нельзя встать — вода, дерево, куст или там другой житель',
    unreachable: 'туда не дойти — путь отрезан водой',
    too_far: 'слишком далеко — поиск пути сдался',
  },
} as const;

/** Problems at the start of the game (src/main.ts). */
export const START = {
  failed: 'Игра не запустилась',
  brokenRefs: 'Битые ссылки в таблицах данных',
} as const;

// ── Debug scenes ─────────────────────────────────────────────────────────────────────────────

/** Scene `clock` (step 0.2). */
export const CLOCK = {
  keys: 'пробел — пауза · 1–4 — ×1 ×2 ×5 ×20',
  journal: 'Журнал событий',
  meta: (tick: number, day: number, seed: number) =>
    `тик ${formatCount(tick)} · день мира ${formatCount(day)} · зерно ${seed}`,
  speed: 'скорость',
  journalMeta: (id: number, tick: number) => `#${id} · тик ${formatCount(tick)}`,
} as const;

/** Scene `stylesheet` (step 0.4). */
export const STYLESHEET = {
  caption: (zoom: number) => `Лист стиля · эпоха 0 · стоянка у реки · ${zoomName(zoom)}`,
} as const;

/** Scene `palette` (step 0.4). */
export const PALETTE_SCENE = {
  title: 'Мастер-палитра',
  intro: (colours: number, seasonal: number, ramps: number) =>
    `${colours} цветов мира + цвет тени + служебные + ${seasonal} сезонных (шаг 1.10: подмена травы, песка и листвы весной, осенью и зимой) · ${ramps} рядов, в каждом цвета идут от тёмного к светлому · под образцом — имя цвета, код и сколько спрайтов его используют`,
  alpha: (percent: number) => ` · прозрачность ${percent} %`,
  screens: 'экраны',
  people: (skins: number, hairs: number) =>
    `Перекраска жителей: ${skins} тонов кожи × ${hairs} цветов волос — один рисунок, подмена рядов палитры`,
  /** «кожа светлая» → «светлая»: the ramp's title without the word of its group. */
  shortRamp: (title: string) => title.replace(/^(кожа|волосы) /, ''),
} as const;

/** Scene `gallery` (step 0.3). */
export const GALLERY = {
  kinds: {
    tile: 'Тайлы',
    object: 'Объекты',
    item: 'Предметы',
    character: 'Персонажи',
    icon: 'Значки',
  },
  kind: {
    tile: 'тайл',
    object: 'объект',
    item: 'предмет',
    character: 'персонаж',
    icon: 'значок',
  },
  seconds: (ms: number) => `${(ms / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} с`,
  wrongFile: (name: string, file: string) =>
    `спрайт «${name}»: лежит в файле ${file}.ts — имя файла должно совпадать с именем`,
  noSprite: (name: string, known: string) => `Нет спрайта «${name}». Есть: ${known || 'ни одного'}`,
  oneFrame: (name: string) => `${name}: 1 кадр`,
  frames: (name: string, count: number, cycle: string) =>
    `${name}: ${countOf(count, FORMS.frame)}, цикл ${cycle}`,
  atlas: (width: number, height: number, frames: number) =>
    `Атлас: ${width}×${height}, ${countOf(frames, FORMS.frame)} всех спрайтов на одном холсте, ×2`,
  details: (name: string, kind: string, size: string, x: number, y: number, ramps: string) =>
    `${name} · ${kind} · ${size} · привязка (${x}, ${y}) · ряды палитры: ${ramps}`,
  anchorCaption: (scale: number) => `×${scale}, крестик — точка привязки`,
  isDefault: ', по умолчанию',
  still: '1 кадр, неподвижный',
  timing: (count: number, cycle: string) => `${countOf(count, FORMS.frame)}, цикл ${cycle}`,
  animation: (name: string, isDefault: string, timing: string) =>
    `Анимация «${name}»${isDefault}: ${timing}`,
  frameCaption: (index: number, ms: number) => `${index} · ${ms} мс`,
  together: 'вместе',
  swaps: 'Перекраска (подмена рядов палитры)',
  base: 'основной',
  legend: 'Легенда',
  title: 'Галерея спрайтов',
  intro: (count: number, width: number, height: number, ms: string) =>
    `${countOf(count, FORMS.sprite)} · атлас ${width}×${height} собран за ${ms} мс · ?scene=gallery&amp;sprite=имя — один спрайт крупно`,
  problems: 'Ошибки в спрайтах',
} as const;

/** Scene `data` (step 0.5). */
export const DATA_SCENE = {
  categories: { food: 'Еда', material: 'Материалы', product: 'Изделия' },
  places: {
    forest: 'лес',
    edge: 'опушка',
    scatter: 'россыпь',
    meadow: 'луг',
    forage: 'корм у опушки',
  },
  yes: 'да',
  no: 'нет',
  none: '—',
  pieces: (n: number) => `${n} шт.`,
  spoilsNever: 'не портится',
  spoilsDays: (days: string) => `${days} сут`,
  weight: (place: string, weight: number) => `${place} · вес ${weight}`,
  litter: (resource: string, max: number, days: string) =>
    `${resource} · до ${max} · раз в ${days} сут`,
  title: 'Таблицы данных',
  intro: (
    tables: number,
    resources: number,
    terrain: number,
    objects: number,
    numbers: number,
    refsOk: boolean,
  ) =>
    `Содержание игры живёт в файлах <b>data/*.json</b>, а не в коде: новая строка в таблице — новый ресурс на этой странице. ${tables} таблицы · ${resources} ресурсов · ${terrain} типов земли · ${objects} видов объектов карты · ${numbers} параметров баланса. Все таблицы проверены при загрузке${refsOk ? ', ссылки на спрайты и виды земли — тоже' : ''}.`,
  brokenRefs: (count: number, list: string) => `Битые ссылки в таблицах (${count}):\n${list}`,
  resources: (file: string) => `Ресурсы — ${file}`,
  resourcesMeta:
    'Значок — спрайт ресурса: так стопка лежит на земле. Стопка — сколько лежит на одном тайле и сколько уносят руки; еда считается в рационах (еда взрослого на сутки). Портится — под навесом; под дождём втрое быстрее.',
  resourceHeads: ['', 'Название · id · эпоха', 'Стопка', 'Портится'],
  ground: (file: string) => `Земля — ${file}`,
  groundMeta: (walk: string) =>
    `Скорость — относительно травы; тиков на тайл — сколько идёт взрослый (${walk} по траве, balance.json). Вид — как земля нарисована (тайлы и переходы, src/art/terrain.ts).`,
  groundHeads: ['', 'Название · id', 'Проходима', 'Скорость', 'Тиков на тайл', 'Вид'],
  covers: (file: string) => `Тропы — ${file}`,
  coversMeta:
    'Земля вытаптывается под ногами (GDD §6.1, шаг 3.6): каждый шаг прибавляет износ, каждые сутки часть его зарастает. Дошёл износ до порога — у тайла новое покрытие: по нему ходят быстрее, и люди сами начинают держаться тропы. На стоянке вместо троп — вытоптанная площадка. Под дождём дорогу развозит.',
  coverHeads: ['', 'Название · id', 'Где бывает', 'Износ от', 'Скорость', 'В дождь'],
  coverPlaces: { anywhere: 'везде', ways: 'вне стоянки', camp: 'на стоянке' },
  objects: (file: string) => `Объекты карты — ${file}`,
  objectsMeta:
    'Деревья, кусты, камни, цветы — то, что стоит на тайле (GDD §2.2). Место и вес — где их ставит генератор карты и как часто среди соседей по месту; состояние — как объект выглядит (первое — начальное); еда — что с него собирают и съедают на месте (шаг 1.4): урожай за год, в какие сезоны собирают, когда зреет (шаг 1.11); роняет — что падает с него на соседний свободный тайл и как часто (шаг 1.7).',
  objectHeads: [
    '',
    'Название · id',
    'Проходим',
    'Состояния',
    'Место · вес',
    'Еда на нём',
    'Роняет',
    'Спрайт',
  ],
  animals: (file: string) => `Животные — ${file}`,
  animalsMeta:
    'Дикие животные (GDD §3.2, шаг 3.7): земля кормит столько, сколько помещается по площади, — до этого предела они размножаются; кого берут чаще, чем рождается, тех не остаётся, и пришлые приходят с края земли лишь через годы. Стада держатся вместе, пасутся, на рассвете идут к воде, сторонятся людей и шума стоянки.',
  habitats: { land: 'суша', water: 'вода' },
  animalLimit: (tiles: string) => `одно на ${tiles} тайлов`,
  animalYears: (adult: string, life: string) => `взрослый с ${adult} · живёт ${life}`,
  predator: (hunts: readonly string[], avoids: string) =>
    `${hunts.length > 0 ? `хищник, добыча: ${hunts.join(', ').toLowerCase()}` : 'хищник-одиночка, зимой спит'} · от людей ближе ${avoids} уходит`,
  animalShy: (person: string, camp: string) => `человек ближе ${person} · стоянка ближе ${camp}`,
  animalHeads: [
    '',
    'Название · id',
    'Где живёт',
    'В группе',
    'Предел',
    'Приплод',
    'Возраст, лет',
    'Тиков на тайл: шаг / бег',
    'Убегает',
  ],
  names: (file: string) => `Имена — ${file}`,
  namesMeta:
    'Имена жителей складываются из слогов культурного набора (GDD §8.6, шаг 2.1): корень и окончание своего пола — «Рад» + «омир» = Радомир, «Люб» + «ава» = Любава. Среди живых имена не повторяются; пропущенные сочетания не даются.',
  nameHeads: ['Набор · id', 'Корни', 'Мужские окончания', 'Женские окончания', 'Не даются', 'Имён'],
  nameCount: (male: number, female: number) => `${male} мужских, ${female} женских`,
  looks: (file: string) => `Видимые признаки — ${file}`,
  looksMeta:
    'Внешность наследуется (GDD §4.4, шаг 2.5): кожа, рост и сложение — среднее родителей ± ступень (варианты идут по шкале); волосы и глаза — два аллеля, по одному от родителя, виден тот, что выше в списке, — рыжий ребёнок у тёмноволосых родителей бывает, только если оба несут скрытый аллель. Вес — как часто вариант у пришедших со стороны.',
  geneModels: { blend: 'среднее', dominance: 'аллели' },
  lookOrder: (place: number, of: number) => `${place} из ${of}`,
  lookHeads: ['Цвет', 'Вариант · id', 'Признак', 'Порядок', 'Вес', 'Рампа'],
  heredity: (file: string) => `Приметы и особенности — ${file}`,
  heredityMeta:
    'Редкие приметы (по ним род узнаётся через поколения) и наследственные особенности (GDD §4.4, шаг 2.5): у пришедшего со стороны — с шансом «Шанс», ребёнку — от каждого родителя с шансом «Наследуется», а если не досталась — снова с шансом «Шанс».',
  heredityKinds: { mark: 'примета', feature: 'особенность' },
  heredityEffects: {
    conception: 'зачатие',
    twins: 'близнецы',
    child_death: 'детская смертность',
    old_age: 'смерть от старости',
  },
  heredityActs: 'действует',
  heredityHeads: ['Название · id', 'Вид', 'Шанс', 'Наследуется', 'Влияет', 'Ждёт'],
  skills: (file: string) => `Навыки — ${file}`,
  skillsMeta:
    'GDD §4.6, шаг 2.7: навык 0–100 растёт от практики занятий своего списка; ведущий задаток — его потолок и скорость (GDD §4.4); рядом с умелым учатся ×1,5–2, подросток — ×2; без практики угасает. Числа — раздел «Навыки» баланса ниже.',
  skillHeads: [
    'Навык · id',
    'Задаток',
    'Физический',
    'Упражняют занятия',
    'Чем проявляется',
    'Ждёт',
  ],
  skillPhysical: (physical: boolean) => (physical ? 'да' : 'нет'),
  made: (file: string) => `Изделия — ${file}`,
  madeMeta:
    'GDD §5.2, шаг 3.1: вещи делают на мастерской у стоянки из сырья, собранного с валунов и деревьев (data/materials.json). Вещь служит заданное число раз — ходок или собранных порций — и изнашивается; что поселение умеет делать, — в data/abilities.json.',
  madeHeads: ['Изделие · id', 'Из чего', 'Работа', 'Помогает', 'Служит, раз', 'Нужно умение'],
  needs: (file: string) => `Нужды поселения — ${file}`,
  needsMeta:
    'Доска нужд (GDD §2.3, шаг 3.2): чего не хватает стоянке. Срочность — сумма жалоб жителей; чем она громче, тем ближе ценность работы ко второму числу. Рядом: голод и жажда растут до 1, отдых — 0,15.',
  needsHeads: ['Нужда · id', 'Зачем', 'Какой работой закрывают', 'Ценность работы'],
  need: (name: string, count: number) => (count > 1 ? `${name} ×${count}` : name),
  thingCarry: (times: string, works: string) => `ноша ×${times}: ${works}`,
  thingSpeed: (times: string, works: string) => `быстрее ×${times}: ${works}`,
  traits: (file: string) => `Черты характера — ${file}`,
  traitsMeta:
    'У жителя 3–4 черты (GDD §4.5, шаг 2.6): каждая у ребёнка с шансом 40 % — от отца или матери, 30 % — складывается в детстве (голод, потеря родителя) или перенимается у растивших к 15 годам, остальное — случайно по весу. Двух черт из одной пары не бывает. Черты меняют охоту к занятиям (множитель «характер» GDD §2.3) и ладят или ссорят в разговоре (GDD §4.7).',
  traitGroups: {
    work: 'труд',
    mind: 'ум',
    social: 'общение',
    courage: 'смелость',
    values: 'ценности',
    ambition: 'амбиции',
    special: 'особые',
  },
  traitEvents: { hunger: 'голод', orphan: 'сиротство' },
  traitTargets: {
    rest: 'отдых',
    sleep: 'сон',
    eat: 'еда',
    drink: 'питьё',
    haul: 'ветки в кучу',
    kindle: 'розжиг',
    stoke: 'подкладывать дрова',
    sit: 'сидеть у огня',
    warm: 'греться',
    scout: 'разведка',
    store: 'запас еды',
    talk: 'разговор',
    roam: 'прогулка',
    play: 'игра',
    follow: 'ходить за старшими',
    feed: 'кормить детей',
    bury: 'хоронить',
    mourn: 'провожать',
    visit: 'навещать могилы',
    supply: 'сырьё для вещей',
    craft: 'мастерить',
    equip: 'брать готовое',
    timber: 'жерди и ветви',
    build: 'строить',
    roam_reach: 'даль прогулок',
    mood: 'настроение',
    learning: 'учёба',
    courage: 'смелость',
  },
  traitHarmony: (value: string) => `лад в разговоре ${value}`,
  traitHeads: ['Черта · id', 'Группа', 'Пара', 'Вес', 'Складывается', 'Влияет', 'Ждёт'],
  balance: (file: string) => `Баланс — ${file}`,
  balanceMeta: (season: string, year: string, days: number, minutes: string) =>
    `Числа GDD §2.1 и §13.1; карта — §2.2 и §3.1; потребности и выбор действия — §4.2, §13.2 и §2.3. Ядро симуляции берёт время отсюда: сезон — ${season}, год — ${year} (${days} сут, ${minutes} мин на ×1).`,
  balanceHeads: ['Что', 'Значение', 'Поле'],
  howTo:
    'Как добавить ресурс: строка в data/resources.json (и, если нужен новый значок, файл src/art/sprites/<id>.ts) → npm test проверит таблицу и ссылку на спрайт. Подробно — docs/ARCHITECTURE.md, «Таблицы данных».',
  /** Units of the balance as the schema names them (src/data/tables.ts). */
  unitTicks: 'тиков',
  unitRations: 'рационов',
  /** After the year's crop of an object (step 1.11): «за год». */
  perYear: 'за год',
  /** When the crop of an object ripens (step 1.11): «зреет весной». */
  ripens: (season: Season) => `зреет ${SEASON_WHEN[season]}`,
  /** Units of the balance (the schema, src/data/tables.ts) and their forms after a number. */
  units: {
    тиков: FORMS.tick,
    лет: FORMS.year,
    сезонов: FORMS.season,
    тайлов: FORMS.tile,
    рационов: FORMS.ration,
    пунктов: FORMS.point,
    записей: ['запись', 'записи', 'записей'],
    охапок: FORMS.armful,
    веток: FORMS.branch,
  } as Readonly<Record<string, Forms>>,
} as const;
