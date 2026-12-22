/**
 * The data tables as a whole, together with what they refer to outside src/data: sprites and
 * looks of the ground (src/art). src/data cannot import src/art, so these references are checked
 * here — a resource pointing to a sprite that does not exist fails with the file, record and
 * field named. And the promise of step 0.5: a new record in a table shows up in the scene
 * `data` without touching the code.
 */
import { describe, expect, it } from 'vitest';
import { checkDataRefs } from '../src/app/dataRefs.ts';
import {
  animalRows,
  balanceGroups,
  coverRows,
  objectRows,
  resourceGroups,
  terrainRows,
} from '../src/app/dataScene.ts';
import { SPRITES } from '../src/art/registry.ts';
import { TERRAIN_LOOKS } from '../src/art/terrain.ts';
import { DATA, RAW_TABLES } from '../src/data/index.ts';
import { formatIssue } from '../src/data/schema.ts';
import { loadTables, type RawTables } from '../src/data/tables.ts';
import { TRODDEN } from '../src/sim/objects.ts';

type Json = Record<string, unknown>;

/** A copy of the real tables with some change. */
function tablesWith(
  change: (tables: { resources: Json[]; terrain: Json[]; objects: Json[] }) => void,
) {
  const copy = structuredClone(RAW_TABLES) as {
    resources: Json[];
    terrain: Json[];
    objects: Json[];
  };
  change(copy);
  return loadTables(copy as unknown as RawTables);
}

