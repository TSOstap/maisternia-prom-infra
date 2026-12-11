// Рішення власника 06.11: власний порядок фото зберігається, поки постачальник не змінив сам набір фото.
import test from "node:test";
import assert from "node:assert/strict";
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

test("той самий ID фото з іншою назвою файлу — порядок каталогу лишається", () => {
  const ours = JSON.stringify([`https://images.prom.ua/2_a.jpg`, `https://images.prom.ua/1_a.jpg`]);
  assert.equal(supplierPhotos(ours, [`https://images.prom.ua/1_b.jpg`, `https://images.prom.ua/2_b.jpg`]), ours);
});
