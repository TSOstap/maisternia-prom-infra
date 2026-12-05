// «Фід 2» (власник 05.12.2026): кінцева ціна = основа + 1 грн, без копійок; назви / описи — з перевизначень; решта — як в основі.
import test from "node:test";
import assert from "node:assert/strict";
import { feed2Prices, feed2Offer, feed2Xml } from "../src/core/feed2.mjs";

const offer = (id, price, discount, extra = "") =>
  `<offer id="${id}" available="${discount ? "true" : "false"}" selling_type="r"><name>Фрезер RU</name><name_ua>Фрезер UA</name_ua>` +
  `<price>${price}</price>${discount ? `<discount>${discount}</discount>` : ""}<currencyId>UAH</currencyId>${extra}` +
  `<description><![CDATA[<p>опис RU</p>]]></description><description_ua><![CDATA[<p>опис UA</p>]]></description_ua></offer>`;
const feed = (...offers) => `<?xml version="1.0" encoding="UTF-8"?>\n<yml_catalog date="2026-12-05 01:05"><shop><offers>\n${offers.join("\n")}\n</offers></shop></yml_catalog>`;

test("знижка 20 % → знижка сумою: кінцева +1 грн, усе в цілих гривнях", () => {
  assert.deepEqual(feed2Prices(7160, "20%"), { price: 7161, discount: "1432", final: 5729 });
  assert.deepEqual(feed2Prices(375, "20%"), { price: 376, discount: "75", final: 301 });
  // кожна кінцева основи (кратна 4) дає рівно +1
  for (let base = 5; base <= 200000; base += 5) {
    const p = feed2Prices(base, "20%");
    assert.equal(p.final, base * 0.8 + 1);
    assert.equal(p.price - Number(p.discount), p.final);
    assert.ok(Number.isInteger(p.price) && /^\d+$/.test(p.discount));
  }
});

test("без знижки (немає в наявності) — ціна + 1, копійки основи відкидаються", () => {
  assert.deepEqual(feed2Prices(4365, ""), { price: 4366, discount: "", final: 4366 });
  assert.deepEqual(feed2Prices(15072.5, ""), { price: 15073, discount: "", final: 15073 });
  assert.deepEqual(feed2Prices(13826.48), { price: 13827, discount: "", final: 13827 });
});

test("знижка сумою в основі теж підтримується; невалідне — виняток", () => {
  assert.deepEqual(feed2Prices(1000, "200"), { price: 1001, discount: "200", final: 801 });
  assert.throws(() => feed2Prices(0, "20%"));
  assert.throws(() => feed2Prices(NaN, ""));
  assert.throws(() => feed2Prices(100, "abc"));
});

test("offer: змінюються лише ціна / знижка; без перевизначень назви й описи як в основі", () => {
  const o = offer("1", "7160.00", "20%", "<vendor>Zegor</vendor>");
  const r = feed2Offer(o);
  assert.equal(r, o.replace("<price>7160.00</price><discount>20%</discount>", "<price>7161</price><discount>1432</discount>"));
  const u = offer("2", "15072.50", "");
  assert.equal(feed2Offer(u), u.replace("<price>15072.50</price>", "<price>15073</price>"));
});

test("offer: перевизначення назв і описів (екранування, CDATA з «]]>»), порожні поля не чіпають", () => {
  const o = offer("1", "7160.00", "20%");
  const r = feed2Offer(o, { nameUa: "Фрезер «Б» & ко <new>", nameRu: "", descUa: "<p>новий ]]> опис</p>", descRu: "  " });
  assert.match(r, /<name_ua>Фрезер «Б» &amp; ко &lt;new&gt;<\/name_ua>/);
  assert.match(r, /<name>Фрезер RU<\/name>/);
  assert.match(r, /<description_ua><!\[CDATA\[<p>новий ]]]]><!\[CDATA\[> опис<\/p>\]\]><\/description_ua>/);
  assert.match(r, /<description><!\[CDATA\[<p>опис RU<\/p>\]\]><\/description>/);
});

test("увесь фід: поза offer — байт у байт; статистика; невідомі ID перевизначень", () => {
  const src = feed(offer("1", "7160.00", "20%"), offer("2", "13826.48", ""));
  const { xml, stats } = feed2Xml(src, new Map([["2", { nameUa: "Лобзик 2" }], ["999", { nameUa: "x" }]]));
  assert.equal(xml.slice(0, xml.indexOf("<offer ")), src.slice(0, src.indexOf("<offer ")));
  assert.equal(xml.slice(xml.lastIndexOf("</offer>")), src.slice(src.lastIndexOf("</offer>")));
  assert.deepEqual(stats, { offers: 2, renamed: 1, unknown: ["999"] });
  assert.match(xml, /<offer id="2"[^>]*><name>Фрезер RU<\/name><name_ua>Лобзик 2<\/name_ua><price>13827<\/price>/);
  assert.doesNotMatch(xml, /<(price|discount)>[^<]*[.,%][^<]*<\//);
});

test("помилка товару зупиняє весь «Фід 2» (не публікується частково)", () => {
  assert.throws(() => feed2Xml(feed(offer("1", "abc", "20%"))), /Фід 2, товар 1/);
  assert.throws(() => feed2Xml("<yml_catalog></yml_catalog>"), /немає товарів/);
});
