import type { Route } from '$lib/data/types';
import { toggleFavorite } from '$lib/utils/prefs';
import { Preferences } from '@capacitor/preferences';

class FrontPageManager {
  favorites = $state<string[]>([]);
  selectedTab = $state('all');

  constructor() {
    this.load();
  }

  async load() {
    await this.loadDefaultGroup(); //only set once here since it only applies on-open
    await this.loadFavorites();
  }

  async loadDefaultGroup() {
    this.selectedTab = (await Preferences.get({ key: 'defaultGroup' })).value ?? 'all';
  }
  async loadFavorites() {
    this.favorites = JSON.parse((await Preferences.get({ key: 'favorites' })).value ?? '[]');
  }

  /** The routes under the selected tab. */
  shownRoutes(routes: Route[]): Route[] {
    if (this.selectedTab === 'all') return routes;
    return routes.filter(({ routeCode }) => this.isFavorite(routeCode));
  }

  isFavorite(routeCode: string) {
    return this.favorites.includes(routeCode);
  }

  async toggleFavorite(routeCode: string) {
    await toggleFavorite(routeCode);
    await this.loadFavorites();
  }
}

// Persist frontPageManager across Svelte HMRs
let frontPageManager: FrontPageManager;

if (import.meta.hot && import.meta.hot.data) {
  if (!import.meta.hot.data.frontPageManager) {
    import.meta.hot.data.frontPageManager = new FrontPageManager();
  }
  frontPageManager = import.meta.hot.data.frontPageManager;
} else {
  frontPageManager = new FrontPageManager();
}

export { frontPageManager };
