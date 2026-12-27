// Рішення власника 06.11: власний порядок фото зберігається, поки постачальник не змінив сам набір фото.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { supplierPhotos, applyOwnerPhotos, ownerPhotoRule } from "../src/core/sheet-sync.mjs";

const u = (n) => `https://images.prom.ua/${n}_tool.jpg`;

test("той самий набір в іншому порядку — лишається порядок каталогу", () => {
  const ours = JSON.stringify([u(2), u(1), u(3)]);
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(3)]), ours);
});

test("постачальник додав або прибрав фото — повний список постачальника", () => {
  const ours = JSON.stringify([u(2), u(1), u(3)]);
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(3), u(4)]), JSON.stringify([u(1), u(2), u(3), u(4)]));
  assert.equal(supplierPhotos(ours, [u(1), u(2)]), JSON.stringify([u(1), u(2)]));
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(5)]), JSON.stringify([u(1), u(2), u(5)]));
});

test("порожній / зламаний каталог і понад 10 фото — список постачальника (перші 10)", () => {
  const many = Array.from({ length: 12 }, (_, i) => u(i + 1));
  assert.equal(supplierPhotos("", [u(1)]), JSON.stringify([u(1)]));
  assert.equal(supplierPhotos("{не json", [u(1)]), JSON.stringify([u(1)]));
  assert.equal(supplierPhotos(JSON.stringify(many.slice(0, 10).reverse()), many), JSON.stringify(many.slice(0, 10).reverse()));
});

// Рішення власника 11.12 (config/owner-photos.json): фото drop не повертаються, first — першими; нові фото постачальника — як завжди.
test("рішення власника: «Оновити товари» не повертає прибране фото і тримає його головне фото", () => {
  const rule = { drop: ["1"], first: ["3"] };
  const ours = JSON.stringify([u(3), u(2), u(4)]); // власник прибрав 1 і поставив 3 головним
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(3), u(4)], rule), ours);
  // постачальник додав нове фото — воно з'являється, прибране не повертається, головне — фото власника
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(3), u(4), u(5)], rule), JSON.stringify([u(3), u(2), u(4), u(5)]));
  // фото власника в постачальника більше немає — просто без нього (прибране однаково не повертається)
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(4)], rule), JSON.stringify([u(2), u(4)]));
  // без рішення — як раніше (повний список постачальника)
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(3), u(4)]), JSON.stringify([u(1), u(2), u(3), u(4)]));
});

test("рішення власника прибрало б усі фото — лишається список постачальника", () => {
  assert.equal(supplierPhotos("", [u(1)], { drop: ["1"] }), JSON.stringify([u(1)]));
});

test("рішення власника: 11 фото постачальника, одне прибране — лишається 10", () => {
  const many = Array.from({ length: 11 }, (_, i) => u(i + 1));
  assert.equal(supplierPhotos("", many, { drop: ["1"] }), JSON.stringify(many.slice(1)));
});

test("рішення власника для 1760173788 (Stanley STHT77611-0) — у config/owner-photos.json", () => {
  const rule = ownerPhotoRule("1760173788");
  assert.deepEqual(rule.drop, ["7604458037"]);
  assert.deepEqual(rule.first, ["6489769013"]);
  assert.equal(ownerPhotoRule("1"), null);
  const p = (n) => `https://images.prom.ua/${n}_lazernyj-uroven-krosslajner-stanley.jpg`;
  const supplier = [p(7604458037), p(6489769018), p(6489769013), p(6489769016)];
  const ours = JSON.stringify([p(6489769013), p(6489769018), p(6489769016)]);
  assert.equal(supplierPhotos(ours, supplier, rule), ours);
  assert.equal(applyOwnerPhotos(supplier, rule)[0], p(6489769013));
});

// Рішення власника 17.12 (партія 27): add — фото власника не від постачальника, після першого фото (або після addAfter).
test("рішення власника: додані фото (add) — після першого, «Оновити товари» їх не прибирає", () => {
  const x = (n) => `https://maker.example/img_${n}.jpg`;
  const rule = { add: [x(1), x(2)] };
  assert.deepEqual(applyOwnerPhotos([u(1), u(2), u(3)], rule), [u(1), x(1), x(2), u(2), u(3)]);
  const ours = JSON.stringify([u(1), x(1), x(2), u(2), u(3)]);
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(3)], rule), ours); // той самий набір — без змін
  // постачальник додав фото — додані власником лишаються
  assert.equal(supplierPhotos(ours, [u(1), u(2), u(3), u(4)], rule), JSON.stringify([u(1), x(1), x(2), u(2), u(3), u(4)]));
  // разом із first / drop і власною позицією; дубль уже наявного фото не додається
  assert.deepEqual(applyOwnerPhotos([u(1), u(2), u(3)], { drop: ["1"], first: ["3"], add: [x(1), u(2)], addAfter: 2 }), [u(3), u(2), x(1)]);
  // разом не більше 10
  const many = Array.from({ length: 9 }, (_, i) => u(i + 1));
  assert.equal(JSON.parse(supplierPhotos("", many, { add: [x(1), x(2)] })).length, 10);
});

