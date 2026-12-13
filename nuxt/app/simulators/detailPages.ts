// PIP-794: the session detail page of each local game. Kept apart from the registry (the pages import the catalog,
// which reads the registry): only the session route imports this file.
import type { Component } from 'vue'

export const LOCAL_DETAIL_PAGES: Readonly<Record<string, () => Promise<Component | { default: Component }>>> = {
  iracing: () => import('~/components/pages/IracingSessionDetailPage.vue'),
  lmu: () => import('~/components/pages/IracingSessionDetailPage.vue'),
}
