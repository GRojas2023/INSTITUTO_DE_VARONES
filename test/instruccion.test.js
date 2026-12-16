const test = require("node:test");
const assert = require("node:assert/strict");
const { INSTRUCCION_HEADERS, createInstruccionStore } = require("../api/_lib/instruccion");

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
    if (method === "PUT") {
      const row = Number(range.match(/!A(\d+)/)[1]);
      state.values[row - 1] = body.values[0];
      return json({});
    }
    if (range.endsWith("A1:V1")) return json({ values: state.values.slice(0, 1) });
    return json({ values: state.values });
  };
  return state;
};

test("crea la hoja INSTRUCCION con los encabezados del Excel y hace CRUD", async () => {
  const state = createFakeSheets();
  const store = createInstruccionStore({ getAccessToken: async () => "t", spreadsheetId: "ID" });

  const empty = await store.getRows();
  assert.equal(state.sheetExists, true);
  assert.deepEqual(state.values[0], INSTRUCCION_HEADERS);
  assert.equal(INSTRUCCION_HEADERS.length, 22);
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
