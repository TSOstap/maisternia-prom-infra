/** Одиниці характеристик на сторінці Prom (рішення власника 24.12.2026, № 173: «У нас «2.72 к. с.», а покупець бачить «2.72 Вт»… звісно так»).
 *
 *  Власна характеристика (якої немає в наборі категорії Prom) має в магазині ОДНУ одиницю на назву. Одиницю з фіду Prom не бере, а свою
 *  дописує до будь-якого значення (сторінки 24.12): «Потужність двигуна» 2.72 к. с. → «2.72 Вт», «5,5 кВт» → «5,5 кВт Вт», «4 м» → «4 м м».
 *  Текст замість числа під такою назвою кабінет не показує зовсім. Тому у фіді:
 *   • число в іншій одиниці — одиниця переходить у назву: «Потужність двигуна, к. с.» = 2.72;
 *   • текст «число + та сама одиниця» — стає числом з одиницею: «4 м» → 4 [м];
 *   • діапазон чи перелік чисел з одиницею — вона теж у назві: «Пропускна здатність, л/хв» = «до 1200»;
 *   • складний текст («1,5 кВт / 2,04 к.с.») — окрема назва «… (докладніше)», а «Так» / «Ні» — «… (наявність)»; текст без змін.
 *     (Слово «детально» Prom перекладає як «дитяче»; назви з літерами і / ї / є / ґ він не чіпає.)
 *  Поле самої категорії Prom важливіше за запис магазину, але приймає лише число у своїй одиниці («Потужність двигуна» в генераторів — к. с.);
 *  у кабінеті «550 Вт» під полем у кВт стає «550 кВт», тому інша одиниця теж іде в назву. Текст Prom кладе в запис магазину: якщо в того
 *  немає одиниці, покупець бачить текст як є («Довжина шини: 1500 мм (1,5 м)») — не чіпаємо. Списки готових значень («Колірна
 *  температура» = «6500K»), назви, до яких Prom нічого не дописує, і нові назви теж ідуть як були. Таблиця не змінюється.
 *
 *  № 176 (рішення власника 24.12.2026 «Так, але звіряйся»): запис магазину без одиниці — текстовий, тому від «4.6 [кг]» покупець бачив лише
 *  «4.6». Такому числу одиниця дописується в сам текст: «Вага» = «4.6 кг». Перелік назв і категорій (де це не поле Prom) — text у конфігу.
 */
import PROM_UNITS from "../../config/prom-units.json" with { type: "json" };

const NUMBER = /^-?\d+(?:[.,]\d+)?$/;
/** Назва для порівняння. Вид апострофа важливий: «Об'єм для рідини» і «Об’єм для рідини» — у Prom різні записи. */
export const unitNameKey = (s) => String(s ?? "").replace(/[\s\u00a0\u202f]+/g, " ").trim().toLowerCase();

// Різні написання однієї одиниці (українською, російською, латиницею) → одна форма; ключі — без пробілів, крапок і знаків множення.
const UNIT_ALIASES = new Map(Object.entries({
  hm: "нм", nm: "нм", лс: "кс", hp: "кс", w: "вт", kw: "квт", v: "в", вольт: "в", a: "а", k: "к", mm: "мм", cm: "см", m: "м", kg: "кг", bar: "бар", hz: "гц", c: "с",
  литр: "л", литров: "л", літр: "л", літрів: "л", гр: "г", бари: "бар", сек: "с", мин: "хв", хвилин: "хв", ч: "год", час: "год", часов: "год", годин: "год", години: "год",
  штук: "шт", од: "шт", ед: "шт", удар: "уд", ударів: "уд", ход: "хід", ходов: "хід", ходів: "хід", ходи: "хід", градусов: "град", градусів: "град", "°": "град", "º": "град",
  "°c": "град", "°с": "град", "с°": "град", мес: "міс", месяцев: "міс", місяців: "міс", місяці: "міс", лет: "років", рік: "років", роки: "років",
  аг: "агод", ач: "агод", ah: "агод", маг: "магод", мач: "магод", кубм: "м3", кубсм: "см3", смкуб: "см3", квм: "м2", квсм: "см2", квмм: "мм2", дюйма: "дюйм", дюймів: "дюйм", дюймов: "дюйм", "\"": "дюйм", "″": "дюйм",
}));
export function unitKey(u) {
  return String(u ?? "").toLowerCase().replace(/ё/g, "е").replace(/²/g, "2").replace(/³/g, "3").replace(/[\s.·•*]/g, "")
    .split("/").map((part) => UNIT_ALIASES.get(part) ?? part).join("/");
}
const sameUnit = (a, b) => unitKey(a) !== "" && unitKey(a) === unitKey(b);
const KNOWN_UNITS = new Set([...Object.values(PROM_UNITS.site), ...PROM_UNITS.units].map(unitKey));

