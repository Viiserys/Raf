import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';

// fake-indexeddb Node'un structuredClone'unu kullanır; jsdom Blob'u klonlanamaz.
// Gerçek tarayıcıdaki gibi davranması için Node Blob'u kullan.
(globalThis as any).Blob = NodeBlob;
