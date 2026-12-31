import ExcelJS from 'exceljs';

export interface ExcelColumn<T> {
  header: string;
  key: keyof T & string;
  width?: number;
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
    sheet.addRow(row);
  }

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}

export async function parseExcelBuffer(
  buffer: Buffer,
  columnKeys: string[]
): Promise<Array<Record<string, string>>> {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  await workbook.xlsx.load(arrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const rows: Array<Record<string, string>> = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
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
    if (hasValue) rows.push(item);
  });
  return rows;
}
