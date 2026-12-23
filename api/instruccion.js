const {
  getInstruccionRows,
  getInstruccionConfigOptions,
  getInstruccionJudicialInternos,
  insertInstruccionRow,
  updateInstruccionRow,
  deleteInstruccionRow,
} = require("./_lib/sheets");

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  try {
    if (req.method === "GET") {
      const url = new URL(req.url || "/", "http://localhost");
      if (url.searchParams.get("config") === "1") {
        return res.status(200).json(await getInstruccionConfigOptions());
      }
      if (url.searchParams.get("judicial") === "1") {
        return res.status(200).json(await getInstruccionJudicialInternos());
      }
      return res.status(200).json(await getInstruccionRows());
    }

    if (req.method === "POST") {
      const { values = [] } = req.body || {};
      return res.status(201).json(await insertInstruccionRow(values));
    }

    if (req.method === "PUT") {
      const { rowNumber, values = [] } = req.body || {};
      return res.status(200).json(await updateInstruccionRow(rowNumber, values));
    }

    if (req.method === "DELETE") {
      const { rowNumber } = req.body || {};
      return res.status(200).json(await deleteInstruccionRow(rowNumber));
    }

    return res.status(405).json({ error: "Metodo no permitido." });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};