// Рішення власника 17.12 (партія 29): нове фото з сайту виробника «ставимо першим», решта без порядку — після нашого першого.
test("рішення власника: first вказує на фото з add — воно перше, решта add — після нашого першого", () => {
  const x = (n) => `https://maker.example/img_${n}.png`;
  const rule = { first: [x(1)], add: [x(1), x(2), x(3)] };
  assert.deepEqual(applyOwnerPhotos([u(1), u(2)], rule), [x(1), u(1), x(2), x(3), u(2)]);
  const ours = JSON.stringify([x(1), u(1), x(2), x(3), u(2)]);
  assert.equal(supplierPhotos(ours, [u(1), u(2)], rule), ours); // «Оновити товари» нічого не міняє
  // лише first з add, без інших доданих
  assert.deepEqual(applyOwnerPhotos([u(1), u(2)], { first: [x(1)], add: [x(1)] }), [x(1), u(1), u(2)]);
  // постачальник без фото — додані власником лишаються в порядку
  assert.deepEqual(applyOwnerPhotos([], rule), [x(1), x(2), x(3)]);
});

test("рішення власника партії 27 — у config/owner-photos.json", () => {
  const add = ownerPhotoRule("1659376294");
  assert.equal(add.add.length, 5);
  for (const [id, first] of [["1716123625", "6489667947"], ["1740934409", "6489763972"], ["1741954502", "6489691469"], ["1778796624", "4300443990"]]) {
    assert.deepEqual(ownerPhotoRule(id).first, [first]);
  }
});

test("той самий ID фото з іншою назвою файлу — порядок каталогу лишається", () => {
  const ours = JSON.stringify([`https://images.prom.ua/2_a.jpg`, `https://images.prom.ua/1_a.jpg`]);
  assert.equal(supplierPhotos(ours, [`https://images.prom.ua/1_b.jpg`, `https://images.prom.ua/2_b.jpg`]), ours);
});

// 23.12.2026: чотири сайти відповідають Prom відмовою — фото з них у картку не потрапляли. У правилах — лише посилання на наші копії в Prom.
test("config/owner-photos.json: немає сайтів, які не віддають файли Prom; first-посилання завжди є в add; разом не більше 10", () => {
  const { products } = JSON.parse(readFileSync(new URL("../config/owner-photos.json", import.meta.url), "utf8"));
  const blocked = new Set(["s3.intertool.ua", "eurotools.ua", "profi-tec.ua", "mk-ua.com.ua"]);
  for (const [id, rule] of Object.entries(products)) {
    const add = rule.add || [];
    assert.ok(add.length < 10, id);
    assert.equal(new Set(add).size, add.length, `${id}: повтор у add`);
    for (const url of add) assert.ok(!blocked.has(new URL(url).host), `${id}: ${url}`);
    for (const f of rule.first || []) assert.ok(/^\d+$/.test(f) || add.includes(f), `${id}: first не з add`);
  }
});

test("рішення власника 23.12 (партії 28–40): фото з наших копій у Prom", () => {
  const ids = (list) => list.map((x) => (/images\.prom\.ua\/(\d+)_/.exec(x) || [])[1]);
  const p = (n) => `https://images.prom.ua/${n}_tool.jpg`;
  // № 1640: п'ять фото власника — після нашого першого; № 2507: перше фото власника — головне, решта після нашого першого
  assert.deepEqual(ids(applyOwnerPhotos([p(1), p(2)], ownerPhotoRule("1852421627"))), ["1", "8024506483", "8024506545", "8024506559", "8024506662", "8024506714", "2"]);
  assert.deepEqual(ids(applyOwnerPhotos([p(1), p(2)], ownerPhotoRule("2329301171"))), ["8024508411", "1", "8024601890", "8024508425", "8024508484", "8024508496", "8024508509", "2"]);
  // № 2509: єдине фото картки — друге, перед ним перше фото власника, після — решта сім
  assert.deepEqual(ids(applyOwnerPhotos([p(1)], ownerPhotoRule("2329327268"))), ["8024602080", "1", "8024602093", "8024602098", "8024602102", "8024602118", "8024602146", "8024602168", "8024602183"]);
  // № 2481: четверте фото картки — першим
  assert.deepEqual(ownerPhotoRule("2321798417").first, ["6221483514"]);
  // № 2402: друге фото картки — першим
  assert.deepEqual(ownerPhotoRule("2253156148").first, ["5976390339"]);
  // № 1802, 1869, 1875: власник дав посилання на сторінку товару — фото з неї стають після першого
  assert.deepEqual(ids(applyOwnerPhotos([p(1), p(6489703542), p(2)], ownerPhotoRule("1900852132"))), ["6489703542", "8024756484", "8024756502", "8024756503", "1", "2"]);
  assert.deepEqual(ids(applyOwnerPhotos([p(1), p(6489705559), p(2)], ownerPhotoRule("1944236237"))), ["6489705559", undefined, "8024756701", "1", "2"]);
  assert.deepEqual(ids(applyOwnerPhotos([p(1), p(2)], ownerPhotoRule("1945131068"))), ["1", "8024756829", "8024756831", "2"]);
  // № 1803, 2102: наше фото, однакове з фото власника, вдруге не показуємо
  assert.deepEqual(ids(applyOwnerPhotos([p(6489703544), p(6489703545)], ownerPhotoRule("1900873324"))), ["6489703544", undefined]);
  assert.equal(applyOwnerPhotos([p(6489781589), p(6489781592)], ownerPhotoRule("2087878532")).length, 3);
});

