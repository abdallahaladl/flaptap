import { AsyncLocalStorage } from 'async_hooks';

interface AiRequestStore {
  /** Looked up once, and only when an AI feature asks. */
  userId: () => string | null;
  lastModel?: string;
}

const storage = new AsyncLocalStorage<AiRequestStore>();

/**
 * Remembers whose request is running, so shared helpers such as word lookup use that
 * person's engine without every call passing the user along.
 */
export const aiRequestContext = {
  run<T>(findUserId: () => string | null, task: () => T): T {
    let known: string | null | undefined;
    return storage.run({ userId: () => (known === undefined ? (known = findUserId()) : known) }, task);
  },
  userId(explicit?: string | null): string | null {
    return explicit || storage.getStore()?.userId() || null;
  },
  /** The model that answered last inside this request, which may be a backup engine's. */
  get lastModel(): string {
    return storage.getStore()?.lastModel || '';
  },
  noteModel(model: string): void {
    const store = storage.getStore();
    if (store) store.lastModel = model;
  },
};
