import type { ManualPass } from "./types.ts";

/**
 * The manual-pass tables (ime/manual-passes.json, a11y/manual-passes.json).
 * A human fills a row after testing on a real input method or screen reader;
 * until then it says Not tested, and the report prints exactly that.
 */
export interface ManualRow extends ManualPass {
  id: string;
}

export interface ManualTable {
  schemaVersion: 1;
  about: string;
  rows: ManualRow[];
}

const STATUSES = new Set(["Not tested", "Pass", "Fail"]);

const isNullableString = (v: unknown): v is string | null =>
  v === null || typeof v === "string";

export const parseManualTable = (raw: string): ManualTable => {
  const data: unknown = JSON.parse(raw);
  if (
    typeof data !== "object" ||
    data === null ||
    !("rows" in data) ||
    !Array.isArray(data.rows)
  ) {
    throw new Error("Not a manual-pass table: no rows");
  }
  const rows: ManualRow[] = data.rows.map((row: unknown, i: number) => {
    if (typeof row !== "object" || row === null) {
      throw new Error(`Manual row ${i} is not an object`);
    }
    const r = row as Record<string, unknown>;
    if (
      typeof r.id !== "string" ||
      !isNullableString(r.tester) ||
      !isNullableString(r.tool) ||
      !isNullableString(r.date) ||
      typeof r.status !== "string" ||
      !STATUSES.has(r.status)
    ) {
      throw new Error(`Manual row ${i} is malformed`);
    }
    if (r.status !== "Not tested" && (!r.tester || !r.tool || !r.date)) {
      throw new Error(
        `Manual row ${r.id} records ${r.status} without tester, tool and date`,
      );
    }
    return {
      id: r.id,
      tester: r.tester,
      tool: r.tool,
      date: r.date,
      status: r.status as ManualPass["status"],
    };
  });
  const about =
    "about" in data && typeof data.about === "string" ? data.about : "";
  return { schemaVersion: 1, about, rows };
};

export const NOT_TESTED: ManualPass = {
  tester: null,
  tool: null,
  date: null,
  status: "Not tested",
};

export const manualFor = (
  table: ManualTable | null,
  id: string,
): ManualPass => {
  const row = table?.rows.find((r) => r.id === id);
  if (!row) return NOT_TESTED;
  return {
    tester: row.tester,
    tool: row.tool,
    date: row.date,
    status: row.status,
  };
};
