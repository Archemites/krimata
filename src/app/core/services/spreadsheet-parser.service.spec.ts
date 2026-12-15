import { TestBed } from '@angular/core/testing';
import { Workbook } from 'exceljs';
import {
  MAX_SPREADSHEET_FILE_SIZE_BYTES,
  SpreadsheetParserService,
} from './spreadsheet-parser.service';

function encodeWindows1252(text: string): ArrayBuffer {
  const map: Record<string, number> = {
    ç: 0xe7,
    Ç: 0xc7,
    ã: 0xe3,
    Ã: 0xc3,
    õ: 0xf5,
    Õ: 0xd5,
    á: 0xe1,
    é: 0xe9,
    í: 0xed,
    ó: 0xf3,
    ú: 0xfa,
    ê: 0xea,
  };
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    bytes[i] = map[ch] ?? ch.charCodeAt(0);
  }
  return bytes.buffer;
}

describe('SpreadsheetParserService', () => {
  let service: SpreadsheetParserService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SpreadsheetParserService);
  });

  it('parses a multi-sheet XLSX buffer with UTC dates, formulas, rich text, and empty trailing columns', async () => {
    const wb = new Workbook();
    const sheet1 = wb.addWorksheet('Dezembro');
    sheet1.addRow(['Data', 'Descrição', 'Valor', '']);
    sheet1.addRow([
      new Date(Date.UTC(2026, 11, 10)),
      { richText: [{ text: 'AWS ' }, { text: 'Cloud Services' }] },
      { formula: '1000+450.5', result: 1450.5 },
      '',
    ]);
    sheet1.addRow([new Date(Date.UTC(2026, 11, 11)), 'Recebimento SaaS', 18500, '']);

    const sheet2 = wb.addWorksheet('Resumo');
    sheet2.addRow(['Categoria', 'Total']);
    sheet2.addRow(['Cloud', 1450.5]);

    const rawBuffer = await wb.xlsx.writeBuffer();
    const arrayBuffer = rawBuffer instanceof ArrayBuffer
      ? rawBuffer
      : (rawBuffer as Uint8Array).slice().buffer;

    const parsed = await service.parseXlsxBuffer(arrayBuffer, 'extrato-dez.xlsx');

    expect(parsed.fileName).toBe('extrato-dez.xlsx');
    expect(parsed.fileType).toBe('xlsx');
    expect(parsed.sheets.length).toBe(2);

    const first = parsed.sheets[0];
    expect(first.name).toBe('Dezembro');
    expect(first.columnCount).toBe(3);
    expect(first.detectedHeaderIndex).toBe(0);
    expect(first.rawRows[1]).toEqual(['2026-12-10', 'AWS Cloud Services', '1450.5']);
    expect(first.rawRows[2]).toEqual(['2026-12-11', 'Recebimento SaaS', '18500']);

    expect(parsed.sheets[1].name).toBe('Resumo');
    expect(parsed.sheets[1].rawRows[1]).toEqual(['Cloud', '1450.5']);
  });

  it('parses semicolon-delimited CSV with UTF-8 BOM and quoted fields', () => {
    const csv =
      '\uFEFFData;Descrição;Valor\r\n' +
      '2026-12-10;"Mensalidade; Cliente ""Horizonte""";18500,00\r\n' +
      '2026-12-11;"PIX diverso";-890,00\r\n';
    const buffer = new TextEncoder().encode(csv).buffer;

    const parsed = service.parseDelimitedBuffer(buffer, 'extrato.csv', 'csv');

    expect(parsed.fileType).toBe('csv');
    expect(parsed.sheets.length).toBe(1);
    expect(parsed.sheets[0].detectedHeaderIndex).toBe(0);
    expect(parsed.sheets[0].rawRows).toEqual([
      ['Data', 'Descrição', 'Valor'],
      ['2026-12-10', 'Mensalidade; Cliente "Horizonte"', '18500,00'],
      ['2026-12-11', 'PIX diverso', '-890,00'],
    ]);
  });

  it('falls back to Windows-1252 decoding for ANSI CSV exports', () => {
    const ansiBuffer = encodeWindows1252(
      'Data;Descrição;Centro de Custo;Valor\n2026-12-12;Manutenção elétrica;Operações;450,00',
    );

    const parsed = service.parseDelimitedBuffer(ansiBuffer, 'ansi.csv', 'csv');

    expect(parsed.sheets[0].rawRows[0]).toEqual([
      'Data',
      'Descrição',
      'Centro de Custo',
      'Valor',
    ]);
    expect(parsed.sheets[0].rawRows[1][1]).toBe('Manutenção elétrica');
    expect(parsed.sheets[0].rawRows[1][2]).toBe('Operações');
  });

  it('rejects unsupported extensions, legacy .xls, empty files, and oversized files', async () => {
    const emptyFile = new File([], 'vazio.csv', { type: 'text/csv' });
    await expect(service.parseFile(emptyFile)).rejects.toThrow('O arquivo selecionado está vazio.');

    const xlsFile = new File(['abc'], 'antigo.xls', { type: 'application/vnd.ms-excel' });
    await expect(service.parseFile(xlsFile)).rejects.toThrow('Formato .xls (Excel legado)');

    const pdfFile = new File(['%PDF-1.4'], 'fatura.pdf', { type: 'application/pdf' });
    await expect(service.parseFile(pdfFile)).rejects.toThrow('Formato não suportado');

    const oversizedFile = {
      name: 'grande.xlsx',
      size: MAX_SPREADSHEET_FILE_SIZE_BYTES + 1,
    } as File;
    await expect(service.parseFile(oversizedFile)).rejects.toThrow('O limite máximo é 10 MB.');
  });

  it('serializes selected columns, strips pipes/newlines, skips empty rows, and reports truncation', () => {
    const sheet = {
      name: 'Lancamentos',
      detectedHeaderIndex: 0,
      columnCount: 3,
      rawRows: [
        ['Data', 'Descrição', 'Valor'],
        ['2026-12-10', 'Linha 1 | com\nquebra', '100,00'],
        ['', '', ''],
        ['2026-12-11', 'Linha 2', '200,00'],
        ['2026-12-12', 'Linha 3', '300,00'],
      ],
    };

    const full = service.serializeSheetForAnalysis(sheet, {
      useHeaderRow: true,
      selectedColumns: [0, 2],
    });
    expect(full.totalDataRows).toBe(3);
    expect(full.includedRows).toBe(3);
    expect(full.truncated).toBe(false);
    expect(full.text).toBe(
      ['Data | Valor', '2026-12-10 | 100,00', '2026-12-11 | 200,00', '2026-12-12 | 300,00'].join(
        '\n',
      ),
    );

    const noHeader = service.serializeSheetForAnalysis(sheet, {
      useHeaderRow: false,
      selectedColumns: [1],
      maxChars: 30,
    });
    expect(noHeader.totalDataRows).toBe(4);
    expect(noHeader.includedRows).toBe(2);
    expect(noHeader.truncated).toBe(true);
    expect(noHeader.text).toBe('Descrição\nLinha 1 com quebra');
  });
});
