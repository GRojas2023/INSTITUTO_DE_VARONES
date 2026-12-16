// Hoja INSTRUCCION del libro "consejo correccional".
// Conserva exactamente las columnas de la planilla ESTADISTICA_IFV (Hoja1).
const INSTRUCCION_SHEET_TITLE = "INSTRUCCION";

const INSTRUCCION_HEADERS = [
  "EXPEDIENTE",
  "INTERNO",
  "L.P.U",
  "U.R. N°",
  "INICIO DE ACTUACIONES",
  "ACTUACIONES INICIADAS POR",
  "FECHA DE RESOLUCION",
  "RESUELTO POR",
  "LUGAR DE CUMPLIMIENTO",
  "SEPARADO",
  "ART. 19",
  "FALTA",
  "HORA",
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

const createInstruccionStore = ({ getAccessToken, spreadsheetId }) => {
  const baseUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;
  let sheetIdCache = null;
  let readyPromise = null;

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

  // Crea la hoja (si no existe) con la fila de encabezados igual al Excel.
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
      if (!currentHeaders.some((cell) => String(cell || "").trim())) {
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

  return { ensureSheet, getRows, insertRow, updateRow, deleteRow };
};

module.exports = {
  INSTRUCCION_SHEET_TITLE,
  INSTRUCCION_HEADERS,
  createInstruccionStore,
};
