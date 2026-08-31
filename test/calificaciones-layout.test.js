const test = require("node:test");
const assert = require("node:assert/strict");
const { buildCalificacionRow } = require("../api/_lib/calificaciones-layout");

test("ubica la calificación por encabezado aunque las columnas estén reordenadas", () => {
  const headers = [
    "L.P.U.",
    "MOTIVO",
    "EDU",
    "DSI",
    "OBSERVACIONES",
    "CONCEPTO",
    "CONDUCTA",
    "MED",
    "TRAB",
    "SAS",
    "FECHA_DE_CARGA ",
    "Id",
  ];
  const row = buildCalificacionRow(headers, {
    lpu: "435770",
    motivo: "1° Periodo Calificatorio/2026",
    dsi: "Si cumplió",
    sas: "En Cumplimiento",
    trab: "No cumplió",
    med: "Si cumplió",
    edu: "En Cumplimiento",
    conducta: "BUENO (7)",
    concepto: "8",
    observaciones: "Sin observaciones",
  }, {
    timestamp: "2026-08-28T12:00:00.000Z",
    id: "calificacion-prueba",
  });

  assert.equal(row[headers.indexOf("L.P.U.")], "435770");
  assert.equal(row[headers.indexOf("MOTIVO")], "1° Periodo Calificatorio/2026");
  assert.equal(row[headers.indexOf("DSI")], "Si cumplió");
  assert.equal(row[headers.indexOf("SAS")], "En Cumplimiento");
  assert.equal(row[headers.indexOf("TRAB")], "No cumplió");
  assert.equal(row[headers.indexOf("MED")], "Si cumplió");
  assert.equal(row[headers.indexOf("EDU")], "En Cumplimiento");
  assert.equal(row[headers.indexOf("CONDUCTA")], "BUENO (7)");
  assert.equal(row[headers.indexOf("CONCEPTO")], "8");
  assert.equal(row[headers.indexOf("OBSERVACIONES")], "Sin observaciones");
  assert.equal(row[headers.indexOf("FECHA_DE_CARGA ")], "2026-08-28T12:00:00.000Z");
  assert.equal(row[headers.indexOf("Id")], "calificacion-prueba");
});

test("guarda el destino de Cambio de Periodo o Fase en su columna específica", () => {
  const headers = ["L.P.U.", "MOTIVO", "PERIODO_TRATAMIENTO", "FASE"];
  const periodoRow = buildCalificacionRow(headers, {
    lpu: "435770",
    motivo: "Cambio de Periodo o Fase",
    periodoTratamiento: "PERIODO DE TRATAMIENTO",
  });
  const faseRow = buildCalificacionRow(headers, {
    lpu: "435770",
    motivo: "Cambio de Periodo o Fase",
    fase: "CONFIANZA",
  });

  assert.equal(periodoRow[2], "PERIODO DE TRATAMIENTO");
  assert.equal(periodoRow[3], "");
  assert.equal(faseRow[2], "");
  assert.equal(faseRow[3], "CONFIANZA");
});

test("detiene el guardado si falta una columna que recibiría datos", () => {
  assert.throws(() => buildCalificacionRow(
    ["L.P.U.", "MOTIVO"],
    {
      lpu: "435770",
      motivo: "Cambio de Periodo o Fase",
      fase: "SOCIALIZACIÓN",
    }
  ), /columna FASE/);
});
