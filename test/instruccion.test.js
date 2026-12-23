const test = require("node:test");
const assert = require("node:assert/strict");
const { INSTRUCCION_HEADERS, CONFIG_RANGES, createInstruccionStore } = require("../api/_lib/instruccion");

const createFakeSheets = () => {
  const state = { sheetExists: false, values: [], calls: [] };
  global.fetch = async (url, options = {}) => {
    const href = String(url);
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    state.calls.push({ method, href, body });
    const json = (data) => ({ ok: true, json: async () => data, text: async () => JSON.stringify(data) });

    if (href.includes("fields=")) {
      return json({ sheets: state.sheetExists ? [{ properties: { sheetId: 77, title: "INSTRUCCION" } }] : [] });
    }
    if (href.includes("values:batchGet")) {
      return json({
        valueRanges: [
          { values: [["SPT PABELLON A"], [""], ["ANEXO"], ["SPT PABELLON A"]] },
          { values: [["Artículo 19 Inc. a)"], ["   "], ["Artículo 19 Inc. b)"]] },
          { values: [["Art. 16 inc. h)", "Art. 17 inc. b)", "Art. 18 inc. c)"], ["", "", "Art. 18 inc. e)"]] },
        ],
      });
    }
    if (href.endsWith(":batchUpdate")) {
      if (body.requests[0].addSheet) {
        state.sheetExists = true;
        return json({ replies: [{ addSheet: { properties: { sheetId: 77 } } }] });
      }
      if (body.requests[0].deleteDimension) {
        state.values.splice(body.requests[0].deleteDimension.range.startIndex, 1);
      }
      return json({});
    }
    if (href.includes(":append")) {
      state.values.push(body.values[0]);
      return json({});
    }
    const range = decodeURIComponent(href.split("/values/")[1].split("?")[0]);
    if (range.startsWith("'JUDICIAL'")) {
      return json({
        values: [
          ["Id", "Apellido", "Nombre", "LPU", "S_Legal", "Alojado", "Genero"],
          ["1", "ANTEZANA FERNANDEZ", "Cristian", "447", "PROCESADO", "ALOJADO", "MASCULINO"],
          ["2", "YBARRA", "Gisela Valeria", "447878", "CONDENADO", "ALOJADO", "FEMENINO"],
        ],
      });
    }
    if (method === "PUT") {
      const row = Number(range.match(/!A(\d+)/)[1]);
      state.values[row - 1] = body.values[0];
      return json({});
    }
    if (range.endsWith("A1:X1")) return json({ values: state.values.slice(0, 1) });
    return json({ values: state.values });
  };
  return state;
};

test("crea la hoja INSTRUCCION con SITUACION LEGAL y GENERO despues de LPU y hace CRUD", async () => {
  const state = createFakeSheets();
  const store = createInstruccionStore({ getAccessToken: async () => "t", spreadsheetId: "ID" });

  const empty = await store.getRows();
  assert.equal(state.sheetExists, true);
  assert.deepEqual(state.values[0], INSTRUCCION_HEADERS);
  assert.equal(INSTRUCCION_HEADERS.length, 24);
  assert.equal(INSTRUCCION_HEADERS[2], "LPU");
  assert.equal(INSTRUCCION_HEADERS[3], "SITUACION LEGAL");
  assert.equal(INSTRUCCION_HEADERS[4], "GENERO");
  assert.equal(INSTRUCCION_HEADERS[5], "ALOJAMIENTO");
  assert.equal(INSTRUCCION_HEADERS[14], "HORA FIRMA RESOLUCION");
  assert.deepEqual(empty.rows, []);

  const row = INSTRUCCION_HEADERS.map((_, index) => (index === 1 ? "HANNA IVAN CARLOS" : ""));
  let data = await store.insertRow(row);
  assert.equal(data.rows.length, 1);
  assert.deepEqual(data.rowNumbers, [2]);

  data = await store.updateRow(2, row.map((value, index) => (index === 0 ? "EX-1" : value)));
  assert.equal(data.rows[0][0], "EX-1");

  data = await store.deleteRow(2);
  assert.equal(data.rows.length, 0);
  await assert.rejects(store.insertRow([]), /Completa al menos un campo/);
  await assert.rejects(store.updateRow(1, row), /Fila invalida/);
});

test("lee opciones de Configuracion (V1:V15, Q1:Q8, N1:P28) ignorando celdas vacias", async () => {
  const state = createFakeSheets();
  const store = createInstruccionStore({ getAccessToken: async () => "t", spreadsheetId: "ID" });

  const config = await store.getConfigOptions();
  assert.equal(CONFIG_RANGES.alojamientos, "Configuracion!V1:V15");
  assert.equal(CONFIG_RANGES.art19, "Configuracion!Q1:Q8");
  assert.equal(CONFIG_RANGES.faltas, "Configuracion!N1:P28");
  assert.deepEqual(config.alojamientos, ["SPT PABELLON A", "ANEXO"]);
  assert.deepEqual(config.art19, ["Artículo 19 Inc. a)", "Artículo 19 Inc. b)"]);
  assert.deepEqual(config.faltas, ["Art. 16 inc. h)", "Art. 17 inc. b)", "Art. 18 inc. c)", "Art. 18 inc. e)"]);
  assert.equal(config.faltasGrupos.length, 3);
  assert.equal(state.calls.filter((c) => c.href.includes("values:batchGet")).length, 1);
});

test("lee internos, S_Legal y Genero desde la hoja JUDICIAL", async () => {
  createFakeSheets();
  const store = createInstruccionStore({ getAccessToken: async () => "t", spreadsheetId: "ID" });

  const judicial = await store.getJudicialInternos();
  assert.equal(judicial.sheet, "JUDICIAL");
  assert.equal(judicial.internos.length, 2);
  assert.deepEqual(judicial.internos[0], {
    interno: "ANTEZANA FERNANDEZ, Cristian",
    apellido: "ANTEZANA FERNANDEZ",
    nombre: "Cristian",
    lpu: "447",
    situacionLegal: "PROCESADO",
    genero: "MASCULINO",
  });
  assert.equal(judicial.internos[1].genero, "FEMENINO");
  assert.equal(judicial.internos[1].situacionLegal, "CONDENADO");
});
