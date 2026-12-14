import { Injectable } from '@angular/core';
import type { Workbook, Worksheet } from 'exceljs';
import { Transaction } from '../models/ledger.models';

export type ExportThemeColor = 'slate' | 'blue' | 'emerald';

export type ExportColumnKey =
  | 'occurredAt'
  | 'description'
  | 'costCenterName'
  | 'transactionType'
  | 'amount'
  | 'auditStatus'
  | 'anomalyReason';

export interface ExportColumnDefinition {
  key: ExportColumnKey;
  label: string;
  width: number;
  align: 'left' | 'center' | 'right';
  isCurrency?: boolean;
}

export const EXPORT_COLUMNS: readonly ExportColumnDefinition[] = [
  { key: 'occurredAt', label: 'Data', width: 14, align: 'center' },
  { key: 'description', label: 'Descrição', width: 40, align: 'left' },
  { key: 'costCenterName', label: 'Centro de Custo', width: 26, align: 'left' },
  { key: 'transactionType', label: 'Tipo', width: 12, align: 'center' },
  { key: 'amount', label: 'Valor', width: 18, align: 'right', isCurrency: true },
  { key: 'auditStatus', label: 'Auditoria', width: 16, align: 'center' },
  { key: 'anomalyReason', label: 'Motivo', width: 34, align: 'left' },
] as const;

export interface ExportThemePreset {
  id: ExportThemeColor;
  label: string;
  headerBgHex: string;
  headerBgArgb: string;
  accentSoftHex: string;
  accentSoftArgb: string;
  borderHex: string;
  borderArgb: string;
}

export const EXPORT_THEMES: Record<ExportThemeColor, ExportThemePreset> = {
  slate: {
    id: 'slate',
    label: 'Ardósia',
    headerBgHex: '#1E293B',
    headerBgArgb: 'FF1E293B',
    accentSoftHex: '#F1F5F9',
    accentSoftArgb: 'FFF1F5F9',
    borderHex: '#CBD5E1',
    borderArgb: 'FFCBD5E1',
  },
  blue: {
    id: 'blue',
    label: 'Azul',
    headerBgHex: '#1E3A5F',
    headerBgArgb: 'FF1E3A5F',
    accentSoftHex: '#EEF3F8',
    accentSoftArgb: 'FFEEF3F8',
    borderHex: '#BFDBFE',
    borderArgb: 'FFBFDBFE',
  },
  emerald: {
    id: 'emerald',
    label: 'Esmeralda',
    headerBgHex: '#065F46',
    headerBgArgb: 'FF065F46',
    accentSoftHex: '#ECFDF5',
    accentSoftArgb: 'FFECFDF5',
    borderHex: '#A7F3D0',
    borderArgb: 'FFA7F3D0',
  },
};

export const ANOMALY_STYLE = {
  bgHex: '#FEF3C7',
  bgArgb: 'FFFEF3C7',
  textHex: '#92400E',
  textArgb: 'FF92400E',
  borderHex: '#FDE68A',
  borderArgb: 'FFFDE68A',
} as const;

export const CURRENCY_NUM_FMT = '"R$" #,##0.00';

export interface ExportConfig {
  themeColor: ExportThemeColor;
  highlightAnomalies: boolean;
  groupByCostCenter: boolean;
  includeTotals: boolean;
  visibleColumns: ExportColumnKey[];
}

export const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  themeColor: 'blue',
  highlightAnomalies: true,
  groupByCostCenter: false,
  includeTotals: true,
  visibleColumns: EXPORT_COLUMNS.map((c) => c.key),
};

export interface ExportSheetPlan {
  name: string;
  rawLabel: string;
  transactions: Transaction[];
  totalIn: number;
  totalOut: number;
  netTotal: number;
  anomalyCount: number;
}

@Injectable({ providedIn: 'root' })
export class ExportService {
  resolveColumns(visibleColumns: ExportColumnKey[]): ExportColumnDefinition[] {
    const selected = new Set(visibleColumns);
    return EXPORT_COLUMNS.filter((col) => selected.has(col.key));
  }

  getSignedAmount(tx: Transaction): number {
    return tx.transactionType === 'OUT' ? -Math.abs(tx.amount) : Math.abs(tx.amount);
  }

  columnNumberToLetter(colNumber: number): string {
    let dividend = colNumber;
    let columnName = '';
    while (dividend > 0) {
      const modulo = (dividend - 1) % 26;
      columnName = String.fromCharCode(65 + modulo) + columnName;
      dividend = Math.floor((dividend - modulo) / 26);
    }
    return columnName;
  }

