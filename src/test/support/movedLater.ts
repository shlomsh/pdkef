/** A picked file that is moved, deleted or saved over on disk after it was added: set `gone` or `nowHolds` when it happens. */
export class MovedLater extends File {
  gone: 'NotFoundError' | 'NotReadableError' | null = null;
  /** Other bytes the file holds now, as a file saved over on disk. */
  nowHolds: ArrayBuffer | null = null;

  override async arrayBuffer(): Promise<ArrayBuffer> {
    if (this.gone) throw new DOMException('x', this.gone);
    return this.nowHolds ?? super.arrayBuffer();
  }

  // A browser refuses a piece of a gone file as it refuses the whole (checked in Chromium and WebKit).
  override slice(start?: number, end?: number, type?: string): Blob {
    const { gone } = this;
    const piece = super.slice(start, end, type);
    if (gone) piece.arrayBuffer = async () => { throw new DOMException('x', gone); };
    return piece;
  }
}
