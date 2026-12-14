import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LedgerApiService } from './core/services/ledger-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent {
  protected readonly api = inject(LedgerApiService);
  protected readonly title = signal('Krimata');

  protected refreshData(): void {
    void this.api.loadDashboard();
  }
}
