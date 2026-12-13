import type { DownloadSnapshot } from './model';

function nextRead(snapshot: DownloadSnapshot) {
  if (!snapshot.available) return undefined;
  if (snapshot.items.some(item => item.state === 'downloading')) return 1_000;
  if (snapshot.items.some(item => item.state === 'queued' || item.state === 'waiting')) return 5_000;
  // Native WorkManager can change the store independently of the mounted screen.
  return 30_000;
}

export class DownloadMonitor {
  private visible = false;
  private revision = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;

  constructor(private read: () => Promise<DownloadSnapshot>, private publish: (value: DownloadSnapshot) => void,
    private failed: (error: unknown) => void) {}

  setVisible(visible: boolean) {
    if (visible === this.visible) return;
    this.visible = visible;
    void this.refresh();
  }

  acceptMutation(value: DownloadSnapshot) {
    if (!this.visible) return;
    ++this.revision;
    clearTimeout(this.timer);
    this.publish(value);
    const delay = nextRead(value);
    if (delay !== undefined) this.timer = setTimeout(() => { void this.refresh(); }, delay);
  }

  async refresh(): Promise<void> {
    const revision = ++this.revision;
    clearTimeout(this.timer);
    if (this.pending) await this.pending;
    if (!this.visible || revision !== this.revision) return;
    this.pending = this.readOnce(revision);
    try { await this.pending; }
    finally { this.pending = undefined; }
  }

  private async readOnce(revision: number) {
    let delay: number | undefined = 5_000;
    try {
      const value = await this.read();
      if (revision !== this.revision) return;
      this.publish(value);
      delay = nextRead(value);
    } catch (error) {
      if (revision === this.revision) this.failed(error);
    }
    if (delay !== undefined && revision === this.revision)
      this.timer = setTimeout(() => { void this.refresh(); }, delay);
  }
}
