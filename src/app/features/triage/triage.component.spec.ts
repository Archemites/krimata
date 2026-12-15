import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { LOCALE_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TriageComponent } from './triage.component';

registerLocaleData(localePt);

const MOCK_DASHBOARD_RESPONSE = {
  summary: { totalIn: 0, totalOut: 0, balance: 0, anomalyCount: 0 },
  costCenters: [
    { id: 1, name: 'Operações & Logística', monthlyBudget: 15000, spent: 0 },
    { id: 2, name: 'Tecnologia & Cloud', monthlyBudget: 12000, spent: 0 },
  ],
  recentTransactions: [],
};

describe('TriageComponent', () => {
  let fixture: ComponentFixture<TriageComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TriageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'pt-BR' },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TriageComponent);
    fixture.detectChanges();

    const dashReq = httpMock.expectOne('/api/dashboard');
    dashReq.flush(MOCK_DASHBOARD_RESPONSE);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('renders in spreadsheet mode by default with dropzone and allows switching to text mode', () => {
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.upload-dropzone')).toBeTruthy();
    expect(el.querySelector('#raw-ledger-input')).toBeFalsy();

    const textTab = Array.from(el.querySelectorAll('.mode-tab')).find((b) =>
      b.textContent?.includes('Texto / Extrato Livre'),
    ) as HTMLButtonElement;
    textTab.click();
    fixture.detectChanges();

    expect(el.querySelector('.upload-dropzone')).toBeFalsy();
    expect(el.querySelector('#raw-ledger-input')).toBeTruthy();
  });

  it('parses uploaded CSV, updates column/header controls, submits /api/analyze with source metadata, and renders review table', async () => {
    const el = fixture.nativeElement as HTMLElement;
    const csvContent =
      'Data;Descrição;Valor\n' +
      '2026-12-10;AWS Cloud Services;-1450,00\n' +
      '2026-12-11;PIX diverso;-500,00\n';

    const file = new File([csvContent], 'dezembro.csv', { type: 'text/csv' });
    const fileInput = el.querySelector('input[type="file"]') as HTMLInputElement;

    Object.defineProperty(fileInput, 'files', {
      value: [file],
      configurable: true,
    });
    fileInput.dispatchEvent(new Event('change'));

    // Wait for async file parsing
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();

    expect(el.querySelector('.spreadsheet-filename')?.textContent).toContain('dezembro.csv');
    expect(el.querySelectorAll('.col-chip').length).toBe(3);
    expect(el.querySelectorAll('.spreadsheet-card tbody tr').length).toBe(2);

    // Deselect two columns; the last remaining column chip must be disabled
    const chips = Array.from(el.querySelectorAll('.col-chip')) as HTMLButtonElement[];
    chips[0].click();
    chips[1].click();
    fixture.detectChanges();

    expect(chips[2].disabled).toBe(true);
    chips[2].click(); // should remain selected
    fixture.detectChanges();
    expect(chips[2].classList.contains('active')).toBe(true);

    // Re-enable first two columns
    chips[0].click();
    chips[1].click();
    fixture.detectChanges();

    // Toggle header row off and back on
    const headerCheckbox = el.querySelector(
      '.spreadsheet-controls input[type="checkbox"]',
    ) as HTMLInputElement;
    headerCheckbox.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.spreadsheet-card tbody tr').length).toBe(3);

    headerCheckbox.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.spreadsheet-card tbody tr').length).toBe(2);

    // Submit for AI analysis
    const analyzeBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Analisar Planilha com IA'),
    ) as HTMLButtonElement;
    analyzeBtn.click();
    fixture.detectChanges();

    const analyzeReq = httpMock.expectOne('/api/analyze');
    expect(analyzeReq.request.method).toBe('POST');
    expect(analyzeReq.request.body).toEqual({
      rawText: 'Data | Descrição | Valor\n2026-12-10 | AWS Cloud Services | -1450,00\n2026-12-11 | PIX diverso | -500,00',
      source: {
        fileName: 'dezembro.csv',
        sheetName: 'dezembro',
        rowCount: 2,
      },
    });

    analyzeReq.flush({
      items: [
        {
          description: 'AWS Cloud Services',
          amount: 1450,
          transactionType: 'OUT',
          suggestedCostCenterId: 2,
          suggestedCostCenterName: 'Tecnologia & Cloud',
          occurredAt: '2026-12-10',
          hasAnomaly: false,
          anomalyReason: null,
        },
        {
          description: 'PIX diverso',
          amount: 500,
          transactionType: 'OUT',
          suggestedCostCenterId: 1,
          suggestedCostCenterName: 'Operações & Logística',
          occurredAt: '2026-12-11',
          hasAnomaly: true,
          anomalyReason: 'Descrição vaga ou genérica',
        },
      ],
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: 320,
      usedFallback: false,
      warning: null,
    });

    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('app-review-table')).toBeTruthy();
    expect(el.querySelectorAll('app-review-table tbody tr').length).toBe(2);
  });

  it('displays an error banner when an unsupported .xls file is selected', async () => {
    const el = fixture.nativeElement as HTMLElement;
    const file = new File(['dummy'], 'legado.xls', { type: 'application/vnd.ms-excel' });
    const fileInput = el.querySelector('input[type="file"]') as HTMLInputElement;

    Object.defineProperty(fileInput, 'files', {
      value: [file],
      configurable: true,
    });
    fileInput.dispatchEvent(new Event('change'));

    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();

    const errorBanner = el.querySelector('.banner-error');
    expect(errorBanner?.textContent).toContain('Formato .xls (Excel legado)');
  });
});
