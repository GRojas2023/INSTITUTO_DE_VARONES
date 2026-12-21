const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  clearAccessTokenCache,
  clearSheetsCaches,
  getBatchSheetValues,
  getPartePersonalServicioArchivo,
  getParteDiarioArchivado,
  getInternosRows,
  findInternoByLpu,
  getTramites,
  appendTramite,
  getConfigConsejoCorreccional,
  updateConfigConsejoCorreccional,
  getSancionConfigD3,
} = require("../api/_lib/sheets");

const { privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const withMockedGoogle = async (handler, fn) => {
  const prevEmail = process.env.GOOGLE_CLIENT_EMAIL;
  const prevKey = process.env.GOOGLE_PRIVATE_KEY;
  const prevUri = process.env.GOOGLE_TOKEN_URI;
  const prevFetch = global.fetch;

  process.env.GOOGLE_CLIENT_EMAIL = "test-service@example.iam.gserviceaccount.com";
  process.env.GOOGLE_PRIVATE_KEY = privateKey;
  process.env.GOOGLE_TOKEN_URI = "https://oauth2.example.test/token";
  clearAccessTokenCache();
  clearSheetsCaches();

  global.fetch = async (input, init) => {
    const url = String(input);
    if (url === "https://oauth2.example.test/token") {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: "test-token", expires_in: 3600 }),
      };
    }
    return handler(url, init);
  };

  try {
    await fn();
  } finally {
    clearAccessTokenCache();
    clearSheetsCaches();
    global.fetch = prevFetch;
    if (prevEmail === undefined) delete process.env.GOOGLE_CLIENT_EMAIL;
    else process.env.GOOGLE_CLIENT_EMAIL = prevEmail;
    if (prevKey === undefined) delete process.env.GOOGLE_PRIVATE_KEY;
    else process.env.GOOGLE_PRIVATE_KEY = prevKey;
    if (prevUri === undefined) delete process.env.GOOGLE_TOKEN_URI;
    else process.env.GOOGLE_TOKEN_URI = prevUri;
  }
};

test("getBatchSheetValues agrupa varios rangos en una sola llamada values:batchGet", async () => {
  const requests = [];
  await withMockedGoogle(
    async (url) => {
      requests.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          valueRanges: [
            { range: "Hoja1!A:B", values: [["a", "1"]] },
            { range: "Hoja2!A:C" },
          ],
        }),
      };
    },
    async () => {
      const result = await getBatchSheetValues(["Hoja1!A:B", "Hoja2!A:C"]);
      assert.deepEqual(result, [[["a", "1"]], []]);
      assert.equal(requests.length, 1);
      const parsed = new URL(requests[0]);
      assert.match(parsed.pathname, /\/values:batchGet$/);
      assert.deepEqual(parsed.searchParams.getAll("ranges"), ["Hoja1!A:B", "Hoja2!A:C"]);
    }
  );
});

