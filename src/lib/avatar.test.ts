import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeAvatar, setMyAvatar, squareCrop } from './avatar';

const upload = vi.fn();
const remove = vi.fn();
const rpc = vi.fn();
vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    storage: { from: () => ({ upload: (...a: unknown[]) => upload(...a), remove: (...a: unknown[]) => remove(...a), getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn/${p}` } }) }) },
  },
}));

describe('avatar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    upload.mockResolvedValue({ error: null });
    remove.mockResolvedValue({ error: null });
    vi.spyOn(Date, 'now').mockReturnValue(1234);
  });

  it('crops the middle square', () => {
    expect(squareCrop(400, 300)).toEqual({ sx: 50, sy: 0, side: 300 });
    expect(squareCrop(300, 500)).toEqual({ sx: 0, sy: 100, side: 300 });
    expect(squareCrop(200, 200)).toEqual({ sx: 0, sy: 0, side: 200 });
  });

  it('uploads into my folder, saves it, and deletes the previous photo', async () => {
    rpc.mockResolvedValue({ data: 'u1/avatar-1.jpg', error: null });
    const path = await setMyAvatar('u1', new Blob(['x'], { type: 'image/jpeg' }));
    expect(path).toBe('u1/avatar-1234.jpg');
    expect(upload).toHaveBeenCalledWith('u1/avatar-1234.jpg', expect.any(Blob), { contentType: 'image/jpeg', upsert: false });
    expect(rpc).toHaveBeenCalledWith('set_my_avatar', { p_path: 'u1/avatar-1234.jpg' });
    expect(remove).toHaveBeenCalledWith(['u1/avatar-1.jpg']);
  });

  it('removes the new file again when saving fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Not a photo of this account' } });
    await expect(setMyAvatar('u1', new Blob(['x']))).rejects.toThrow('Not a photo of this account');
    expect(remove).toHaveBeenCalledWith(['u1/avatar-1234.jpg']);
  });

  it('removes my photo', async () => {
    rpc.mockResolvedValue({ data: 'u1/avatar-1.jpg', error: null });
    expect(await setMyAvatar('u1', null)).toBeNull();
    expect(upload).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('set_my_avatar', { p_path: null });
    expect(remove).toHaveBeenCalledWith(['u1/avatar-1.jpg']);
  });

  it('says when the migration has not been run', async () => {
    upload.mockResolvedValue({ error: { message: 'Bucket not found' } });
    await expect(setMyAvatar('u1', new Blob(['x']))).rejects.toThrow(/run the 20261127000035 migration/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('refuses huge files and files that are not images', async () => {
    await expect(makeAvatar({ size: 11 * 1024 * 1024 } as Blob)).rejects.toThrow(/larger than 10 MB/);
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('bad')));
    await expect(makeAvatar(new Blob(['not an image']))).rejects.toThrow(/not a photo/);
    vi.unstubAllGlobals();
  });
});
