// Hoja INSTRUCCION del libro "consejo correccional".
// Conserva las 22 columnas de la planilla ESTADISTICA_IFV (con ALOJAMIENTO y HORA FIRMA RESOLUCION).
const INSTRUCCION_SHEET_TITLE = "INSTRUCCION";

const INSTRUCCION_HEADERS = [
  "EXPEDIENTE",
  "INTERNO",
  "L.P.U",
  "ALOJAMIENTO",
  "INICIO DE ACTUACIONES",
  "ACTUACIONES INICIADAS POR",
  "FECHA DE RESOLUCION",
  "RESUELTO POR",
  "LUGAR DE CUMPLIMIENTO",
  "SEPARADO",
  "ART. 19",
  "FALTA",
  "HORA FIRMA RESOLUCION",
  "DIAS",
  "MODALIDAD, SUSPENCIONES Y SIN EFECTO POR:",
  "INICIO",
  "TERMINO",
  "APELACION",
  "OBSERVACION",
  "NULIDAD",
  "B.P.N N°803",
  "RESOLUCION B.P.N. N°803",
];

const CONFIG_RANGES = {
  alojamientos: "Configuracion!V1:V15",
  art19: "Configuracion!Q1:Q8",
  faltas: "Configuracion!N1:P28",
};

const columnName = (columnNumber) => {
  let name = "";
  let number = columnNumber;
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name || "A";
};

const LAST_COLUMN = columnName(INSTRUCCION_HEADERS.length);
const quoted = (range) => `'${INSTRUCCION_SHEET_TITLE}'!${range}`;

const normalizeValues = (values) => {
  if (!Array.isArray(values) || !values.some((value) => String(value ?? "").trim() !== "")) {
    throw new Error("Completa al menos un campo antes de guardar.");
  }
  return INSTRUCCION_HEADERS.map((_, index) => String(values[index] ?? "").trim());
};

const validRowNumber = (rowNumber, action) => {
  const targetRow = Number(rowNumber);
  if (!Number.isInteger(targetRow) || targetRow < 2) {
    throw new Error(`Fila invalida para ${action}.`);
  }
  return targetRow;
};

const uniqueNonEmpty = (values) => [...new Set(
  (Array.isArray(values) ? values : [])
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
)];

