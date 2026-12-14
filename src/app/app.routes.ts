import { Routes } from '@angular/router';
import { AuditComponent } from './features/audit/audit.component';
import { CostCentersComponent } from './features/cost-centers/cost-centers.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { TransactionsComponent } from './features/transactions/transactions.component';
import { TriageComponent } from './features/triage/triage.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'visao-geral' },
  { path: 'visao-geral', component: DashboardComponent, title: 'Krimata — Visão Geral' },
  { path: 'lancamentos', component: TransactionsComponent, title: 'Krimata — Lançamentos' },
  { path: 'centros-de-custo', component: CostCentersComponent, title: 'Krimata — Centros de Custo' },
  { path: 'auditoria', component: AuditComponent, title: 'Krimata — Auditoria' },
  { path: 'importacao', component: TriageComponent, title: 'Krimata — Importação' },
  { path: 'dashboard', redirectTo: 'visao-geral' },
  { path: 'triage', redirectTo: 'importacao' },
  { path: '**', redirectTo: 'visao-geral' },
];