test("getPartePersonalServicioArchivo lee las dos hojas en una sola llamada batchGet", async () => {
  const batchUrls = [];
  await withMockedGoogle(
    async (url) => {
      if (url.includes(":batchUpdate")) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (url.includes("/values:batchGet")) {
        batchUrls.push(url);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            valueRanges: [
              { values: [["2026-12-04T10:00:00.000Z", "Jefe: Perez\nAuxiliar: Gomez"]] },
              { values: [["2026-12-04T10:00:00.000Z", "Perez", "Licencia"]] },
            ],
          }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
    async () => {
      const result = await getPartePersonalServicioArchivo();
      assert.equal(batchUrls.length, 1);
      assert.equal(result.rows.length, 1);
      assert.deepEqual(result.rows[0].service, [
        ["Jefe", "Perez"],
        ["Auxiliar", "Gomez"],
      ]);
      assert.deepEqual(result.rows[0].staffNews, [["Perez", "Licencia"]]);
    }
  );
});

test("getParteDiarioArchivado lee parte_diario_actual y las 5 hojas archivadas en un solo batchGet", async () => {
  const batchUrls = [];
  await withMockedGoogle(
    async (url) => {
      if (url.includes(":batchUpdate")) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (url.includes("/values:batchGet")) {
        batchUrls.push(url);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            valueRanges: [
              {
                values: [
                  ["__SECTION__", "_meta", "1"],
                  ["2026-12-04T08:00:00.000Z"],
                  ["__SECTION__", "population", "2"],
                  ["Pabellon A", "12"],
                ],
              },
              { values: [["2026-12-04T09:00:00.000Z", "Jefe: Ruiz"]] },
              { values: [["2026-12-04T09:00:00.000Z", "Ruiz", "Presente"]] },
              { values: [["2026-12-04T09:00:00.000Z", "123", "Interno X"]] },
              { values: [["2026-12-04T09:00:00.000Z", "123", "PA -> PB"]] },
              { values: [["2026-12-04T09:00:00.000Z", "Sin novedades"]] },
            ],
          }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
    async () => {
      const result = await getParteDiarioArchivado();
      assert.equal(batchUrls.length, 1);
      const ranges = new URL(batchUrls[0]).searchParams.getAll("ranges");
      assert.equal(ranges.length, 6);
      assert.deepEqual(result.sections.population, [["Pabellon A", "12"]]);
      assert.deepEqual(result.sections.service, [["Jefe", "Ruiz"]]);
      assert.deepEqual(result.sections.observations, [["Sin novedades"]]);
      assert.equal(result.savedAt, "2026-12-04T09:00:00.000Z");
    }
  );
});

test("ensureSheetExists recuerda hojas ya verificadas y evita llamadas :batchUpdate repetidas", async () => {
  let addSheetCalls = 0;
  let batchGetCalls = 0;
  await withMockedGoogle(
    async (url) => {
      if (url.includes(":batchUpdate")) {
        addSheetCalls += 1;
        return {
          ok: false,
          status: 400,
          text: async () => "A sheet with the name already exists",
        };
      }
      if (url.includes("/values:batchGet")) {
        batchGetCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            valueRanges: [{ values: [] }, { values: [] }],
          }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
    async () => {
      await getPartePersonalServicioArchivo();
      assert.equal(addSheetCalls, 2);
      assert.equal(batchGetCalls, 1);

      await getPartePersonalServicioArchivo();
      assert.equal(addSheetCalls, 2);
      assert.equal(batchGetCalls, 2);
    }
  );
});

test("cache corta reutiliza lecturas de internos y tramites e invalida al escribir", async () => {
  let internosReads = 0;
  let tramitesReads = 0;
  let tramites = [["Libertad Condicional"]];

  await withMockedGoogle(
    async (url, init = {}) => {
      if (url.includes("/values/internos")) {
        internosReads += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            values: [
              ["LPU", "APELLIDO Y NOMBRE"],
              ["123456", `INTERNO ${internosReads}`],
            ],
          }),
        };
      }
      if (url.includes(":append")) {
        const body = JSON.parse(init.body);
        tramites = [...tramites, ...body.values];
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (url.includes("/values/Configuracion!A%3AA")) {
        tramitesReads += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ values: tramites }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
    async () => {
      const i1 = await getInternosRows();
      const i2 = await getInternosRows();
      assert.equal(internosReads, 1);
      assert.deepEqual(i2.rows, i1.rows);

      const i3 = await getInternosRows(true);
      assert.equal(internosReads, 2);
      assert.equal(i3.rows[0][1], "INTERNO 2");

      const t1 = await getTramites();
      const t2 = await getTramites();
      assert.equal(tramitesReads, 1);
      assert.deepEqual(t2.tramites, t1.tramites);

      const t3 = await appendTramite("Salidas Transitorias");
      assert.equal(tramitesReads, 2);
      assert.deepEqual(t3.tramites, ["Libertad Condicional", "Salidas Transitorias"]);
    }
  );
});

test("actualizar Configuracion Consejo invalida tambien la cache de Configuracion!D3", async () => {
  let d3Value = "Valor inicial";
  let d3Reads = 0;

  await withMockedGoogle(
    async (url, init = {}) => {
      if (url.includes("/values/Configuracion!D3%3AD3")) {
        d3Reads += 1;
        return { ok: true, status: 200, json: async () => ({ values: [[d3Value]] }) };
      }
      if (url.includes("/values/Configuracion!C1%3AF10") && init.method === "PUT") {
        d3Value = "Valor actualizado";
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (url.includes("/values/Configuracion!C1%3AF10")) {
        return { ok: true, status: 200, json: async () => ({ values: [["", d3Value]] }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
    async () => {
      assert.equal(await getSancionConfigD3(), "Valor inicial");
      assert.equal(await getSancionConfigD3(), "Valor inicial");
      assert.equal(d3Reads, 1);

      await getConfigConsejoCorreccional();
      await updateConfigConsejoCorreccional([]);

      assert.equal(await getSancionConfigD3(), "Valor actualizado");
      assert.equal(d3Reads, 2);
    }
  );
});

test("getInternosRows y findInternoByLpu filtran por Genero MASCULINO por defecto y permiten incluir todos", async () => {
  let internosReads = 0;

  await withMockedGoogle(
    async (url) => {
      if (url.includes("/values/internos")) {
        internosReads += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            values: [
              ["LPU", "APELLIDO Y NOMBRE", "Genero", "ALOJAMIENTO"],
              ["111111", "PEREZ JUAN", "MASCULINO", "ANEXO-PA"],
              ["222222", "GOMEZ MARIA", "FEMENINO", "ANEXO-PB"],
              ["333333", "LOPEZ CARLOS", "Masculino", "ANEXO-PC"],
              ["444444", "DIAZ ANA", "", "ANEXO-PD"],
            ],
          }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
    async () => {
      const soloMasculino = await getInternosRows();
      assert.equal(internosReads, 1);
      assert.equal(soloMasculino.rows.length, 2);
      assert.deepEqual(
        soloMasculino.rows.map((row) => row[1]),
        ["PEREZ JUAN", "LOPEZ CARLOS"]
      );

      const todos = await getInternosRows(false, { includeAllGeneros: true });
      assert.equal(internosReads, 1);
      assert.equal(todos.rows.length, 4);

      const femPorDefecto = await findInternoByLpu("222222");
      assert.deepEqual(femPorDefecto, { found: false });

      const mascPorDefecto = await findInternoByLpu("111111");
      assert.equal(mascPorDefecto.found, true);
      assert.equal(mascPorDefecto.interno, "PEREZ JUAN");

      const femConTodos = await findInternoByLpu("222222", { includeAllGeneros: true });
      assert.equal(femConTodos.found, true);
      assert.equal(femConTodos.interno, "GOMEZ MARIA");
    }
  );
});
