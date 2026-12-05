import { describe, expect, it, vi } from 'vitest';
import { BufferSource } from './buffer-source';

const ARCHIVE_URL = 'https://tiles.maroonrides.app/cstat-abc.pmtiles';
const ARCHIVE = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);

function fetcherFor(body: Uint8Array, status = 200) {
  return vi.fn<typeof fetch>(async () => new Response(body.slice(), { status }));
}

describe('BufferSource', () => {
  it('returns the requested byte range', async () => {
    const source = new BufferSource(ARCHIVE_URL, fetcherFor(ARCHIVE));

    const { data } = await source.getBytes(2, 3);

    expect([...new Uint8Array(data)]).toEqual([2, 3, 4]);
  });

  it('downloads the archive once for any number of reads', async () => {
    const fetcher = fetcherFor(ARCHIVE);
    const source = new BufferSource(ARCHIVE_URL, fetcher);

    await Promise.all([source.getBytes(0, 2), source.getBytes(4, 2)]);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(ARCHIVE_URL);
  });

  it('keeps serving reads after a returned buffer is transferred', async () => {
    const source = new BufferSource(ARCHIVE_URL, fetcherFor(ARCHIVE));

    const first = await source.getBytes(0, 4);
    structuredClone(first.data, { transfer: [first.data] });
    const { data } = await source.getBytes(0, 4);

    expect([...new Uint8Array(data)]).toEqual([0, 1, 2, 3]);
  });

  it('rejects reads when the download fails', async () => {
    const source = new BufferSource(ARCHIVE_URL, fetcherFor(new Uint8Array(), 404));

    await expect(source.getBytes(0, 1)).rejects.toThrow('404');
  });

  it('downloads again on the next read after a failed download', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementation(async () => new Response(ARCHIVE.slice()));
    const source = new BufferSource(ARCHIVE_URL, fetcher);

    await expect(source.getBytes(0, 1)).rejects.toThrow('Failed to fetch');
    const { data } = await source.getBytes(1, 2);

    expect([...new Uint8Array(data)]).toEqual([1, 2]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keys the archive by its url so the map style can reference it', () => {
    expect(new BufferSource(ARCHIVE_URL, fetcherFor(ARCHIVE)).getKey()).toBe(ARCHIVE_URL);
  });
});
