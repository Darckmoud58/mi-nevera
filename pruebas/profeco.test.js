import assert from "node:assert/strict";
import test from "node:test";
import { normalizeRow, parseSize, pickPrices } from "../servidor/profeco.mjs";

const row = (producto, precio, cadena, extra = {}) => ({
  producto, precio, cadena_comercial: cadena, tipo_producto: producto.split(",")[0], fecha_observacion: "2026-12-22", establecimiento: "Sucursal", ...extra,
});

test("lee el contenido del envase", () => {
  assert.deepEqual(parseSize("ARROZ, AURRERA, BOLSA 900 GR. EXTRA"), { size: 900, unit: "g" });
  assert.deepEqual(parseSize("LECHE, X, BOTELLA 3.785 LT."), { size: 3785, unit: "ml" });
  assert.deepEqual(parseSize("HUEVO, X, PAQUETE CON 18 ROJO"), { size: 18, unit: "pzas" });
  assert.deepEqual(parseSize("LECHUGA, S/M, PZA. ROMANA"), { size: 1, unit: "pzas" });
  assert.equal(parseSize("COSA SIN MEDIDA"), null);
});

test("solo toma las tres tiendas y datos completos", () => {
  assert.equal(normalizeRow(row("ARROZ, X, BOLSA 900 GR.", 15, "WAL-MART")).store, "walmart");
  assert.equal(normalizeRow(row("ARROZ, X, BOLSA 900 GR.", 15, "BODEGA AURRERA EXPRESS")).store, "aurrera");
  assert.equal(normalizeRow(row("ARROZ, X, BOLSA 900 GR.", 15, "HIPERMERCADO SORIANA")).store, "soriana");
  assert.equal(normalizeRow(row("ARROZ, X, BOLSA 900 GR.", 15, "CHEDRAUI")), null);
  assert.equal(normalizeRow(row("ARROZ, X, BOLSA 900 GR.", 0, "WAL-MART")), null);
});

test("elige lo más barato por medida, sin confundir productos ni usar precios viejos", () => {
  const picked = pickPrices([
    row("LECHE CONDENSADA, X, LATA 1 KG.", 5, "WAL-MART"),
    row("LECHE ULTRAPASTEURIZADA, CARA, CAJA 1 LT.", 30, "WAL-MART"),
    row("LECHE ULTRAPASTEURIZADA, BARATA, CAJA 1 LT.", 21, "WAL-MART"),
    row("LECHE ULTRAPASTEURIZADA, VIEJA, CAJA 1 LT.", 9, "WAL-MART", { fecha_observacion: "2026-01-05" }),
    row("ATÚN, X, LATA 140 GR. EN AGUA CON SOYA", 5, "WAL-MART"),
    row("ATÚN, Y, LATA 140 GR. EN AGUA", 12, "WAL-MART"),
  ]);
  assert.deepEqual(picked.map((p) => [p.ing, p.price]).sort(), [["atun", 12], ["leche", 21]]);
});