test("рішення власника 24.12: № 1935 Molder MT60219 — вісім його фото по порядку; № 1876 і GTM 2276 — фото постачальника", () => {
  const ids = (list) => list.map((x) => (/images\.prom\.ua\/(\d+)_/.exec(x) || [])[1]);
  const s = (n) => `https://images.prom.ua/${n}_professionalnyj-nabor-instrumentov.jpg`;
  const supplier = ["6489804998", "6489804996", "6489804999", "6489805002", "6489805007", "6489805010"].map(s);
  const owner = ["8027665533", "8027665576", "8027665606", "8027665646", "8027665774", "8027665871", "8027665971", "8027666034"];
  const rule = ownerPhotoRule("1982285576");
  const photos = applyOwnerPhotos(supplier, rule);
  assert.deepEqual(ids(photos), [...owner, "6489805010"]);
  // «Оновити товари» вдруге нічого не міняє; нове фото постачальника стає в кінець
  assert.equal(supplierPhotos(JSON.stringify(photos), supplier, rule), JSON.stringify(photos));
  assert.deepEqual(ids(JSON.parse(supplierPhotos(JSON.stringify(photos), [...supplier, s(7)], rule))), [...owner, "6489805010", "7"]);
  assert.equal(ownerPhotoRule("1946060403") ?? null, null); // Edon EDP-1000T: лише фото постачальника
  assert.deepEqual(ownerPhotoRule("1900948566"), { ...ownerPhotoRule("1900948566"), first: ["6489755898"] }); // GTM: порядок власника, чужих фото немає
  assert.equal(ownerPhotoRule("1900948566").add, undefined);
});

test("24.12: фото власника Redbo UAG-21/125PRO і Edon UNS-21/25BL не змінить «Оновити товари»", () => {
  const u = (id) => `https://images.prom.ua/${id}_x.jpg`, ids = (list) => list.map((x) => /\/(\d+)_/.exec(x)[1]);
  assert.deepEqual(ids(applyOwnerPhotos([u(7860772764)], ownerPhotoRule("3262897897"))), ["8028278721", "8028278772", "8028278828"]);
  assert.deepEqual(ids(applyOwnerPhotos([u(7860772764), u(111)], ownerPhotoRule("3262897897"))), ["8028278721", "8028278772", "8028278828", "111"]); // нове фото постачальника — після фото власника
  const saw = [5893548625, 5893548862, 5893548993, 5893549070, 5893549321, 5893549544, 5893549588, 5893550016];
  assert.deepEqual(ids(applyOwnerPhotos(saw.map(u), ownerPhotoRule("2231622642"))), ["5893548625", "5893548862", "5893548993", "5893549070", "5893549321", "8028283634", "5893550016"]);
});

// Відповіді власника 24.12.2026 («питання-власнику.md», № 1, 2, 3, 8).
test("рішення власника 24.12: Tex.AC ТА-03-050 — лише його 9 фото, перше 02242e10; прибрані фото не повертаються", () => {
  const rule = ownerPhotoRule("2306241378"), p = (n) => `https://images.prom.ua/${n}_professionalnaya-benzinovaya-tsepnaya.jpg`;
  const supplier = [6489656739, 6489656741, 6489656743, 6489656745].map(p);
  const got = JSON.parse(supplierPhotos(JSON.stringify(supplier), supplier, rule));
  assert.equal(got.length, 9);
  assert.equal(new Set(got).size, 9);
  assert.ok(got.every((x) => x.startsWith("https://tex-ac.com.ua/modules/images/texac_ta-03-050_")));
  assert.equal(got[0], "https://tex-ac.com.ua/modules/images/texac_ta-03-050_02242e10.jpg");
  assert.equal(supplierPhotos(JSON.stringify(got), supplier, rule), JSON.stringify(got)); // «Оновити товари» нічого не міняє
  const drops = { 2534269989: ["6540415792"], 3021087718: ["7314990095"], 1763737869: ["4251488176", "4251486859", "4251486997"] };
  for (const [id, drop] of Object.entries(drops)) {
    const ours = JSON.stringify([u(1), u(2)]);
    assert.equal(supplierPhotos(ours, [u(1), ...drop.map(u), u(2)], ownerPhotoRule(id)), ours, id);
  }
});
