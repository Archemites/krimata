import { Routes } from '@angular/router';
import { AuditComponent } from './pages/audit/audit.component';
import { DashboardComponent } from './pages/dashboard/dashboard.component';
import { TriageComponent } from './pages/triage/triage.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: 'dashboard', component: DashboardComponent, title: 'LedgerOps AI — Dashboard' },
  { path: 'triage', component: TriageComponent, title: 'LedgerOps AI — Triagem IA' },
  { path: 'audit', component: AuditComponent, title: 'LedgerOps AI — Auditoria' },
  { path: '**', redirectTo: 'dashboard' },
];