describe('таблицы данных целиком', () => {
  it('ссылки на спрайты, виды земли и рампы палитры существуют', () => {
    expect(checkDataRefs(DATA).map(formatIssue)).toEqual([]);
    // Every resource names its sprite, and the ones with a pile or a carried look — those too (1.7).
    const piles = DATA.resources.records.filter((resource) => resource.pile !== null).length;
    const carried = DATA.resources.records.filter((resource) => resource.carry !== null).length;
    expect(DATA.external.length).toBe(
      DATA.resources.records.length +
        piles +
        carried +
        DATA.terrain.records.length +
        // Covers of the ground that show (step 3.6).
        DATA.covers.records.filter((cover) => cover.look !== null).length +
        DATA.objects.records.length +
        DATA.looks.records.filter((variant) => variant.ramp !== null).length +
        // Every species of animals: a male, a female, a young one (step 3.7).
        3 * DATA.animals.records.length +
        // Every building (step 3.3).
        DATA.buildings.records.length +
        // Every need of the settlement: its picture in the window (step 3.2).
        DATA.board.records.length,
    );
  });

  it('объект карты — спрайт вида «объект»; несколько состояний — анимации спрайта', () => {
    const sprites = new Map(SPRITES.map((sprite) => [sprite.name, sprite]));
    for (const def of DATA.objects.records) {
      const sprite = sprites.get(def.sprite)!;
      expect(sprite.kind, def.id).toBe('object');
      // A state is shown by the animation of the same name; one state may use the default one.
      // Trodden down (step 3.6) — not drawn at all.
      const shown = def.states.filter((state) => state !== TRODDEN);
      if (shown.length > 1) {
        for (const state of shown) expect(Object.keys(sprite.animations), def.id).toContain(state);
      }
    }
  });

  it('ссылка объекта на несуществующий спрайт — понятная ошибка', () => {
    const data = tablesWith((t) => {
      t.objects.find((r) => r.id === 'oak')!.sprite = 'tre';
    });
    expect(checkDataRefs(data).map(formatIssue)).toEqual([
      'data/objects.json · запись «oak» · поле «sprite»: ссылка на несуществующий спрайт «tre» — может быть, «tree»?',
    ]);
  });

  it('у генератора карты есть всё нужное: деревья, кусты, камни, цветы', () => {
    const places = new Set(DATA.objects.records.map((def) => def.place).filter((p) => p !== null));
    expect([...places].sort()).toEqual(['edge', 'forage', 'forest', 'meadow', 'scatter']);
    // The hearth (step 1.9) is built by the people, not placed by the generator.
    expect(DATA.objects.get('campfire')).toMatchObject({ place: null, weight: 0, walkable: false });
    expect(DATA.objects.get('campfire').states).toEqual(['out', 'burning']);
    expect(DATA.objects.get('oak')).toMatchObject({ walkable: false, place: 'forest' });
    expect(DATA.objects.get('berry_bush').states).toEqual(['ripe', 'empty']);
    expect(DATA.objects.get('flowers').walkable).toBe(true);
  });

  it('ссылка на несуществующий спрайт — понятная ошибка', () => {
    const data = tablesWith((t) => {
      t.resources.find((r) => r.id === 'berries')!.sprite = 'berris';
    });
    expect(checkDataRefs(data).map(formatIssue)).toEqual([
      'data/resources.json · запись «berries» · поле «sprite»: ссылка на несуществующий спрайт «berris» — может быть, «berries»?',
    ]);
  });

  it('ссылка на несуществующий вид земли — понятная ошибка', () => {
    const data = tablesWith((t) => {
      t.terrain.find((r) => r.id === 'sand')!.look = 'mud';
    });
    expect(checkDataRefs(data).map(formatIssue)).toEqual([
      'data/terrain.json · запись «sand» · поле «look»: ссылка на несуществующий вид земли «mud»',
    ]);
  });

  it('спрайт ресурса — предмет (или объект на земле, как ветки)', () => {
    const kinds = new Map(SPRITES.map((sprite) => [sprite.name, sprite.kind]));
    for (const resource of DATA.resources.records) {
      expect(['item', 'object'], resource.id).toContain(kinds.get(resource.sprite));
    }
  });

  it('у каждого спрайта-предмета есть ресурс, у каждого вида земли — тип земли', () => {
    const used = new Set(DATA.resources.records.map((r) => r.sprite));
    const orphans = SPRITES.filter((s) => s.kind === 'item' && !used.has(s.name));
    expect(orphans.map((s) => s.name)).toEqual([]);
    const looks = new Set(DATA.terrain.records.map((t) => t.look));
    expect(TERRAIN_LOOKS.filter((look) => !looks.has(look.id)).map((l) => l.id)).toEqual([]);
  });

  it('все ресурсы эпохи 0 из GDD §5.2: 10 видов еды, 12 материалов (и 2 стройматериала шага 3.3), 11 изделий', () => {
    const epoch0 = DATA.resources.records.filter((r) => r.era === 0);
    const count = (category: string) => epoch0.filter((r) => r.category === category).length;
    expect([count('food'), count('material'), count('product')]).toEqual([10, 14, 11]);
    // Numbers given by GDD §13.2: berries 3 days, meat and fish 2, roots one season (3 days).
    expect(DATA.resources.get('berries').spoilDays).toBe(3);
    expect(DATA.resources.get('meat').spoilDays).toBe(2);
    expect(DATA.resources.get('fish').spoilDays).toBe(2);
    expect(DATA.resources.get('roots').spoilDays).toBe(DATA.balance.time.daysPerSeason);
  });

  it('вода непроходима, трава — эталон скорости (шаг 1.3)', () => {
    expect(DATA.terrain.get('grass')).toMatchObject({ walkable: true, speed: 1 });
    for (const water of ['shallow_water', 'deep_water']) {
      expect(DATA.terrain.get(water)).toMatchObject({ walkable: false, speed: null });
    }
  });
});

