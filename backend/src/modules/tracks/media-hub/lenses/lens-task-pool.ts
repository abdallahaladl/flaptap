export enum LensTaskPriority {
  Interactive = 0,
  Detect = 1,
  Explain = 2,
  Recheck = 3,
}

interface QueuedTask {
  priority: LensTaskPriority;
  start: () => void;
}

/** Bounded, priority-ordered concurrency for model calls shared by every running extraction. */
export class LensTaskPool {
  private readonly queue: QueuedTask[] = [];
  private active = 0;

  constructor(private readonly limit: number) {}

  run<T>(priority: LensTaskPriority, task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.active += 1;
        task()
          .then(resolve, reject)
          .finally(() => {
            this.active -= 1;
            this.drain();
          });
      };
      const index = this.queue.findIndex((q) => q.priority > priority);
      const entry = { priority, start };
      if (index === -1) this.queue.push(entry);
      else this.queue.splice(index, 0, entry);
      this.drain();
    });
  }

  private drain(): void {
    while (this.active < this.limit && this.queue.length > 0) {
      this.queue.shift()!.start();
    }
  }
}
