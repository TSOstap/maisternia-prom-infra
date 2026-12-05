/** «Фід 2» — другий магазин Prom (власник 05.12.2026, план погоджено: «в другому магазині описи, назви товарів та ціна
 *  відрізнялись від фіду 1 … дуже важливо щоб наша поточна система не зламалась»).
 *
 *  Будується з готового YML «Фід основа» — ті самі товари, наявність, фото, характеристики:
 *   • кінцева ціна = кінцева «Фід основа» + 1 грн; копійок немає ніде («Цін з копійками бути не повинно зовсім»);
 *     знижку у відсотках (+1 при −20 % неминуче дає копійки) замінює знижка СУМОЮ в гривнях:
 *     <price> = база основи + 1, <discount> = база − кінцева основи → покупець платить кінцева основи + 1;
 *   • без знижки (немає в наявності) — <price> = ціна основи (без копійок, вниз) + 1;
 *   • назви й описи — з перевизначень «Фід 2» (порожньо = як в основі).
 *
 *  Чиста функція над рядком XML: «Фід основа», таблицю й сервер не змінює і нічого не читає сама.
 */

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const escText = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
// «]]>» усередині тексту розриває CDATA — ділимо на два блоки.
const cdata = (s) => "<![CDATA[" + String(s).split("]]>").join("]]]]><![CDATA[>") + "]]>";

/** Перевизначення «Фід 2» → поле YML. */
export const FEED2_FIELDS = Object.freeze({ nameRu: "name", nameUa: "name_ua", descRu: "description", descUa: "description_ua" });

/** Ціна «Фід 2» з <price> і <discount> основи. Повертає { price, discount, final } — усі цілі гривні. */
export function feed2Prices(price, discount = "") {
  if (!Number.isFinite(price) || price <= 0) throw new Error("Невалідна ціна основи: " + price);
  const d = String(discount ?? "").trim();
  if (!d) {
    const p = Math.floor(price + 1e-9) + 1;
    return { price: p, discount: "", final: p };
  }
  let final;
  const pct = /^(\d+(?:\.\d+)?)%$/.exec(d);
  if (pct) final = Math.round(price * (1 - Number(pct[1]) / 100) * 100) / 100;
  else if (/^\d+(?:\.\d+)?$/.test(d)) final = price - Number(d);
  else throw new Error("Невідомий формат знижки: " + d);
  if (!(final > 0)) throw new Error("Невалідна кінцева ціна основи: " + final);
  const base1 = Math.floor(price + 1e-9);
  const final2 = Math.floor(final + 1e-9) + 1;
  const disc2 = base1 + 1 - final2;
  if (disc2 <= 0) return { price: final2, discount: "", final: final2 };
  return { price: base1 + 1, discount: String(disc2), final: final2 };
}

function replaceTag(xml, tag, inner) {
  const re = new RegExp("<" + tag + ">[\\s\\S]*?</" + tag + ">");
  if (!re.test(xml)) throw new Error("Немає тегу <" + tag + ">");
  return xml.replace(re, () => "<" + tag + ">" + inner + "</" + tag + ">");
}

/** Один <offer> основи → <offer> «Фід 2». override: { nameUa, nameRu, descUa, descRu } (порожні — не змінюються). */
export function feed2Offer(offerXml, override = null) {
  let s = String(offerXml);
  const pm = /<price>([^<]*)<\/price>/.exec(s);
  if (!pm) throw new Error("Немає <price>");
  const dm = /<discount>([^<]*)<\/discount>/.exec(s);
  const p = feed2Prices(Number(pm[1]), dm ? dm[1] : "");
  s = s.replace(pm[0], () => "<price>" + p.price + "</price>");
  if (dm) s = s.replace(dm[0], () => (p.discount ? "<discount>" + p.discount + "</discount>" : ""));
  if (override) {
    for (const [key, tag] of Object.entries(FEED2_FIELDS)) {
      const v = String(override[key] ?? "").trim();
      if (!v) continue;
      s = replaceTag(s, tag, tag.startsWith("description") ? cdata(v) : escText(v));
    }
  }
  return s;
}

const OFFER_RE = /<offer id="([^"]+)"[^>]*>[\s\S]*?<\/offer>/g;

/** Увесь YML основи → YML «Фід 2». overrides: Map(Offer ID → override). Повертає { xml, stats }.
 *  Будь-яка помилка товару — виняток для всього «Фід 2» (основа від цього не залежить). */
export function feed2Xml(mainXml, overrides = new Map()) {
  const src = String(mainXml);
  const seen = new Set();
  let offers = 0, renamed = 0;
  const xml = src.replace(OFFER_RE, (offer, id) => {
    offers++;
    seen.add(id);
    const o = overrides.get(id) || null;
    if (o && Object.keys(FEED2_FIELDS).some((k) => String(o[k] ?? "").trim())) renamed++;
    try {
      return feed2Offer(offer, o);
    } catch (e) {
      throw new Error("Фід 2, товар " + id + ": " + e.message);
    }
  });
  if (!offers) throw new Error("У фіді основи немає товарів");
  const kop = [...xml.matchAll(/<(price|discount)>([^<]*)<\/\1>/g)].filter((m) => !/^\d+$/.test(m[2]));
  if (kop.length) throw new Error("Фід 2: ціна з копійками / не число — " + kop.length);
  const unknown = [...overrides.keys()].filter((id) => !seen.has(id));
  return { xml, stats: { offers, renamed, unknown } };
}
