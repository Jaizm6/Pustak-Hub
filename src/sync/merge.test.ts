import { describe, it, expect } from 'vitest';
import { mergeItems, SyncableItem } from './merge';

interface TestBook extends SyncableItem {
  title: string;
  author?: string;
  notes?: string;
}

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('mergeItems', () => {
  it('new on remote: adds remote-only item to toSaveLocal', () => {
    const remote: TestBook[] = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        title: 'Dune',
        author: 'Frank Herbert',
        updatedAt: 20_000,
        deletedAt: null,
      },
    ];

    const res = mergeItems<TestBook>([], remote, 10_000);

    expect(res.toSaveLocal).toHaveLength(1);
    expect(res.toSaveLocal[0].title).toBe('Dune');
    expect(res.toUploadRemote).toHaveLength(0);
    expect(res.conflictCopies).toHaveLength(0);
  });

  it('new on local: adds local-only item to toUploadRemote', () => {
    const local: TestBook[] = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        title: 'Foundation',
        author: 'Isaac Asimov',
        updatedAt: 20_000,
        deletedAt: null,
      },
    ];

    const res = mergeItems<TestBook>(local, [], 10_000);

    expect(res.toUploadRemote).toHaveLength(1);
    expect(res.toUploadRemote[0].title).toBe('Foundation');
    expect(res.toSaveLocal).toHaveLength(0);
    expect(res.conflictCopies).toHaveLength(0);
  });

  it('edited both sides: keeps newest as main and creates conflict copy for older', () => {
    const id = '33333333-3333-4333-8333-333333333333';
    const local: TestBook[] = [
      { id, title: 'Hyperion', notes: 'Local edit', updatedAt: 20_000, deletedAt: null },
    ];
    const remote: TestBook[] = [
      { id, title: 'Hyperion', notes: 'Remote edit', updatedAt: 25_000, deletedAt: null },
    ];

    const res = mergeItems<TestBook>(local, remote, 10_000);

    expect(res.toSaveLocal).toHaveLength(1);
    expect(res.toSaveLocal[0].id).toBe(id);
    expect(res.toSaveLocal[0].notes).toBe('Remote edit');
    expect(res.toUploadRemote).toHaveLength(0);
    expect(res.conflictCopies).toHaveLength(1);
    expect(res.conflictCopies[0].id).not.toBe(id);
    expect(res.conflictCopies[0].id).toMatch(UUID_V4_RE);
    expect(res.conflictCopies[0].title).toBe('Hyperion (conflict)');
    expect(res.conflictCopies[0].notes).toBe('Local edit');
    expect(res.conflictCopies[0].deletedAt).toBeNull();
  });

  it('deleted local / edited remote: tombstone beats older edit, loses to newer edit', () => {
    const id1 = '44444444-4444-4444-8444-444444444444';
    const id2 = '55555555-5555-4555-8555-555555555555';

    const local: TestBook[] = [
      { id: id1, title: 'Old Remote Edit', updatedAt: 25_000, deletedAt: 25_000 },
      { id: id2, title: 'New Remote Edit', updatedAt: 15_000, deletedAt: 15_000 },
    ];
    const remote: TestBook[] = [
      { id: id1, title: 'Old Remote Edit (v2)', updatedAt: 20_000, deletedAt: null },
      { id: id2, title: 'New Remote Edit (v2)', updatedAt: 25_000, deletedAt: null },
    ];

    const res = mergeItems<TestBook>(local, remote, 10_000);

    expect(res.toUploadRemote.map((b) => b.id)).toEqual([id1]);
    expect(res.toUploadRemote[0].deletedAt).toBe(25_000);
    expect(res.toSaveLocal.map((b) => b.id)).toEqual([id2]);
    expect(res.toSaveLocal[0].deletedAt).toBeNull();
    expect(res.toSaveLocal[0].title).toBe('New Remote Edit (v2)');
    expect(res.conflictCopies).toHaveLength(0);
  });

  it('deleted remote / edited local: tombstone beats older edit, loses to newer edit', () => {
    const id1 = '66666666-6666-4666-8666-666666666666';
    const id2 = '77777777-7777-4777-8777-777777777777';

    const local: TestBook[] = [
      { id: id1, title: 'Old Local Edit (v2)', updatedAt: 20_000, deletedAt: null },
      { id: id2, title: 'New Local Edit (v2)', updatedAt: 25_000, deletedAt: null },
    ];
    const remote: TestBook[] = [
      { id: id1, title: 'Old Local Edit', updatedAt: 25_000, deletedAt: 25_000 },
      { id: id2, title: 'New Local Edit', updatedAt: 15_000, deletedAt: 15_000 },
    ];

    const res = mergeItems<TestBook>(local, remote, 10_000);

    expect(res.toSaveLocal.map((b) => b.id)).toEqual([id1]);
    expect(res.toSaveLocal[0].deletedAt).toBe(25_000);
    expect(res.toUploadRemote.map((b) => b.id)).toEqual([id2]);
    expect(res.toUploadRemote[0].deletedAt).toBeNull();
    expect(res.toUploadRemote[0].title).toBe('New Local Edit (v2)');
    expect(res.conflictCopies).toHaveLength(0);
  });

  it('identical items and <2s clock noise produce no changes', () => {
    const id1 = '88888888-8888-4888-8888-888888888888';
    const id2 = '99999999-9999-4999-8999-999999999999';

    const local: TestBook[] = [
      { id: id1, title: 'Same Book', author: 'Author', updatedAt: 10_000, deletedAt: null },
      { id: id2, title: 'Clock Skew', notes: 'A', updatedAt: 10_000, deletedAt: null },
    ];
    const remote: TestBook[] = [
      { id: id1, title: 'Same Book', author: 'Author', updatedAt: 10_000, deletedAt: null },
      { id: id2, title: 'Clock Skew', notes: 'B', updatedAt: 11_500, deletedAt: null },
    ];

    const res = mergeItems<TestBook>(local, remote, 10_000);

    expect(res.toSaveLocal).toHaveLength(0);
    expect(res.toUploadRemote).toHaveLength(0);
    expect(res.conflictCopies).toHaveLength(0);
  });

  it('remote JSON missing fields normalizes safely without mutating inputs', () => {
    const existingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const local: TestBook[] = [
      { id: existingId, title: 'Local Complete', author: 'Writer', updatedAt: 20_000, deletedAt: null },
    ];
    const remote: Array<Partial<TestBook>> = [
      { id: existingId, title: 'Remote Partial' }, // missing updatedAt & deletedAt
      { title: 'Remote Without Id Or Timestamps' }, // missing id, updatedAt, deletedAt
    ];

    const localSnapshot = JSON.stringify(local);
    const remoteSnapshot = JSON.stringify(remote);

    const res = mergeItems<TestBook>(local, remote, 10_000);

    // Local wins over remote record missing updatedAt (normalized to 0)
    expect(res.toUploadRemote).toHaveLength(1);
    expect(res.toUploadRemote[0].id).toBe(existingId);

    // Remote record missing id/updatedAt/deletedAt gets safe defaults and is saved locally
    expect(res.toSaveLocal).toHaveLength(1);
    expect(res.toSaveLocal[0].id).toMatch(UUID_V4_RE);
    expect(res.toSaveLocal[0].updatedAt).toBe(0);
    expect(res.toSaveLocal[0].deletedAt).toBeNull();
    expect(res.toSaveLocal[0].title).toBe('Remote Without Id Or Timestamps');
    expect(res.conflictCopies).toHaveLength(0);

    // Pure function: inputs are untouched
    expect(JSON.stringify(local)).toBe(localSnapshot);
    expect(JSON.stringify(remote)).toBe(remoteSnapshot);
  });
});