/** «до 1200 л/хв» → { head: "до 1200", tail: "л/хв" }: відома одиниця в самому кінці тексту після числа. */
function splitTail(text) {
  const m = /^(.*[\d)])\s*(дБ\([АA]\)|[\p{L}°º%"″][^\d(),;]*(?:(?<=\p{L})[23])?)$/isu.exec(text);
  return m && KNOWN_UNITS.has(unitKey(m[2])) ? { head: m[1], tail: m[2].trim() } : null;
}
/** Одиниця в назві: дюйм словом, «ход / ходів» — «хід». */
const inName = (unit) => (/^["″]$/.test(unit) ? "дюйм" : unit.replace(/(?<!\p{L})ход(?:ів|ов|и)?(?!\p{L})/giu, "хід"));
/** «12 250» → «12250», «2,5» → «2.5»; не число (зокрема «220 230») — null. */
function plainNumber(s) {
  const n = s.trim().replace(/^([1-9]\d?)[ \u00a0\u202f](?=\d{3}(?:[.,]\d+)?$)/, "$1").replace(",", ".");
  return NUMBER.test(n) ? n : null;
}
// Лише числа, діапазон, перелік чи розміри (і слова на кшталт «до»): тоді одиницю можна перенести в назву.
const HEAD_WORDS = /(?<!\p{L})(?:від|до|понад|близько|приблизно|не більше|не менше|макс\.?|мін\.?)(?!\p{L})|(?<=\d)\s*[xх]\s*(?=\d)/giu;
const onlyNumbers = (s) => !/[^\d\s.,;:×*/|–—−+±~≈≤≥<>()-]/u.test(s.replace(HEAD_WORDS, " "));
const INCH_FRACTION = /^(?:\d+[ -])?\d+\/(?:2|4|8|16|32|64)$/; // «1/4» під записом у міліметрах — це дюйми
const YES_NO = /^(?:так|ні|є|немає|да|нет|есть)$/iu;
// Назви, яких Prom не створює, а зводить до свого числового поля й губить діапазон (імпорт 24.12: «Кут нахилу, °» = «0–45» зник із трьох карток).
const LOST_BY_PROM = /^(?:кут|угол) (?:нахилу|різу|наклона|реза), °$/;
/** «250 Вт (S2 | 15 хв)»: риска в Prom ділить значення на два, тому всередині дужок — «/». Списки «Свердління | Довбання» не чіпаємо. */
const keepTogether = (s) => s.replace(/\([^()]*\)/g, (part) => part.replace(/\s*\|\s*/g, " / "));
const get = (object, key) => (object && Object.hasOwn(object, key) ? object[key] : undefined);

// Тексти Prom «перекладає» з російської: «3 год» → «3 рік», «г/кВт·год» → «г/кВт·рік», а «м²/ч» → «м²/год» (довідник магазину 24.12).
// Тому години тут — «ч»: українською покупець побачить «год». Решта — одне написання на одиницю («А. г», «Ah» → «А·год»).
const TEXT_UNITS = new Map(Object.entries({
  агод: "А·год", магод: "мА·год", м2: "м²", міс: "міс", шт: "шт.", хв: "хв", "об/хв": "об/хв", "уд/хв": "уд/хв", "м/с2": "м/с²",
  год: "ч", "л/год": "л/ч", "м3/год": "м³/ч", "км/год": "км/ч", "г/квтгод": "г/кВт·ч", с: "сек",
}));
/** «4.6» + «кг» → «4.6 кг»; кут — без пробілу: «10°». */
const withUnit = (value, unit) => (/^[°º]$/.test(unit) ? `${value}°` : `${value} ${TEXT_UNITS.get(unitKey(unit)) ?? unit}`);

/** Справжня категорія товару в Prom: частину товарів Prom сам переніс в інші категорії, а в таблиці лишилась стара. */
export const promCategory = (offerId, categoryId, units = PROM_UNITS) => get(units.moved, `${offerId}/${categoryId}`) ?? String(categoryId);

/** Характеристики одного товару для фіду: [{ name, value, unit }] після promParam → те саме з правильним показом одиниць. */
export function promUnitParams(params, categoryId, units = PROM_UNITS) {
  const taken = new Set(params.map((p) => unitNameKey(p.name)));
  const rename = (p, name, value) => {
    const key = unitNameKey(name);
    if (taken.has(key) || get(units.site, key) !== undefined) return p; // така назва вже є в товарі або теж має свою одиницю — не чіпаємо
    taken.add(key);
    return { name, value, unit: "" };
  };
  const here = (categories) => categories.includes(String(categoryId));
  return params.map((given) => {
    const whole = keepTogether(given.value), p = whole === given.value ? given : { ...given, value: whole };
    const key = unitNameKey(p.name);
    if (here(get(units.lists, key) ?? [])) return p; // у цій категорії це список готових значень
    const field = Object.entries(get(units.category, key) ?? {}).find(([, categories]) => here(categories))?.[0];
    const own = get(units.site, key), shown = field ?? own; // одиниця запису магазину; одиниця, яку покупець побачить біля числа
    const name = p.name.trim(), value = p.value.trim(), unit = p.unit.trim();
    if (NUMBER.test(value) && unit && shown === undefined && here(get(units.text, key) ?? [])) return { ...p, value: withUnit(value, unit), unit: "" };
    if (NUMBER.test(value)) return shown === undefined || !unit || sameUnit(unit, shown) ? p : rename(p, `${name}, ${inName(unit)}`, value);
    if (unit || own === undefined) return p; // promParam лишає одиницю тільки біля числа; до тексту Prom тут нічого не допише
    if (onlyNumbers(value)) { // «20+1», «5–13»: одиницю Prom допише правильно
      return INCH_FRACTION.test(value) && /^[мс]м$/.test(unitKey(own)) ? rename(p, `${name} (докладніше)`, value) : p;
    }
    const cut = splitTail(value), number = cut && plainNumber(cut.head);
    if (number && sameUnit(cut.tail, shown)) return { ...p, value: number, unit: shown };
    if (cut && onlyNumbers(cut.head)) {
      const next = `${name}, ${inName(cut.tail)}`;
      return LOST_BY_PROM.test(unitNameKey(next)) ? rename(p, `${name} (діапазон)`, value) : rename(p, next, cut.head);
    }
    return rename(p, `${name} (${YES_NO.test(value) ? "наявність" : "докладніше"})`, value);
  });
}
