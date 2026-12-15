import { Injectable } from '@angular/core';
import type { Workbook } from 'exceljs';

export const MAX_SPREADSHEET_FILE_SIZE_BYTES = 10 * 1024 * 1024;
export const MAX_ANALYSIS_CHARS = 38_000;
export const MAX_SCANNED_COLUMNS = 50;

export type SpreadsheetFileType = 'xlsx' | 'csv' | 'tsv';

export interface ParsedSheet {
  name: string;
  rawRows: string[][];
  detectedHeaderIndex: number;
  columnCount: number;
}

export interface ParsedSpreadsheet {
  fileName: string;
  fileSizeBytes: number;
  fileType: SpreadsheetFileType;
  sheets: ParsedSheet[];
}

export interface SerializedSheetResult {
  text: string;
  totalDataRows: number;
  includedRows: number;
  truncated: boolean;
}

const HEADER_KEYWORD_REGEX =
  /\b(data|date|dt|competencia|vencimento|descri|historico|hist|lancamento|memorando|titulo|nome|detalhe|observ|valor|amount|montante|total|tipo|type|credito|entrada|debito|saida|centro|custo|categoria)\b/i;

@Injectable({ providedIn: 'root' })
export class SpreadsheetParserService {
  async parseFile(file: File): Promise<ParsedSpreadsheet> {
    if (file.size === 0) {
      throw new Error('O arquivo selecionado está vazio.');
    }
    if (file.size > MAX_SPREADSHEET_FILE_SIZE_BYTES) {
      throw new Error('Arquivo muito grande. O limite máximo é 10 MB.');
    }

    const ext = this.getFileExtension(file.name);
    if (ext === 'xls') {
      throw new Error(
        'Formato .xls (Excel legado) não é suportado diretamente. Salve a planilha como .xlsx ou .csv e tente novamente.',
      );
    }
    if (ext !== 'xlsx' && ext !== 'csv' && ext !== 'tsv') {
      throw new Error('Formato não suportado. Envie uma planilha .xlsx, .csv ou .tsv.');
    }

    const buffer = await this.readFileAsArrayBuffer(file);
    if (ext === 'xlsx') {
      return this.parseXlsxBuffer(buffer, file.name, file.size);
    }
    return this.parseDelimitedBuffer(buffer, file.name, ext, file.size);
  }

  async parseXlsxBuffer(
    buffer: ArrayBuffer,
    fileName: string,
    fileSizeBytes = buffer.byteLength,
  ): Promise<ParsedSpreadsheet> {
    const WorkbookCtor = await this.loadWorkbookCtor();
    const workbook = new WorkbookCtor();
    await workbook.xlsx.load(buffer as unknown as Parameters<Workbook['xlsx']['load']>[0]);

    const sheets: ParsedSheet[] = [];

    for (const worksheet of workbook.worksheets) {
      const sparseRows: string[][] = [];
      let maxUsedCol = 0;

      worksheet.eachRow({ includeEmpty: false }, (row) => {
        const rowCells: string[] = [];
        let rowHasContent = false;

        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          if (colNumber > MAX_SCANNED_COLUMNS) {
            return;
          }
          const formatted = this.formatCellValue(cell.value);
          if (formatted.length > 0) {
            rowCells[colNumber - 1] = formatted;
            rowHasContent = true;
            if (colNumber > maxUsedCol) {
              maxUsedCol = colNumber;
            }
          }
        });

        if (rowHasContent) {
          sparseRows.push(rowCells);
        }
      });

      if (sparseRows.length === 0 || maxUsedCol === 0) {
        continue;
      }

      const normalizedRows = this.normalizeRowWidths(sparseRows, maxUsedCol);
      const columnCount = normalizedRows[0]?.length ?? 0;
      if (columnCount === 0) {
        continue;
      }

