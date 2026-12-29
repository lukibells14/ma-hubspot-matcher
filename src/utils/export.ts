import * as XLSX from "xlsx";
import type { RowObject, SelectionRow, CustomColumn } from "../types";
import { evaluateCustomColumn } from "./customColumns";

// Excel rejects any cell longer than 32,767 characters, and SheetJS throws
// instead of writing the file. Long HubSpot fields (e.g. "Associated Contact"
// on a large parent company) can exceed this, so we shorten them.
const EXCEL_CELL_LIMIT = 32767;
const TRUNCATED_SUFFIX = " …[truncated]";

export interface TruncatedCell {
  row: number; // 1-based data row in the exported sheet
  column: string;
  originalLength: number;
}

function clampCell(value: any, row: number, column: string, log: TruncatedCell[]) {
  if (typeof value === "string" && value.length > EXCEL_CELL_LIMIT) {
    log.push({ row, column, originalLength: value.length });
    return value.slice(0, EXCEL_CELL_LIMIT - TRUNCATED_SUFFIX.length) + TRUNCATED_SUFFIX;
  }
  return value;
}

export function exportSelectionsToXlsx(
  selections: SelectionRow[],
  maFields: string[],
  hubFields: string[],
  filename = "ma_hubspot_matches.xlsx",
  customColumns: CustomColumn[] = [],
): TruncatedCell[] {
  const truncated: TruncatedCell[] = [];
  const rows = selections.map((sel, i) => {
    const out: Record<string, any> = {};

    out["match_status"] = sel.selectionType === "no_match" ? "No Match" : "Matched";
    out["match_score"] = sel.score ?? "";
    out["found_by"] = sel.foundBy?.join(", ") ?? "";

    for (const f of maFields) out[`ma.${f}`] = sel.maRow?.[f] ?? "";

    if (sel.selectionType === "hubspot") {
      for (const f of hubFields) out[`hub.${f}`] = sel.hubRow?.[f] ?? "";
      for (const col of customColumns) {
        out[col.name] = sel.hubRow ? evaluateCustomColumn(sel.hubRow, col) : "";
      }
    } else {
      for (const f of hubFields) out[`hub.${f}`] = "";
      for (const col of customColumns) out[col.name] = "";
    }

    for (const key of Object.keys(out)) out[key] = clampCell(out[key], i + 1, key, truncated);
    return out;
  });

  const header = [
    "match_status",
    "match_score",
    "found_by",
    ...maFields.map((f) => `ma.${f}`),
    ...hubFields.map((f) => `hub.${f}`),
    ...customColumns.map((c) => c.name),
  ];

  const ws = XLSX.utils.json_to_sheet(rows, {
    header,
    skipHeader: false,
  });

  // (Optional) ensure header row is written even if rows is empty
  if (rows.length === 0) {
    XLSX.utils.sheet_add_aoa(ws, [header], { origin: "A1" });
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Matches");
  XLSX.writeFile(wb, filename);
  return truncated;
}

export function exportRemainingToCsv(rows: RowObject[], columns: string[], filename = "remaining_ma.csv") {
  const escape = (v: any) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };

  const lines = [
    columns.map(escape).join(","),
    ...rows.map((row) => columns.map((c) => escape(row[c])).join(",")),
  ];

  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}