const createInstruccionStore = ({ getAccessToken, spreadsheetId }) => {
  const baseUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;
  let sheetIdCache = null;
  let readyPromise = null;
  let configCache = null;
  const CONFIG_TTL_MS = 60 * 1000;

  const request = async (url, options = {}, label = "Google Sheets") => {
    const token = await getAccessToken();
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${label} error (${INSTRUCCION_SHEET_TITLE}): ${response.status} ${text}`);
    }
    return response.json();
  };

  const findSheetId = async () => {
    const url = new URL(baseUrl);
    url.searchParams.set("fields", "sheets.properties(sheetId,title)");
    const data = await request(url, {}, "Google Sheets metadata");
    const sheet = (data.sheets || []).find((item) => item.properties?.title === INSTRUCCION_SHEET_TITLE);
    return sheet ? sheet.properties.sheetId : null;
  };

  // Crea la hoja (si no existe) con la fila de encabezados y actualiza nombres renombrados.
  const ensureSheet = async () => {
    if (sheetIdCache !== null) return sheetIdCache;
    if (readyPromise) return readyPromise;

    readyPromise = (async () => {
      let sheetId = await findSheetId();

      if (sheetId === null) {
        const created = await request(`${baseUrl}:batchUpdate`, {
          method: "POST",
          body: JSON.stringify({
            requests: [{
              addSheet: {
                properties: {
                  title: INSTRUCCION_SHEET_TITLE,
                  gridProperties: { frozenRowCount: 1, columnCount: INSTRUCCION_HEADERS.length },
                },
              },
            }],
          }),
        }, "Google Sheets add sheet").catch(async (error) => {
          if (!String(error.message).toLowerCase().includes("already exists")) throw error;
          return null;
        });
        sheetId = created?.replies?.[0]?.addSheet?.properties?.sheetId ?? await findSheetId();

        await request(`${baseUrl}:batchUpdate`, {
          method: "POST",
          body: JSON.stringify({
            requests: [{
              repeatCell: {
                range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
                cell: { userEnteredFormat: { textFormat: { bold: true }, wrapStrategy: "WRAP" } },
                fields: "userEnteredFormat(textFormat,wrapStrategy)",
              },
            }],
          }),
        }, "Google Sheets format");
      }

      const headerUrl = new URL(`${baseUrl}/values/${encodeURIComponent(quoted(`A1:${LAST_COLUMN}1`))}`);
      const headerData = await request(headerUrl, {}, "Google Sheets");
      const currentHeaders = headerData.values?.[0] || [];
      const isEmptyHeader = !currentHeaders.some((cell) => String(cell || "").trim());
      const hasLegacyNames = String(currentHeaders[3] || "").trim().toUpperCase() === "U.R. N°"
        || String(currentHeaders[12] || "").trim().toUpperCase() === "HORA";

      if (isEmptyHeader || hasLegacyNames) {
        headerUrl.searchParams.set("valueInputOption", "RAW");
        await request(headerUrl, {
          method: "PUT",
          body: JSON.stringify({ values: [INSTRUCCION_HEADERS] }),
        }, "Google Sheets update");
      }

      sheetIdCache = sheetId;
      return sheetId;
    })();

    try {
      return await readyPromise;
    } finally {
      readyPromise = null;
    }
  };

  // Lee las opciones de Configuracion en una sola llamada batchGet:
  // V1:V15 (Alojamiento / Lugar de cumplimiento), Q1:Q8 (Art. 19), N1:P28 (Faltas).
  const getConfigOptions = async (forceRefresh = false) => {
    if (!forceRefresh && configCache && configCache.expiresAt > Date.now()) {
      return configCache.data;
    }

    const url = new URL(`${baseUrl}/values:batchGet`);
    url.searchParams.append("ranges", CONFIG_RANGES.alojamientos);
    url.searchParams.append("ranges", CONFIG_RANGES.art19);
    url.searchParams.append("ranges", CONFIG_RANGES.faltas);

    const data = await request(url, {}, "Google Sheets config");
    const ranges = data.valueRanges || [];
    const alojamientosRaw = ranges[0]?.values || [];
    const art19Raw = ranges[1]?.values || [];
    const faltasRaw = ranges[2]?.values || [];

    const alojamientos = uniqueNonEmpty(alojamientosRaw.map((row) => row?.[0]));
    const art19 = uniqueNonEmpty(art19Raw.map((row) => row?.[0]));

    const columnValues = (colIdx) => uniqueNonEmpty(faltasRaw.map((row) => row?.[colIdx]));
    const faltasGrupos = [
      { label: "Leves", items: columnValues(0) },
      { label: "Medias", items: columnValues(1) },
      { label: "Graves", items: columnValues(2) },
    ];
    const faltas = uniqueNonEmpty(faltasGrupos.flatMap((group) => group.items));

    const result = {
      alojamientos,
      art19,
      faltas,
      faltasGrupos,
      cachedAt: new Date().toISOString(),
    };
    configCache = { data: result, expiresAt: Date.now() + CONFIG_TTL_MS };
    return result;
  };

  const getRows = async () => {
    await ensureSheet();
    const url = new URL(`${baseUrl}/values/${encodeURIComponent(quoted(`A:${LAST_COLUMN}`))}`);
    const data = await request(url, {}, "Google Sheets");
    const values = data.values || [];
    const rowPairs = values
      .slice(1)
      .map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => row.some((cell) => String(cell || "").trim() !== ""));

    return {
      sheet: INSTRUCCION_SHEET_TITLE,
      headers: [...INSTRUCCION_HEADERS],
      rows: rowPairs.map(({ row }) => INSTRUCCION_HEADERS.map((_, index) => row[index] ?? "")),
      rowNumbers: rowPairs.map(({ rowNumber }) => rowNumber),
      cachedAt: new Date().toISOString(),
    };
  };

  // Igual que el Excel: los registros nuevos se agregan al final.
  const insertRow = async (values) => {
    const rowValues = normalizeValues(values);
    await ensureSheet();
    const url = new URL(`${baseUrl}/values/${encodeURIComponent(quoted(`A:${LAST_COLUMN}`))}:append`);
    url.searchParams.set("valueInputOption", "USER_ENTERED");
    url.searchParams.set("insertDataOption", "INSERT_ROWS");
    await request(url, { method: "POST", body: JSON.stringify({ values: [rowValues] }) }, "Google Sheets append");
    return getRows();
  };

  const updateRow = async (rowNumber, values) => {
    const targetRow = validRowNumber(rowNumber, "editar");
    const rowValues = normalizeValues(values);
    await ensureSheet();
    const url = new URL(`${baseUrl}/values/${encodeURIComponent(quoted(`A${targetRow}:${LAST_COLUMN}${targetRow}`))}`);
    url.searchParams.set("valueInputOption", "USER_ENTERED");
    await request(url, { method: "PUT", body: JSON.stringify({ values: [rowValues] }) }, "Google Sheets update");
    return getRows();
  };

  const deleteRow = async (rowNumber) => {
    const targetRow = validRowNumber(rowNumber, "eliminar");
    const sheetId = await ensureSheet();
    await request(`${baseUrl}:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        requests: [{
          deleteDimension: {
            range: { sheetId, dimension: "ROWS", startIndex: targetRow - 1, endIndex: targetRow },
          },
        }],
      }),
    }, "Google Sheets delete");
    return getRows();
  };

  return { ensureSheet, getConfigOptions, getRows, insertRow, updateRow, deleteRow };
};

module.exports = {
  INSTRUCCION_SHEET_TITLE,
  INSTRUCCION_HEADERS,
  CONFIG_RANGES,
  createInstruccionStore,
};
