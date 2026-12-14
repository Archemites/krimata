import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  ViewTransitionInfo,
  provideRouter,
  withViewTransitions,
} from '@angular/router';

import { routes } from './app.routes';

registerLocaleData(localePt);

function getTabIndex(snapshot: ActivatedRouteSnapshot | null): number | null {
  let current = snapshot;
  while (current?.firstChild) {
    current = current.firstChild;
  }
  const index = current?.data?.['tabIndex'];
  return typeof index === 'number' ? index : null;
}

function onViewTransitionCreated(transitionInfo: ViewTransitionInfo): void {
  if (typeof document === 'undefined') {
    return;
  }

  const fromIndex = getTabIndex(transitionInfo.from);
  const toIndex = getTabIndex(transitionInfo.to);

  let direction: 'forward' | 'backward' | 'neutral' = 'neutral';
  if (fromIndex !== null && toIndex !== null && fromIndex !== toIndex) {
    direction = toIndex > fromIndex ? 'forward' : 'backward';
  }

  const root = document.documentElement;
  root.dataset['navDirection'] = direction;

  transitionInfo.transition.finished.finally(() => {
    delete root.dataset['navDirection'];
  });
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withViewTransitions({
        skipInitialTransition: true,
        onViewTransitionCreated,
      }),
    ),
    provideHttpClient(withFetch()),
    { provide: LOCALE_ID, useValue: 'pt-BR' },
  ],
};