  sanitizeSheetName(raw: string, usedLower: Set<string>): string {
    const cleaned = raw
      .replace(/[\\/?*[\]:]/g, ' ')
      .replace(/^'+|'+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const base = (cleaned || 'Sem Centro').slice(0, 31).trim() || 'Sem Centro';
    if (!usedLower.has(base.toLowerCase())) {
      usedLower.add(base.toLowerCase());
      return base;
    }

    let counter = 2;
    while (counter < 1000) {
      const suffix = ` (${counter})`;
      const candidate = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
      if (!usedLower.has(candidate.toLowerCase())) {
        usedLower.add(candidate.toLowerCase());
        return candidate;
      }
      counter += 1;
    }
    return base;
  }

  buildExportSheets(transactions: Transaction[], config: ExportConfig): ExportSheetPlan[] {
    const usedLower = new Set<string>(['consolidado']);
    const sheets: ExportSheetPlan[] = [
      this.createSheetPlan('Consolidado', 'Consolidado', transactions),
    ];

    if (!config.groupByCostCenter) {
      return sheets;
    }

    const groups = new Map<string, Transaction[]>();
    for (const tx of transactions) {
      const key = tx.costCenterName.trim() || 'Sem Centro de Custo';
      const existing = groups.get(key);
      if (existing) {
        existing.push(tx);
      } else {
        groups.set(key, [tx]);
      }
    }

    const sortedKeys = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    for (const rawLabel of sortedKeys) {
      const groupRows = groups.get(rawLabel) ?? [];
      const sanitized = this.sanitizeSheetName(rawLabel, usedLower);
      sheets.push(this.createSheetPlan(sanitized, rawLabel, groupRows));
    }

    return sheets;
  }

  buildCsvContent(transactions: Transaction[], config: ExportConfig): string {
    const columns = this.resolveColumns(config.visibleColumns);
    if (columns.length === 0 || transactions.length === 0) {
      return '';
    }

    const escapeCsv = (value: string): string => `"${value.replace(/"/g, '""')}"`;
    const header = columns.map((col) => escapeCsv(col.label)).join(';');

    const lines = transactions.map((tx) =>
      columns
        .map((col) => {
          switch (col.key) {
            case 'occurredAt':
              return tx.occurredAt;
            case 'description':
              return escapeCsv(tx.description);
            case 'costCenterName':
              return escapeCsv(tx.costCenterName);
            case 'transactionType':
              return tx.transactionType === 'IN' ? 'Entrada' : 'Saída';
            case 'amount':
              return this.getSignedAmount(tx).toFixed(2).replace('.', ',');
            case 'auditStatus':
              return tx.hasAnomaly ? 'Ocorrência' : 'Regular';
            case 'anomalyReason':
              return escapeCsv(tx.anomalyReason ?? '');
          }
        })
        .join(';'),
    );

    if (config.includeTotals) {
      const netTotal = transactions.reduce((acc, tx) => acc + this.getSignedAmount(tx), 0);
      const firstNonAmountIdx = columns.findIndex((c) => c.key !== 'amount');
      const totalCells = columns.map((col, idx) => {
        if (col.key === 'amount') {
          return netTotal.toFixed(2).replace('.', ',');
        }
        if (idx === firstNonAmountIdx) {
          return escapeCsv('Total');
        }
        return '';
      });
      lines.push(totalCells.join(';'));
    }

    return '\uFEFF' + [header, ...lines].join('\r\n');
  }

  async buildWorkbook(transactions: Transaction[], config: ExportConfig): Promise<Workbook> {
    const excelMod = (await import('exceljs')) as unknown as {
      Workbook?: new () => Workbook;
      default?: { Workbook?: new () => Workbook };
    };
    const WorkbookCtor = excelMod.Workbook ?? excelMod.default?.Workbook;
    if (!WorkbookCtor) {
      throw new Error('Não foi possível inicializar a biblioteca ExcelJS.');
    }

    const workbook = new WorkbookCtor();
    workbook.creator = 'Krimata';
    workbook.created = new Date();

    const columns = this.resolveColumns(config.visibleColumns);
    const theme = EXPORT_THEMES[config.themeColor];
    const sheets = this.buildExportSheets(transactions, config);

    for (const sheetPlan of sheets) {
      const worksheet = workbook.addWorksheet(sheetPlan.name, {
        views: [{ state: 'frozen', ySplit: 1 }],
      });
      this.populateWorksheet(worksheet, sheetPlan, columns, theme, config);
    }

    return workbook;
  }

  exportToCsv(transactions: Transaction[], config: ExportConfig): void {
    const csvContent = this.buildCsvContent(transactions, config);
    if (!csvContent) {
      return;
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    this.triggerDownload(blob, this.buildFilename('csv'));
  }

  async exportToXlsx(transactions: Transaction[], config: ExportConfig): Promise<void> {
    const columns = this.resolveColumns(config.visibleColumns);
    if (columns.length === 0 || transactions.length === 0) {
      return;
    }

    const workbook = await this.buildWorkbook(transactions, config);
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    this.triggerDownload(blob, this.buildFilename('xlsx'));
  }

  private createSheetPlan(
    name: string,
    rawLabel: string,
    transactions: Transaction[],
  ): ExportSheetPlan {
    let totalIn = 0;
    let totalOut = 0;
    let anomalyCount = 0;

    for (const tx of transactions) {
      if (tx.transactionType === 'IN') {
        totalIn += tx.amount;
      } else {
        totalOut += tx.amount;
      }
      if (tx.hasAnomaly) {
        anomalyCount += 1;
      }
    }

    return {
      name,
      rawLabel,
      transactions,
      totalIn,
      totalOut,
      netTotal: totalIn - totalOut,
      anomalyCount,
    };
  }

  private populateWorksheet(
    worksheet: Worksheet,
    sheetPlan: ExportSheetPlan,
    columns: ExportColumnDefinition[],
    theme: ExportThemePreset,
    config: ExportConfig,
  ): void {
    if (columns.length === 0) {
      return;
    }

    worksheet.columns = columns.map((col) => ({
      header: col.label,
      key: col.key,
      width: col.width,
    }));

    const headerRow = worksheet.getRow(1);
    headerRow.height = 26;
    headerRow.eachCell((cell, colNumber) => {
      const colDef = columns[colNumber - 1];
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: theme.headerBgArgb },
      };
      cell.font = {
        bold: true,
        color: { argb: 'FFFFFFFF' },
        size: 11,
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colDef?.align ?? 'left',
      };
      cell.border = {
        bottom: { style: 'thin', color: { argb: theme.borderArgb } },
      };
    });

    for (const tx of sheetPlan.transactions) {
      const rowValues: Record<string, string | number> = {};
      for (const col of columns) {
        rowValues[col.key] = this.getCellValue(tx, col.key);
      }

      const row = worksheet.addRow(rowValues);
      row.height = 21;

      const isAnomalyHighlighted = config.highlightAnomalies && tx.hasAnomaly;
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const colDef = columns[colNumber - 1];
        if (!colDef) {
          return;
        }

        cell.alignment = {
          vertical: 'middle',
          horizontal: colDef.align,
        };
        cell.border = {
          bottom: {
            style: 'thin',
            color: { argb: isAnomalyHighlighted ? ANOMALY_STYLE.borderArgb : 'FFE5E7EB' },
          },
        };

        if (isAnomalyHighlighted) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: ANOMALY_STYLE.bgArgb },
          };
        }

        if (colDef.key === 'amount') {
          cell.numFmt = CURRENCY_NUM_FMT;
          cell.font = {
            color: { argb: tx.transactionType === 'IN' ? 'FF047857' : 'FFB91C1C' },
            bold: isAnomalyHighlighted,
          };
        } else if (
          isAnomalyHighlighted &&
          (colDef.key === 'auditStatus' || colDef.key === 'anomalyReason')
        ) {
          cell.font = {
            bold: true,
            color: { argb: ANOMALY_STYLE.textArgb },
          };
        } else {
          cell.font = {
            color: { argb: 'FF0F172A' },
          };
        }
      });
    }

    if (config.includeTotals && sheetPlan.transactions.length > 0) {
      const lastDataRow = sheetPlan.transactions.length + 1;
      const amountIdx = columns.findIndex((c) => c.key === 'amount');
      const firstNonAmountIdx = columns.findIndex((c) => c.key !== 'amount');

      const totalRowValues = columns.map((col, idx) => {
        if (col.key === 'amount') {
          const colLetter = this.columnNumberToLetter(idx + 1);
          return {
            formula: `SUM(${colLetter}2:${colLetter}${lastDataRow})`,
            result: sheetPlan.netTotal,
          };
        }
        if (idx === firstNonAmountIdx) {
          return 'Total';
        }
        return '';
      });

      const totalRow = worksheet.addRow(totalRowValues);
      totalRow.height = 24;
      totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const colDef = columns[colNumber - 1];
        if (!colDef) {
          return;
        }

        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: theme.accentSoftArgb },
        };
        cell.border = {
          top: { style: 'medium', color: { argb: theme.headerBgArgb } },
          bottom: { style: 'thin', color: { argb: theme.borderArgb } },
        };
        cell.alignment = {
          vertical: 'middle',
          horizontal: colDef.align,
        };

        if (colNumber - 1 === amountIdx) {
          cell.numFmt = CURRENCY_NUM_FMT;
          cell.font = {
            bold: true,
            color: { argb: sheetPlan.netTotal >= 0 ? 'FF047857' : 'FFB91C1C' },
          };
        } else {
          cell.font = {
            bold: true,
            color: { argb: 'FF0F172A' },
          };
        }
      });
    }

    worksheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columns.length },
    };
  }

  private getCellValue(tx: Transaction, key: ExportColumnKey): string | number {
    switch (key) {
      case 'occurredAt':
        return tx.occurredAt;
      case 'description':
        return tx.description;
      case 'costCenterName':
        return tx.costCenterName;
      case 'transactionType':
        return tx.transactionType === 'IN' ? 'Entrada' : 'Saída';
      case 'amount':
        return this.getSignedAmount(tx);
      case 'auditStatus':
        return tx.hasAnomaly ? 'Ocorrência' : 'Regular';
      case 'anomalyReason':
        return tx.anomalyReason ?? '';
    }
  }

  private buildFilename(ext: 'csv' | 'xlsx'): string {
    return `krimata-lancamentos-${new Date().toISOString().slice(0, 10)}.${ext}`;
  }

  private triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }
}