      sheets.push({
        name: worksheet.name || `Aba ${sheets.length + 1}`,
        rawRows: normalizedRows,
        detectedHeaderIndex: this.detectHeaderRowIndex(normalizedRows),
        columnCount,
      });
    }

    if (sheets.length === 0) {
      throw new Error('A planilha não contém linhas preenchidas para análise.');
    }

    return {
      fileName,
      fileSizeBytes,
      fileType: 'xlsx',
      sheets,
    };
  }

  parseDelimitedBuffer(
    buffer: ArrayBuffer,
    fileName: string,
    fileType: 'csv' | 'tsv',
    fileSizeBytes = buffer.byteLength,
  ): ParsedSpreadsheet {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      text = new TextDecoder('windows-1252').decode(buffer);
    }
    return this.parseDelimitedText(text, fileName, fileType, fileSizeBytes);
  }

  parseDelimitedText(
    text: string,
    fileName: string,
    fileType: 'csv' | 'tsv',
    fileSizeBytes = text.length,
  ): ParsedSpreadsheet {
    const cleanText = text.replace(/^\uFEFF/, '');
    if (cleanText.trim().length === 0) {
      throw new Error('O arquivo não contém linhas preenchidas para análise.');
    }

    const delimiter = fileType === 'tsv' ? '\t' : this.detectCsvDelimiter(cleanText);
    const parsedRows = this.parseRfc4180Rows(cleanText, delimiter)
      .map((row) => row.map((cell) => cell.trim()))
      .filter((row) => row.some((cell) => cell.length > 0));

    if (parsedRows.length === 0) {
      throw new Error('O arquivo não contém linhas preenchidas para análise.');
    }

    const maxCols = parsedRows.reduce((max, row) => Math.max(max, row.length), 0);
    const normalizedRows = this.normalizeRowWidths(parsedRows, maxCols);
    const columnCount = normalizedRows[0]?.length ?? 0;
    if (columnCount === 0) {
      throw new Error('O arquivo não contém linhas preenchidas para análise.');
    }

    const sheetName = fileName.replace(/\.[^.]+$/, '') || 'Planilha';

    return {
      fileName,
      fileSizeBytes,
      fileType,
      sheets: [
        {
          name: sheetName,
          rawRows: normalizedRows,
          detectedHeaderIndex: this.detectHeaderRowIndex(normalizedRows),
          columnCount,
        },
      ],
    };
  }

  getColumnHeaders(sheet: ParsedSheet, useHeaderRow: boolean): string[] {
    const count = sheet.columnCount;
    if (count <= 0) {
      return [];
    }

    const headerRow = useHeaderRow ? sheet.rawRows[sheet.detectedHeaderIndex] : undefined;
    const headers: string[] = [];
    for (let i = 0; i < count; i++) {
      const label = headerRow?.[i]?.trim();
      headers.push(label && label.length > 0 ? label : `Coluna ${this.columnIndexToLetter(i)}`);
    }
    return headers;
  }

  getDataRows(sheet: ParsedSheet, useHeaderRow: boolean): string[][] {
    if (useHeaderRow) {
      return sheet.rawRows.slice(sheet.detectedHeaderIndex + 1);
    }
    return sheet.rawRows;
  }

  serializeSheetForAnalysis(
    sheet: ParsedSheet,
    options: { useHeaderRow: boolean; selectedColumns: number[]; maxChars?: number },
  ): SerializedSheetResult {
    const validColumns = options.selectedColumns.filter(
      (idx) => Number.isInteger(idx) && idx >= 0 && idx < sheet.columnCount,
    );
    const dataRows = this.getDataRows(sheet, options.useHeaderRow);

    if (validColumns.length === 0) {
      return {
        text: '',
        totalDataRows: dataRows.length,
        includedRows: 0,
        truncated: false,
      };
    }

    const maxChars = options.maxChars ?? MAX_ANALYSIS_CHARS;
    const headers = this.getColumnHeaders(sheet, options.useHeaderRow);

    const lines: string[] = [];
    let currentLength = 0;

    if (options.useHeaderRow) {
      const headerLine = validColumns
        .map((idx) => this.sanitizeCellForSerialization(headers[idx] ?? ''))
        .join(' | ');
      lines.push(headerLine);
      currentLength = headerLine.length;
    }

    const nonEmptyDataLines: string[] = [];
    for (const row of dataRows) {
      const selectedCells = validColumns.map((idx) =>
        this.sanitizeCellForSerialization(row[idx] ?? ''),
      );
      if (selectedCells.every((cell) => cell.length === 0)) {
        continue;
      }
      nonEmptyDataLines.push(selectedCells.join(' | '));
    }

    let includedRows = 0;
    let truncated = false;

    for (const line of nonEmptyDataLines) {
      const addition = (lines.length > 0 ? 1 : 0) + line.length;
      if (currentLength + addition > maxChars) {
        truncated = true;
        break;
      }
      lines.push(line);
      currentLength += addition;
      includedRows += 1;
    }

    return {
      text: lines.join('\n'),
      totalDataRows: nonEmptyDataLines.length,
      includedRows,
      truncated,
    };
  }

  async downloadSampleSpreadsheet(): Promise<void> {
    const WorkbookCtor = await this.loadWorkbookCtor();
    const workbook = new WorkbookCtor();
    workbook.creator = 'Krimata';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Extrato Dezembro');
    sheet.columns = [
      { header: 'Data', key: 'data', width: 14 },
      { header: 'Descrição', key: 'descricao', width: 44 },
      { header: 'Tipo', key: 'tipo', width: 12 },
      { header: 'Valor', key: 'valor', width: 16 },
      { header: 'Observações', key: 'obs', width: 28 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true };

    const sampleRows = [
      {
        data: '2026-12-10',
        descricao: 'Recebimento Cliente Horizonte Ltda - Mensalidade SaaS',
        tipo: 'Entrada',
        valor: 18500.0,
        obs: 'Contrato recorrente',
      },
      {
        data: '2026-12-10',
        descricao: 'AWS Cloud Services - Fatura Mensal Infraestrutura',
        tipo: 'Saída',
        valor: 1450.0,
        obs: 'Infraestrutura produção',
      },
      {
        data: '2026-12-11',
        descricao: 'Transportadora Rápida Sul - Frete Lote #402',
        tipo: 'Saída',
        valor: 890.0,
        obs: 'Entrega região Sul',
      },
      {
        data: '2026-12-11',
        descricao: 'Transportadora Rápida Sul - Frete Lote #402',
        tipo: 'Saída',
        valor: 890.0,
        obs: 'Possível duplicidade',
      },
      {
        data: '2026-12-12',
        descricao: 'PIX diverso',
        tipo: 'Saída',
        valor: 1850.0,
        obs: 'Sem comprovante anexado',
      },
      {
        data: '2026-12-12',
        descricao: 'Google Ads - Campanha Aquisição Q4',
        tipo: 'Saída',
        valor: 2340.5,
        obs: 'Mídia paga',
      },
    ];

    for (const row of sampleRows) {
      sheet.addRow(row);
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'krimata-modelo-planilha.xlsx';
    link.click();
    URL.revokeObjectURL(url);
  }

  private async loadWorkbookCtor(): Promise<new () => Workbook> {
    const excelMod = (await import('exceljs')) as unknown as {
      Workbook?: new () => Workbook;
      default?: { Workbook?: new () => Workbook };
    };
    const WorkbookCtor = excelMod.Workbook ?? excelMod.default?.Workbook;
    if (!WorkbookCtor) {
      throw new Error('Não foi possível inicializar a biblioteca ExcelJS.');
    }
    return WorkbookCtor;
  }

  private getFileExtension(fileName: string): string {
    const dotIndex = fileName.lastIndexOf('.');
    if (dotIndex === -1 || dotIndex === fileName.length - 1) {
      return '';
    }
    return fileName.slice(dotIndex + 1).toLowerCase();
  }

  private readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
    if (typeof file.arrayBuffer === 'function') {
      return file.arrayBuffer();
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(reader.result);
        } else {
          reject(new Error('Não foi possível ler os bytes do arquivo.'));
        }
      };
      reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
      reader.readAsArrayBuffer(file);
    });
  }

  private formatCellValue(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) {
        return '';
      }
      const year = value.getUTCFullYear();
      const month = String(value.getUTCMonth() + 1).padStart(2, '0');
      const day = String(value.getUTCDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
    if (typeof value === 'number') {
      return Number.isFinite(value) ? Number(value.toFixed(6)).toString() : '';
    }
    if (typeof value === 'boolean') {
      return value ? 'Sim' : 'Não';
    }
    if (typeof value === 'string') {
      return value.trim();
    }
    if (typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if ('error' in record) {
        return '';
      }
      if ('result' in record) {
        return this.formatCellValue(record['result']);
      }
      if ('richText' in record && Array.isArray(record['richText'])) {
        return record['richText']
          .map((part) => (part && typeof part === 'object' ? String((part as { text?: unknown }).text ?? '') : ''))
          .join('')
          .trim();
      }
      if ('hyperlink' in record) {
        return String(record['text'] ?? record['hyperlink'] ?? '').trim();
      }
      if ('text' in record) {
        return String(record['text'] ?? '').trim();
      }
    }
    return String(value).trim();
  }

  private normalizeRowWidths(rows: string[][], maxCols: number): string[][] {
    const padded = rows.map((row) => {
      const next = new Array<string>(maxCols).fill('');
      for (let i = 0; i < maxCols; i++) {
        next[i] = (row[i] ?? '').trim();
      }
      return next;
    });

    let lastNonEmptyCol = -1;
    for (let col = maxCols - 1; col >= 0; col--) {
      if (padded.some((row) => row[col].length > 0)) {
        lastNonEmptyCol = col;
        break;
      }
    }

    if (lastNonEmptyCol < 0) {
      return [];
    }

    const targetWidth = lastNonEmptyCol + 1;
    return padded.map((row) => row.slice(0, targetWidth));
  }

  private detectHeaderRowIndex(rows: string[][]): number {
    const scanLimit = Math.min(rows.length, 10);
    for (let i = 0; i < scanLimit; i++) {
      const row = rows[i];
      const nonEmpty = row.filter((cell) => cell.length > 0);
      if (nonEmpty.length < 2) {
        continue;
      }
      const keywordMatches = nonEmpty.filter((cell) => {
        const normalized = cell
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return HEADER_KEYWORD_REGEX.test(normalized);
      }).length;
      if (keywordMatches >= 2) {
        return i;
      }
    }
    return 0;
  }

  private detectCsvDelimiter(text: string): string {
    const sampleLines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .slice(0, 10);

    if (sampleLines.length === 0) {
      return ';';
    }

    const candidates = [';', ',', '\t', '|'];
    let bestDelimiter = ';';
    let bestScore = -1;

    for (const delimiter of candidates) {
      const counts = sampleLines.map((line) => this.parseRfc4180Rows(line, delimiter)[0]?.length ?? 1);
      const multiColCounts = counts.filter((c) => c >= 2);
      if (multiColCounts.length === 0) {
        continue;
      }
      const firstCount = counts[0];
      const consistentLines = counts.filter((c) => c === firstCount && c >= 2).length;
      const score = consistentLines * 10 + multiColCounts.length;
      if (score > bestScore) {
        bestScore = score;
        bestDelimiter = delimiter;
      }
    }

    return bestDelimiter;
  }

  private parseRfc4180Rows(text: string, delimiter: string): string[][] {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            currentField += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          currentField += ch;
        }
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentField);
        currentField = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') {
          i += 1;
        }
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else if (ch === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else {
        currentField += ch;
      }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField);
      rows.push(currentRow);
    }

    return rows;
  }

  private sanitizeCellForSerialization(value: string): string {
    return value
      .replace(/[\r\n|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private columnIndexToLetter(index: number): string {
    let dividend = index + 1;
    let columnName = '';
    while (dividend > 0) {
      const modulo = (dividend - 1) % 26;
      columnName = String.fromCharCode(65 + modulo) + columnName;
      dividend = Math.floor((dividend - modulo) / 26);
    }
    return columnName;
  }
}
