import { createContext, useContext } from 'react';

export interface AppActions {
  /** autoOpen: içe aktarma tek belgeyle biterse belgeyi doğrudan aç (dosya ile açma). */
  openImport: (files?: File[], opts?: { autoOpen?: boolean }) => void;
  openSearch: () => void;
  /** İçe aktarma sırasında hedef klasör (kütüphanede açık klasör). */
  currentFolderId: string | null;
}

export const AppCtx = createContext<AppActions>({
  openImport: () => undefined,
  openSearch: () => undefined,
  currentFolderId: null,
});

export const useApp = () => useContext(AppCtx);
