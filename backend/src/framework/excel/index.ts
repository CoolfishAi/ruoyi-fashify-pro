import { PassThrough } from 'node:stream';
import ExcelJS from 'exceljs';
import { BizError } from '@/framework/response/error-handler';

export interface ExcelColumn<T> {
  header: string;
  key: keyof T & string;
  width?: number;
}

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

function sanitizeExcelCell(val: unknown): unknown {
  if (typeof val === 'string' && FORMULA_TRIGGER_RE.test(val)) {
    return `'${val}`;
  }
  return val;
}

export function exportToExcelStream<T extends Record<string, unknown>>(
  sheetName: string,
  columns: ExcelColumn<T>[],
  rows: Iterable<T>
): PassThrough {
  const stream = new PassThrough();
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
    useSharedStrings: false,
  });
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width ?? 20,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1F5F9' },
  };
  headerRow.commit();

  void (async () => {
    try {
      for (const row of rows) {
        const safeRow: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          safeRow[k] = sanitizeExcelCell(v);
        }
        sheet.addRow(safeRow).commit();
      }
      sheet.commit();
      await workbook.commit();
    } catch (err) {
      stream.destroy(err instanceof Error ? err : new Error(String(err)));
    }
  })();

  return stream;
}

export async function exportToExcelBuffer<T extends Record<string, unknown>>(
  sheetName: string,
  columns: ExcelColumn<T>[],
  rows: T[]
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width ?? 20,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1F5F9' },
  };

  for (const row of rows) {
    const safeRow: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      safeRow[k] = sanitizeExcelCell(v);
    }
    sheet.addRow(safeRow);
  }

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}

export async function parseExcelBuffer(
  buffer: Buffer,
  columnKeys: string[],
  maxRows = 1000
): Promise<Array<Record<string, string>>> {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  await workbook.xlsx.load(arrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const rows: Array<Record<string, string>> = [];
  let exceeded = false;
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1 || exceeded) return;
    const item: Record<string, string> = {};
    let hasValue = false;
    columnKeys.forEach((key, idx) => {
      const cell = row.getCell(idx + 1);
      const raw = cell.value;
      const text =
        raw === null || raw === undefined
          ? ''
          : typeof raw === 'object' && 'text' in raw
            ? String((raw as { text: unknown }).text ?? '')
            : String(raw);
      item[key] = text.trim();
      if (item[key]) hasValue = true;
    });
    if (hasValue) {
      if (rows.length >= maxRows) {
        exceeded = true;
        return;
      }
      rows.push(item);
    }
  });
  if (exceeded) {
    throw new BizError(400, `单次最多导入 ${maxRows} 行数据`);
  }
  return rows;
}
