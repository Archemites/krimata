import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'visao-geral' },
  {
    path: 'visao-geral',
    loadComponent: () =>
      import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
    title: 'Krimata — Visão Geral',
    data: { tabIndex: 0 },
  },
  {
    path: 'lancamentos',
    loadComponent: () =>
      import('./features/transactions/transactions.component').then((m) => m.TransactionsComponent),
    title: 'Krimata — Lançamentos',
    data: { tabIndex: 1 },
  },
  {
    path: 'centros-de-custo',
    loadComponent: () =>
      import('./features/cost-centers/cost-centers.component').then((m) => m.CostCentersComponent),
    title: 'Krimata — Centros de Custo',
    data: { tabIndex: 2 },
  },
  {
    path: 'auditoria',
    loadComponent: () => import('./features/audit/audit.component').then((m) => m.AuditComponent),
    title: 'Krimata — Auditoria',
    data: { tabIndex: 3 },
  },
  {
    path: 'importacao',
    loadComponent: () => import('./features/triage/triage.component').then((m) => m.TriageComponent),
    title: 'Krimata — Importação',
    data: { tabIndex: 4 },
  },
  { path: 'dashboard', redirectTo: 'visao-geral' },
  { path: 'triage', redirectTo: 'importacao' },
  { path: '**', redirectTo: 'visao-geral' },
];
