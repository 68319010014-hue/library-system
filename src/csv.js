function escapeCell(value) {
  const s = value == null ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function cellText(column, row) {
  return typeof column.value === "function" ? column.value(row) : row[column.key];
}

// Export CSV with UTF-8 BOM so Excel shows Thai text correctly.
export function toCsv(columns, rows) {
  const lines = [columns.map((c) => escapeCell(c.header)).join(",")];
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCell(cellText(c, row))).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export function sendCsv(res, filename, columns, rows) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(toCsv(columns, rows));
}
