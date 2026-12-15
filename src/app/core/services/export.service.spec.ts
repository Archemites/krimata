import { TestBed } from '@angular/core/testing';
import { Transaction } from '../models/ledger.models';
import {
  ANOMALY_STYLE,
  CURRENCY_NUM_FMT,
  DEFAULT_EXPORT_CONFIG,
  EXPORT_THEMES,
  ExportConfig,
  ExportService,
} from './export.service';

const SAMPLE_TRANSACTIONS: Transaction[] = [
  {
    id: 1,
    description: 'Mensalidade SaaS; Cliente "Horizonte"',
    amount: 18500,
    transactionType: 'IN',
    costCenterId: 4,
    costCenterName: 'Comercial & Marketing',
    occurredAt: '2026-12-10',
    hasAnomaly: false,
    anomalyReason: null,
  },
  {
    id: 2,
    description: 'PIX sem descrição',
    amount: 1850,
    transactionType: 'OUT',
    costCenterId: 3,
    costCenterName: 'Administrativo & RH',
    occurredAt: '2026-12-12',
    hasAnomaly: true,
    anomalyReason: 'Descrição genérica sem identificação de favorecido',
  },
  {
    id: 3,
    description: 'AWS Cloud Services / Infraestrutura: [Prod]*',
    amount: 1450.5,
    transactionType: 'OUT',
    costCenterId: 2,
    costCenterName: 'Tecnologia & Cloud: Produção / API?',
    occurredAt: '2026-12-11',
    hasAnomaly: false,
    anomalyReason: null,
  },
];

describe('ExportService', () => {
  let service: ExportService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ExportService);
  });

  it('builds CSV with UTF-8 BOM, semicolon delimiter, escaped quotes, visible columns, and totals row', () => {
    const config: ExportConfig = {
      ...DEFAULT_EXPORT_CONFIG,
      visibleColumns: ['occurredAt', 'description', 'amount'],
      includeTotals: true,
    };

    const csv = service.buildCsvContent(SAMPLE_TRANSACTIONS, config);
    expect(csv.startsWith('\uFEFF')).toBe(true);

    const lines = csv.slice(1).split('\r\n');
    expect(lines.length).toBe(5); // header + 3 rows + total
    expect(lines[0]).toBe('"Data";"Descrição";"Valor"');
    expect(lines[1]).toBe('2026-12-10;"Mensalidade SaaS; Cliente ""Horizonte""";18500,00');
    expect(lines[2]).toBe('2026-12-12;"PIX sem descrição";-1850,00');
    expect(lines[4]).toBe('"Total";;15199,50');
  });

  it('omits CSV totals row when includeTotals is false', () => {
    const config: ExportConfig = {
      ...DEFAULT_EXPORT_CONFIG,
      visibleColumns: ['occurredAt', 'amount'],
      includeTotals: false,
    };

    const csv = service.buildCsvContent(SAMPLE_TRANSACTIONS, config);
    const lines = csv.slice(1).split('\r\n');
    expect(lines.length).toBe(4); // header + 3 rows
  });

  it('builds single Consolidado worksheet with theme header, anomaly highlight, SUM formula, and BRL format', async () => {
    const config: ExportConfig = {
      themeColor: 'emerald',
      highlightAnomalies: true,
      groupByCostCenter: false,
      includeTotals: true,
      visibleColumns: ['occurredAt', 'description', 'amount', 'auditStatus'],
    };

    const workbook = await service.buildWorkbook(SAMPLE_TRANSACTIONS, config);
    expect(workbook.worksheets.map((ws) => ws.name)).toEqual(['Consolidado']);

    const sheet = workbook.getWorksheet('Consolidado')!;
    const headerRow = sheet.getRow(1);
    const headerFill = headerRow.getCell(1).fill as { fgColor?: { argb?: string } };
    expect(headerFill.fgColor?.argb).toBe(EXPORT_THEMES.emerald.headerBgArgb);
    expect(headerRow.getCell(1).font?.bold).toBe(true);
    expect(headerRow.getCell(1).font?.color?.argb).toBe('FFFFFFFF');

    // Row 2 (normal) should not have anomaly fill
    const normalFill = sheet.getRow(2).getCell(1).fill as { fgColor?: { argb?: string } } | undefined;
    expect(normalFill?.fgColor?.argb).toBeUndefined();

    // Row 3 (hasAnomaly === true) should have amber highlight
    const anomalyFill = sheet.getRow(3).getCell(2).fill as { fgColor?: { argb?: string } };
    expect(anomalyFill.fgColor?.argb).toBe(ANOMALY_STYLE.bgArgb);

    // Amount cell format
    const amountCell = sheet.getRow(2).getCell(3);
    expect(amountCell.numFmt).toBe(CURRENCY_NUM_FMT);
    expect(amountCell.value).toBe(18500);

    // Totals row (row 5)
    const totalRow = sheet.getRow(5);
    expect(totalRow.getCell(1).value).toBe('Total');
    const totalAmountCell = totalRow.getCell(3);
    expect(totalAmountCell.numFmt).toBe(CURRENCY_NUM_FMT);
    expect(totalAmountCell.value).toEqual({
      formula: 'SUM(C2:C4)',
      result: 15199.5,
    });

    const buffer = await workbook.xlsx.writeBuffer();
    expect(buffer.byteLength).toBeGreaterThan(0);
  }, 30_000);

  it('does not highlight anomaly rows when highlightAnomalies is false', async () => {
    const config: ExportConfig = {
      ...DEFAULT_EXPORT_CONFIG,
      highlightAnomalies: false,
    };

    const workbook = await service.buildWorkbook(SAMPLE_TRANSACTIONS, config);
    const sheet = workbook.getWorksheet('Consolidado')!;
    const row3Fill = sheet.getRow(3).getCell(1).fill as { fgColor?: { argb?: string } } | undefined;
    expect(row3Fill?.fgColor?.argb).toBeUndefined();
  }, 30_000);

  it('creates one sanitized sheet per cost center when groupByCostCenter is true', async () => {
    const config: ExportConfig = {
      ...DEFAULT_EXPORT_CONFIG,
      themeColor: 'slate',
      groupByCostCenter: true,
    };

    const workbook = await service.buildWorkbook(SAMPLE_TRANSACTIONS, config);
    const names = workbook.worksheets.map((ws) => ws.name);
    expect(names.length).toBe(4);
    expect(names[0]).toBe('Consolidado');
    expect(names).toContain('Administrativo & RH');
    expect(names).toContain('Comercial & Marketing');

    // Sanitized sheet name for 'Tecnologia & Cloud: Produção / API?' (no : / ? and <= 31 chars)
    const techSheetName = names.find((n) => n.startsWith('Tecnologia'))!;
    expect(techSheetName.length).toBeLessThanOrEqual(31);
    expect(techSheetName).not.toMatch(/[\\/?*[\]:]/);

    const headerFill = workbook.getWorksheet('Consolidado')!.getRow(1).getCell(1).fill as {
      fgColor?: { argb?: string };
    };
    expect(headerFill.fgColor?.argb).toBe(EXPORT_THEMES.slate.headerBgArgb);
  }, 30_000);
});
