const CALIFICACION_SHEET_TITLE = "CALIFICACION";
const CALIFICACION_RANGE = `'${CALIFICACION_SHEET_TITLE}'!A:ZZ`;

const MOTIVOS_CALIFICACION = [
  "1° Periodo Calificatorio",
  "2° Periodo Calificatorio",
  "3° Periodo Calificatorio",
  "4° Periodo Calificatorio",
  "Cambio de Periodo o Fase",
];

const MOTIVO_PERIODO_CALIFICATORIO_PATTERN = /^[1-4]° Periodo Calificatorio\/\d{4}$/;

const isMotivoCalificacionValido = (motivo) => MOTIVOS_CALIFICACION.includes(motivo)
  || MOTIVO_PERIODO_CALIFICATORIO_PATTERN.test(motivo);

const normalizeHeader = (value) => String(value || "")
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]/g, "");

const recordValue = (record, ...keys) => {
  for (const key of keys) {
    if (record?.[key] !== undefined && record?.[key] !== null) {
      return String(record[key]).trim();
    }
  }
  return "";
};

const findColumn = (headers, candidates) => {
  const wanted = candidates.map(normalizeHeader);
  return headers.findIndex((header) => wanted.includes(normalizeHeader(header)));
};

const buildCalificacionRow = (headers, record = {}, metadata = {}) => {
  if (!Array.isArray(headers) || !headers.length) {
    throw new Error("La hoja CALIFICACION no tiene encabezados.");
  }

  const motivo = recordValue(record, "motivo", "MOTIVO");
  const lpu = recordValue(record, "lpu", "LPU", "L.P.U.");
  if (!motivo) throw new Error("Selecciona un motivo de calificación.");
  if (!isMotivoCalificacionValido(motivo)) {
    throw new Error("El motivo de calificación no es válido para la hoja CALIFICACION.");
  }
  if (!lpu) throw new Error("Selecciona un interno con L.P.U. antes de guardar.");

  const fields = [
    {
      value: String(metadata.timestamp || new Date().toISOString()),
      candidates: ["FECHA_DE_CARGA", "FECHA DE CARGA", "FECHA CARGA"],
      required: false,
      label: "FECHA_DE_CARGA",
    },
    {
      value: String(metadata.id || ""),
      candidates: ["Id", "ID"],
      required: false,
      label: "Id",
    },
    {
      value: recordValue(record, "alojamiento", "ALOJAMIENTO"),
      candidates: ["ALOJAMIENTO", "ALOJADO"],
      required: false,
      label: "ALOJAMIENTO",
    },
    {
      value: recordValue(record, "celda", "CELDA"),
      candidates: ["CELDA"],
      required: false,
      label: "CELDA",
    },
    {
      value: recordValue(record, "nombre", "APELLIDO Y NOMBRE", "INTERNO"),
      candidates: ["APELLIDO Y NOMBRE", "INTERNO", "NOMBRE"],
      required: false,
      label: "APELLIDO Y NOMBRE",
    },
    {
      value: lpu,
      candidates: ["L.P.U.", "L.P.U", "LPU", "L.P.U. N°", "LPU N°", "LPU N"],
      required: true,
      label: "L.P.U.",
    },
    {
      value: recordValue(record, "situacion", "S_Legal"),
      candidates: ["S_Legal", "S LEGAL", "SITUACION LEGAL", "SITUACIÓN LEGAL"],
      required: false,
      label: "S_Legal",
    },
    { value: motivo, candidates: ["MOTIVO"], required: true, label: "MOTIVO" },
    { value: recordValue(record, "dsi", "DSI"), candidates: ["DSI"], required: true, label: "DSI" },
    { value: recordValue(record, "sas", "SAS"), candidates: ["SAS"], required: true, label: "SAS" },
    { value: recordValue(record, "trab", "TRAB"), candidates: ["TRAB"], required: true, label: "TRAB" },
    { value: recordValue(record, "med", "MED"), candidates: ["MED"], required: true, label: "MED" },
    { value: recordValue(record, "edu", "EDU"), candidates: ["EDU"], required: true, label: "EDU" },
    {
      value: recordValue(record, "conducta", "CONDUCTA"),
      candidates: ["CONDUCTA"],
      required: true,
      label: "CONDUCTA",
    },
    {
      value: recordValue(record, "concepto", "CONCEPTO"),
      candidates: ["CONCEPTO"],
      required: true,
      label: "CONCEPTO",
    },
    {
      value: recordValue(record, "observaciones", "OBSERVACIONES"),
      candidates: ["OBSERVACIONES", "OBSERVACION"],
      required: true,
      label: "OBSERVACIONES",
    },
    {
      value: recordValue(record, "periodoTratamiento", "PERIODO_TRATAMIENTO"),
      candidates: ["PERIODO_TRATAMIENTO", "PERIODO TRATAMIENTO"],
      required: true,
      label: "PERIODO_TRATAMIENTO",
    },
    { value: recordValue(record, "fase", "FASE"), candidates: ["FASE"], required: true, label: "FASE" },
  ];

  const row = Array.from({ length: headers.length }, () => "");
  fields.forEach((field) => {
    const columnIndex = findColumn(headers, field.candidates);
    if (columnIndex < 0) {
      if (field.required && field.value) {
        throw new Error(`No se encontró la columna ${field.label} en la hoja CALIFICACION.`);
      }
      return;
    }
    row[columnIndex] = field.value;
  });

  return row;
};

module.exports = {
  CALIFICACION_RANGE,
  CALIFICACION_SHEET_TITLE,
  MOTIVOS_CALIFICACION,
  buildCalificacionRow,
  isMotivoCalificacionValido,
  normalizeHeader,
};
