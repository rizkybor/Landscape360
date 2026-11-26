import { supabase } from './supabaseClient';

// Profile photo (20261127000035_profile_avatar.sql): a square JPEG in the public "avatars"
// bucket, in the account's own folder; profiles.avatar_path points at it and only changes
// through set_my_avatar(), which returns the previous file so it can be deleted here.

export const AVATAR_BUCKET = 'avatars';
// Kept small: it is only ever shown as a small circle (at most 96 px, 2x for sharp screens)
/** Width and height of the stored photo (px) */
export const AVATAR_SIDE = 256;
/** The bucket's limit (keep in sync with the migration); a 256 px JPEG is usually 15–40 KB */
export const AVATAR_MAX_BYTES = 100 * 1024;
/** Larger picked files are refused before reading them */
export const AVATAR_PICK_MAX_BYTES = 10 * 1024 * 1024;

const MISSING = /PGRST202|PGRST204|PGRST205|42703|42P01|could not find|does not exist|bucket not found/i;
const fail = (message: string, code?: string) =>
  new Error(MISSING.test(`${code ?? ''} ${message}`) ? 'Profile photos are not set up yet (run the 20261127000035 migration)' : message);

export const avatarUrl = (path: string) => supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;

/** The middle square of an image (where a face usually is), as size × size */
export const squareCrop = (width: number, height: number) => {
  const side = Math.min(width, height);
  return { sx: Math.round((width - side) / 2), sy: Math.round((height - side) / 2), side };
};

/** A picked image as the stored photo: the middle square, at most AVATAR_SIDE, JPEG */
export const makeAvatar = async (file: Blob): Promise<Blob> => {
  if (file.size > AVATAR_PICK_MAX_BYTES) throw new Error('This photo is larger than 10 MB. Pick a smaller one.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This file is not a photo the browser can read (use JPEG, PNG or WebP).');
  }
  const { sx, sy, side } = squareCrop(bitmap.width, bitmap.height);
  const out = Math.min(AVATAR_SIDE, side);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  // White behind transparent PNGs (JPEG has no transparency)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out);
  bitmap.close();
  for (const quality of [0.8, 0.7, 0.6, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= AVATAR_MAX_BYTES) return blob;
  }
  throw new Error('This photo is too large even after compressing it.');
};

/** My photo's path, or null (none yet, or the migration has not been run) */
export const fetchMyAvatarPath = async (userId: string): Promise<string | null> => {
  const { data, error } = await supabase.from('profiles').select('avatar_path').eq('id', userId).maybeSingle();
  if (error) return null;
  return (data?.avatar_path as string | null) ?? null;
};

/** Sets (a picked photo) or removes (null) my photo; returns the new path */
export const setMyAvatar = async (userId: string, photo: Blob | null): Promise<string | null> => {
  let path: string | null = null;
  if (photo) {
    path = `${userId}/avatar-${Date.now()}.jpg`;
    const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, photo, { contentType: 'image/jpeg', upsert: false });
    if (error) throw fail(`The photo could not be uploaded: ${error.message}`);
  }
  const { data, error } = await supabase.rpc('set_my_avatar', { p_path: path });
  if (error) {
    if (path) await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    throw fail(error.message, error.code);
  }
  const old = data as string | null;
  // The old file is no longer used; a failed delete only leaves it behind
  if (old) await supabase.storage.from(AVATAR_BUCKET).remove([old]).catch(() => undefined);
  return path;
};
