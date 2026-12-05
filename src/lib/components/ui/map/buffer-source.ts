import type { RangeResponse, Source } from 'pmtiles';

/**
 * Downloads the whole archive in one request and serves every read from memory.
 * A range request per tile is slow through the native file server, and browsers don't cache range responses.
 */
export class BufferSource implements Source {
  readonly #url: string;
  readonly #bytes: Promise<ArrayBuffer>;

  constructor(url: string, fetcher: typeof fetch = fetch) {
    this.#url = url;
    this.#bytes = fetcher(url).then((response) => {
      if (!response.ok) throw new Error(`Basemap request failed: ${response.status}`);
      return response.arrayBuffer();
    });
  }

  getKey(): string {
    return this.#url;
  }

  // The map hands tile data to its worker, which empties the buffer it gets, so each read needs its own copy.
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const bytes = await this.#bytes;
    return { data: bytes.slice(offset, offset + length) };
  }
}
