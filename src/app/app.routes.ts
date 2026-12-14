import { Routes } from '@angular/router';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { TriageComponent } from './features/triage/triage.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: 'dashboard', component: DashboardComponent, title: 'LedgerOps AI — Dashboard' },
  { path: 'triage', component: TriageComponent, title: 'LedgerOps AI — Triagem IA' },
  { path: '**', redirectTo: 'dashboard' },
];
