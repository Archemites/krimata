import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { LedgerApiService } from './core/services/ledger-api.service';

const TAB_INDEX_BY_SEGMENT: Record<string, number> = {
  'visao-geral': 0,
  lancamentos: 1,
  'centros-de-custo': 2,
  auditoria: 3,
  importacao: 4,
};

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent {
  protected readonly api = inject(LedgerApiService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly title = signal('Krimata');
  protected readonly tabBar = viewChild<ElementRef<HTMLElement>>('tabBar');

  protected readonly indicatorReady = signal(false);
  protected readonly indicatorAnimated = signal(false);
  protected readonly indicatorTransform = signal('translateX(0px) scaleX(0)');
  protected readonly fallbackSlideDir = signal<'forward' | 'backward' | 'neutral' | null>(null);

  private lastTabIndex: number | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private measureRaf: number | null = null;

  constructor() {
    afterNextRender(() => {
      this.lastTabIndex = this.resolveTabIndexFromUrl(this.router.url);
      this.scheduleMeasure();

      const navEl = this.tabBar()?.nativeElement;
      let resizeObserver: ResizeObserver | null = null;
      if (navEl && typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => this.measureIndicator());
        resizeObserver.observe(navEl);
      }

      if (typeof document !== 'undefined' && 'fonts' in document) {
        void document.fonts.ready.then(() => this.measureIndicator());
      }

      const sub = this.router.events
        .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
        .subscribe((event) => {
          this.scheduleMeasure();
          this.triggerFallbackSlideIfNeeded(event.urlAfterRedirects);
        });

      this.destroyRef.onDestroy(() => {
        sub.unsubscribe();
        resizeObserver?.disconnect();
        if (this.fallbackTimer !== null) {
          clearTimeout(this.fallbackTimer);
        }
        if (this.measureRaf !== null && typeof cancelAnimationFrame !== 'undefined') {
          cancelAnimationFrame(this.measureRaf);
        }
      });
    });

    effect(() => {
      // Re-measure when tab badges appear/disappear and change tab widths
      this.api.summary().anomalyCount;
      this.api.reviewItems().length;
      if (this.indicatorReady()) {
        this.scheduleMeasure();
      }
    });
  }

  protected refreshData(): void {
    void this.api.loadDashboard();
  }

  private scheduleMeasure(): void {
    if (typeof requestAnimationFrame === 'undefined') {
      this.measureIndicator();
      return;
    }
    if (this.measureRaf !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.measureRaf);
    }
    this.measureRaf = requestAnimationFrame(() => {
      this.measureRaf = null;
      this.measureIndicator();
    });
  }

  private measureIndicator(): void {
    const navEl = this.tabBar()?.nativeElement;
    if (!navEl) {
      return;
    }
    const activeLink = navEl.querySelector<HTMLElement>('.tab-link.active');
    if (!activeLink) {
      return;
    }
    const left = activeLink.offsetLeft;
    const width = activeLink.offsetWidth;
    if (width <= 0) {
      return;
    }

    this.indicatorTransform.set(`translateX(${left}px) scaleX(${width})`);

    if (!this.indicatorReady()) {
      this.indicatorReady.set(true);
      if (typeof requestAnimationFrame !== 'undefined') {
        requestAnimationFrame(() => this.indicatorAnimated.set(true));
      } else {
        this.indicatorAnimated.set(true);
      }
    }
  }

  private resolveTabIndexFromUrl(url: string): number | null {
    const segment = url.split('?')[0].split('#')[0].split('/').filter(Boolean)[0] ?? '';
    return TAB_INDEX_BY_SEGMENT[segment] ?? null;
  }

  private triggerFallbackSlideIfNeeded(url: string): void {
    const nextIndex = this.resolveTabIndexFromUrl(url);
    const prevIndex = this.lastTabIndex;
    this.lastTabIndex = nextIndex;

    if (typeof document === 'undefined' || 'startViewTransition' in document) {
      return;
    }

    let direction: 'forward' | 'backward' | 'neutral' = 'neutral';
    if (prevIndex !== null && nextIndex !== null && prevIndex !== nextIndex) {
      direction = nextIndex > prevIndex ? 'forward' : 'backward';
    }

    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
    }
    this.fallbackSlideDir.set(null);
    const apply = () => {
      this.fallbackSlideDir.set(direction);
      this.fallbackTimer = setTimeout(() => {
        this.fallbackSlideDir.set(null);
        this.fallbackTimer = null;
      }, 260);
    };

    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(apply);
    } else {
      apply();
    }
  }
}