describe('сцена data показывает таблицы как есть', () => {
  it('новая запись в resources.json видна в сцене без правки кода', () => {
    const data = tablesWith((t) => {
      t.resources.push({
        id: 'acorns',
        name: 'Жёлуди',
        category: 'food',
        era: 0,
        stack: 5,
        spoilDays: 6.5,
        pile: null,
        carry: null,
        sprite: 'nuts',
      });
    });
    expect(checkDataRefs(data)).toEqual([]);
    const food = resourceGroups(data).find((group) => group.category === 'food')!;
    expect(food.rows.at(-1)).toEqual({
      id: 'acorns',
      name: 'Жёлуди',
      sprite: 'nuts',
      stack: '5 рационов',
      spoils: '6,5 сут',
      era: '0',
    });
    expect(food.rows).toHaveLength(11);
  });

  it('ресурсы по категориям, в порядке файла', () => {
    const groups = resourceGroups(DATA);
    expect(groups.map((g) => [g.title, g.rows.length])).toEqual([
      ['Еда', 10],
      // Step 3.3: poles and boughs besides the 12 of the GDD (ADR-049).
      ['Материалы', 14],
      ['Изделия', 11],
    ]);
    expect(groups[0]!.rows[0]).toEqual({
      id: 'berries',
      name: 'Ягоды',
      sprite: 'berries',
      stack: '2 рациона',
      spoils: '3 сут',
      era: '0',
    });
    expect(groups[0]!.rows.find((r) => r.id === 'wild_honey')!.spoils).toBe('не портится');
    expect(groups[1]!.rows[0]!.stack).toBe('10 шт.');
  });

  it('земля: скорость и сколько тиков на тайл', () => {
    expect(terrainRows(DATA).map((r) => [r.id, r.walkable, r.speed, r.ticksPerTile])).toEqual([
      ['grass', 'да', '×1', '4 тика'],
      ['dirt', 'да', '×1,1', '3,6 тика'],
      ['sand', 'да', '×0,8', '5 тиков'],
      ['shallow_water', 'нет', '—', '—'],
      ['deep_water', 'нет', '—', '—'],
    ]);
  });

  it('тропы: где бывают, порог износа, скорость посуху и в дождь (шаг 3.6, GDD §6.1)', () => {
    expect(coverRows(DATA).map((r) => [r.id, r.place, r.from, r.speed, r.wetSpeed])).toEqual([
      ['untouched', 'везде', '0', '×1', '×1'],
      ['trampled', 'везде', '20', '×1,05', '×1,05'],
      ['trail', 'вне стоянки', '60', '×1,15', '×1,15'],
      ['road', 'вне стоянки', '150', '×1,3', '×0,8'],
      ['yard', 'на стоянке', '60', '×1,05', '×1,05'],
    ]);
  });

  it('объекты карты: проходимость, состояния, место генератора', () => {
    const rows = objectRows(DATA);
    expect(rows.map((r) => r.id)).toEqual(DATA.objects.records.map((d) => d.id));
    expect(rows.find((r) => r.id === 'berry_bush')).toEqual({
      id: 'berry_bush',
      name: 'Малина',
      sprite: 'berry_bush',
      walkable: 'нет',
      states: 'ripe → empty',
      place: 'опушка · вес 1',
      harvest: 'Ягоды · 0,75 рациона за год → empty · весна, лето, осень · зреет весной',
      litter: '—',
    });
    expect(rows.find((r) => r.id === 'oak')!.harvest).toBe('—');
    expect(rows.find((r) => r.id === 'oak')!.litter).toBe('Ветки · до 3 · раз в 10 сут');
    // What is gathered and eaten on the spot is food.
    for (const def of DATA.objects.records) {
      if (def.harvest) expect(DATA.resources.get(def.harvest.food).category, def.id).toBe('food');
    }
    expect(rows.find((r) => r.id === 'flowers')!.walkable).toBe('да');
  });

  it('животные: вид, где живёт, стадо, предел, приплод, возраст, шаг, пугливость (шаг 3.7)', () => {
    const rows = animalRows(DATA);
    expect(rows.map((r) => r.id)).toEqual(DATA.animals.records.map((d) => d.id));
    expect(rows.find((r) => r.id === 'deer')).toEqual({
      id: 'deer',
      name: 'Олень',
      sprites: ['deer_stag', 'deer_doe', 'deer_fawn'],
      habitat: 'суша',
      group: '3–9',
      limit: 'одно на 170 тайлов',
      young: 'весна · 75 % · 1',
      years: 'взрослый с 2 · живёт 10–15',
      pace: '7 / 2',
      shy: 'человек ближе 7 · стоянка ближе 11',
    });
    expect(rows.find((r) => r.id === 'fish')!.shy).toBe('—');
  });

  it('баланс: каждое число с пояснением из схемы', () => {
    const groups = balanceGroups(DATA);
    expect(groups.map((g) => g.title)).toEqual([
      'Время (GDD §2.1, §13.1)',
      'Движение (GDD §13.1)',
      'Жизнь (GDD §13.1)',
      'Жители: ходьба и отдых у дома (шаг 1.3)',
      'Потребности: шкалы 0–100, 100 — нужды нет (GDD §4.2; сытость и жажда — вдесятеро дольше, решение владельца, ADR-024)',
      'Сон: полезность «спать» = нужда² × множитель фазы суток + прибавка фазы (GDD §4.2)',
      'Еда и питьё (GDD §13.2)',
      'Выбор действия: полезность = нужда² × доступность (GDD §2.3)',
      'Предметы: стоянка, куча, ноша, падение веток (GDD §5.1, шаг 1.7)',
      'Запас еды на стоянке (шаг 1.11b): что, сколько, как быстро собирают',
      'Доска нужд поселения (GDD §2.3, шаг 3.2): сколько запасать и кто берётся за дело',
      'Мастерская на земле и вещи жителей (шаг 3.1, GDD §7.4)',
      'Стройка и ночлег под крышей (шаг 3.3, GDD §6.3)',
      'Костёр: дрова, огонь, вечер у огня (GDD §7.4, §13.3, шаг 1.9)',
      'Общение и отношения (GDD §4.7, шаг 2.2): отношения знакомых −100…+100, разговор, совместное время',
      'Досуг (GDD §4.2, шаг 2.2): посиделки у огня, прогулки',
      'Семья (GDD §4.7, §4.8, шаг 2.3): союз, зачатие, беременность, роды, младенец',
      'Генетика (GDD §4.4, шаг 2.5): видимые признаки, скрытые задатки, мутации',
      'Характер (GDD §4.5, шаг 2.6): сколько черт, откуда они берутся, совместимость и ссоры',
      'Навыки (GDD §4.6, шаг 2.7): рост от практики, задатки, учитель, угасание, влияние на работу',
      'Старость (GDD §4.3, шаг 2.8): слабеют с 50 лет, с 45 — растёт шанс умереть от старости',
      'Погребение и траур (GDD §4.3, шаг 2.8): тело несут к месту погребения, близкие собираются, могила с камнем; потом навещают',
      'Родство (GDD §4.4, §2.5, шаг 2.9): коэффициент родства по общим предкам, запрет браков с третьего поколения',
      'Дикие животные (шаг 3.7, GDD §3.2): общие числа; виды — data/animals.json',
      'Хищники (шаг 3.9, GDD §9.2): общие числа; повадки вида — data/animals.json, «Хищник»',
      'Люди и опасность (шаг 3.9, GDD §9.2, §4.2, §2.5): кто бежит, кто встречает, раны, безопасность',
      'Странники (GDD §2.5, §4.9, шаг 2.9): приходят с края карты к костру, приносят новую кровь',
      'Журнал событий (шаг 2.10, ADR-044): вехи жизни хранятся всегда, будни — сводкой',
      'Настроение (GDD §4.2, шаг 2.7): из потребностей и воспоминаний; влияет на скорость работы и учения',
      'Износ земли и тропы (шаг 3.6, GDD §6.1); стадии покрытия — data/covers.json',
      'Погода и температура (GDD §3.2, шаг 1.10): температура = сезон + время суток + погода',
      'Карта (GDD §2.2, §3.1, §3.3)',
    ]);
    const rows = new Map(groups.flatMap((g) => g.rows).map((r) => [r.key, r.value]));
    expect(rows.get('time.ticksPerDay')).toBe('400 тиков');
    expect(rows.get('time.phasePercent')).toBe('рассвет 10 % · день 50 % · закат 10 % · ночь 30 %');
    expect(rows.get('life.fertileAge')).toBe('с 16 лет · по 45 лет');
    expect(rows.get('life.pregnancySeasons')).toBe('3 сезона');
    expect(rows.get('life.minYearsBetweenChildren')).toBe('2 года');
    expect(rows.get('movement.pathSearchTiles')).toBe('4096 тайлов');
    expect(rows.get('villagers.restTicks')).toBe('от 30 тиков · до 120 тиков');
    expect(rows.get('needs.food')).toBe(
      'от 100 до 0 за 25 сут · на нуле здоровье от 100 до 0 (смерть — голод) за 40 сут',
    );
    expect(rows.get('eating.biteRations')).toBe('0,25 рациона');
    expect(rows.get('ai.restUtility')).toBe('0,15');
    expect(rows.get('fire.fuelPerDay')).toBe(
      'весна 1 охапка · лето 1 охапка · осень 1 охапка · зима 3 охапки',
    );
    expect(rows.get('map.width')).toBe('64 тайла');
    expect(rows.get('map.bushes')).toBe('от 12 шт. · до 22 шт.');
    expect(rows.get('map.camp')).toBe(
      'сторона 5 тайлов · до воды не дальше 12 тайлов · до леса не дальше 10 тайлов',
    );
    expect(groups.flatMap((g) => g.rows).every((r) => r.doc !== r.key.split('.').at(-1))).toBe(
      true,
    );
  });
});
