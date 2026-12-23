export type CleanupFn = () => void;

export class DisposableBag {
  private readonly cleanups: CleanupFn[] = [];
  private disposed = false;

  get isDisposed(): boolean {
    return this.disposed;
  }

  add(cleanup: CleanupFn): CleanupFn {
    if (this.disposed) {
      cleanup();
      return () => {};
    }
    this.cleanups.push(cleanup);
    return cleanup;
  }

  track<T extends { dispose: () => void }>(resource: T): T {
    this.add(() => resource.dispose());
    return resource;
  }

  listen<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (ev: WindowEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  listen<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    listener: (ev: DocumentEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (ev: HTMLElementEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  listen(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  listen(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void {
    target.addEventListener(type, listener, options);
    this.add(() => target.removeEventListener(type, listener, options));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (let i = this.cleanups.length - 1; i >= 0; i -= 1) {
      const fn = this.cleanups[i];
      if (!fn) continue;
      try {
        fn();
      } catch (error) {
        console.error('[DisposableBag] Cleanup error:', error);
      }
    }
    this.cleanups.length = 0;
  }
}
