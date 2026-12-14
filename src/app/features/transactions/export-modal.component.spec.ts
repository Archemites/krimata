import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { LOCALE_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Transaction } from '../../core/models/ledger.models';
import { EXPORT_THEMES, ExportService } from '../../core/services/export.service';
import { ExportModalComponent } from './export-modal.component';

registerLocaleData(localePt);

const TEST_TRANSACTIONS: Transaction[] = [
  {
    id: 1,
    description: 'Mensalidade SaaS',
    amount: 10000,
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
    amount: 1500,
    transactionType: 'OUT',
    costCenterId: 3,
    costCenterName: 'Administrativo & RH',
    occurredAt: '2026-12-12',
    hasAnomaly: true,
    anomalyReason: 'Descrição genérica',
  },
];

describe('ExportModalComponent', () => {
  let fixture: ComponentFixture<ExportModalComponent>;
  let exportService: ExportService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ExportModalComponent],
      providers: [{ provide: LOCALE_ID, useValue: 'pt-BR' }],
    }).compileComponents();

    exportService = TestBed.inject(ExportService);
    fixture = TestBed.createComponent(ExportModalComponent);
    fixture.componentRef.setInput('transactions', TEST_TRANSACTIONS);
    fixture.detectChanges();
  });

  it('renders reactive preview with default config, anomaly highlight, and SUM formula', () => {
    const el = fixture.nativeElement as HTMLElement;

    const headerTh = el.querySelector('.sheet-header-row th:nth-child(2)') as HTMLElement;
    expect(headerTh.style.background).toBeTruthy();

    expect(el.querySelectorAll('tbody tr.sheet-row-anomaly').length).toBe(1);
    expect(el.querySelector('.sheet-total-row')?.textContent).toContain('Total');
    expect(el.querySelector('.formula-pill')?.textContent?.trim()).toBe('=SUM(E2:E3)');
    expect(el.querySelectorAll('.sheet-tab').length).toBe(1);
  });

  it('updates theme color, anomaly highlighting, totals, and grouped tabs reactively', () => {
    const el = fixture.nativeElement as HTMLElement;

    // Switch theme to Esmeralda
    const emeraldBtn = Array.from(el.querySelectorAll('.theme-btn')).find((b) =>
      b.textContent?.includes('Esmeralda'),
    ) as HTMLButtonElement;
    emeraldBtn.click();
    fixture.detectChanges();

    const headerTh = el.querySelector('.sheet-header-row th:nth-child(2)') as HTMLElement;
    expect(headerTh.getAttribute('style')).toContain('rgb(6, 95, 70)');

    // Toggle off highlightAnomalies
    const checkboxes = el.querySelectorAll('.config-sidebar input[type="checkbox"]');
    const anomalyCheckbox = checkboxes[0] as HTMLInputElement;
    anomalyCheckbox.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('tbody tr.sheet-row-anomaly').length).toBe(0);

    // Toggle on groupByCostCenter and switch to second tab
    const groupCheckbox = checkboxes[1] as HTMLInputElement;
    groupCheckbox.click();
    fixture.detectChanges();

    const tabs = el.querySelectorAll('.sheet-tab');
    expect(tabs.length).toBe(3); // Consolidado + 2 cost centers
    (tabs[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.sheet-table tbody tr').length).toBe(1);

    // Toggle off includeTotals
    const totalsCheckbox = checkboxes[2] as HTMLInputElement;
    totalsCheckbox.click();
    fixture.detectChanges();
    expect(el.querySelector('.sheet-total-row')).toBeNull();
  });

  it('updates visible columns and prevents unchecking the last remaining column', () => {
    const el = fixture.nativeElement as HTMLElement;
    const allCheckboxes = Array.from(
      el.querySelectorAll('.config-sidebar input[type="checkbox"]'),
    ) as HTMLInputElement[];
    // First 3 checkboxes are options; remaining 7 are visible columns
    const columnCheckboxes = allCheckboxes.slice(3);
    expect(columnCheckboxes.length).toBe(7);

    // Uncheck first 6 columns
    for (let i = 0; i < 6; i++) {
      columnCheckboxes[i].click();
      fixture.detectChanges();
    }

    expect(el.querySelectorAll('.sheet-header-row th').length).toBe(2); // row-num + 1 column
    expect(columnCheckboxes[6].disabled).toBe(true);
    expect(EXPORT_THEMES.blue.label).toBe('Azul');
  });

  it('calls ExportService.exportToCsv and exportToXlsx with current transactions and config', async () => {
    const csvSpy = vi.spyOn(exportService, 'exportToCsv').mockImplementation(() => {});
    const xlsxSpy = vi.spyOn(exportService, 'exportToXlsx').mockResolvedValue();

    const el = fixture.nativeElement as HTMLElement;
    const csvBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Baixar .csv'),
    ) as HTMLButtonElement;
    const xlsxBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Baixar .xlsx'),
    ) as HTMLButtonElement;

    csvBtn.click();
    expect(csvSpy).toHaveBeenCalledTimes(1);
    expect(csvSpy.mock.calls[0][0]).toEqual(TEST_TRANSACTIONS);

    xlsxBtn.click();
    await fixture.whenStable();
    expect(xlsxSpy).toHaveBeenCalledTimes(1);
    expect(xlsxSpy.mock.calls[0][0]).toEqual(TEST_TRANSACTIONS);
  });

  it('applies closing state and emits closed after exit transition', async () => {
    vi.useFakeTimers();
    try {
      const closedSpy = vi.fn();
      fixture.componentInstance.closed.subscribe(closedSpy);

      const el = fixture.nativeElement as HTMLElement;
      const closeBtn = el.querySelector('button[aria-label="Fechar modal de exportação"]') as HTMLButtonElement;
      closeBtn.click();
      fixture.detectChanges();

      expect(el.querySelector('.modal-backdrop')?.classList.contains('closing')).toBe(true);
      expect(closedSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(180);
      expect(closedSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
