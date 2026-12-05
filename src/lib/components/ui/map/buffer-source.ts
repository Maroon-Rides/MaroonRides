import type { RangeResponse, Source } from 'pmtiles';

/**
 * Downloads the whole archive in one request and serves every read from memory.
 * A range request per tile is slow through the native file server, and browsers don't cache range responses.
 */
export class BufferSource implements Source {
  readonly #url: string;
  readonly #fetcher: typeof fetch;
  #bytes: Promise<ArrayBuffer> | null = null;

  constructor(url: string, fetcher: typeof fetch = fetch) {
    this.#url = url;
    this.#fetcher = fetcher;
    this.#download().catch(() => {});
  }

  // Shares one download between reads, and lets the next read try again if it fails.
  #download(): Promise<ArrayBuffer> {
    if (this.#bytes) return this.#bytes;

    const bytes = this.#fetcher(this.#url).then((response) => {
      if (!response.ok) throw new Error(`Basemap request failed: ${response.status}`);
      return response.arrayBuffer();
    });
    this.#bytes = bytes;
    bytes.catch(() => {
      if (this.#bytes === bytes) this.#bytes = null;
    });

    return bytes;
  }

  getKey(): string {
    return this.#url;
  }

  // The map hands tile data to its worker, which empties the buffer it gets, so each read needs its own copy.
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const bytes = await this.#download();
    return { data: bytes.slice(offset, offset + length) };
  }
}
