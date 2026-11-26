import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AccountAvatar, ProfilePhotoEditor } from './ProfilePhoto';
import { makeAvatar, setMyAvatar } from '../lib/avatar';

vi.mock('../lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../lib/avatar', () => ({
  avatarUrl: (p: string) => `https://cdn/${p}`,
  makeAvatar: vi.fn(() => Promise.resolve(new Blob(['jpg']))),
  setMyAvatar: vi.fn(),
}));

describe('ProfilePhoto', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows my photo, else the sign-in photo, else the first letter', () => {
    const { rerender } = render(<AccountAvatar avatarPath="u1/avatar-1.jpg" providerUrl="https://g/p.jpg" letter="rizky" className="w-4" />);
    expect(screen.getByRole('img').getAttribute('src')).toBe('https://cdn/u1/avatar-1.jpg');
    rerender(<AccountAvatar avatarPath={null} providerUrl="https://g/p.jpg" letter="rizky" className="w-4" />);
    expect(screen.getByRole('img').getAttribute('src')).toBe('https://g/p.jpg');
    rerender(<AccountAvatar avatarPath={null} letter="rizky" className="w-4" />);
    expect(screen.getByText('R')).toBeTruthy();
  });

  it('changes the photo from a picked file', async () => {
    vi.mocked(setMyAvatar).mockResolvedValue('u1/avatar-2.jpg');
    const onChange = vi.fn();
    const { container } = render(
      <ProfilePhotoEditor userId="u1" avatarPath={null} onChange={onChange}>
        <span>avatar</span>
      </ProfilePhotoEditor>,
    );
    expect(screen.getByRole('button', { name: 'Add a profile photo' })).toBeTruthy();
    expect(screen.queryByText('Remove photo')).toBeNull();
    const file = new File(['img'], 'me.png', { type: 'image/png' });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('u1/avatar-2.jpg'));
    expect(makeAvatar).toHaveBeenCalledWith(file);
    expect(setMyAvatar).toHaveBeenCalledWith('u1', expect.any(Blob));
  });

  it('removes the photo after confirming, and shows errors', async () => {
    vi.mocked(setMyAvatar).mockRejectedValueOnce(new Error('Profile photos are not set up yet'));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onChange = vi.fn();
    render(
      <ProfilePhotoEditor userId="u1" avatarPath="u1/avatar-1.jpg" onChange={onChange}>
        <span>avatar</span>
      </ProfilePhotoEditor>,
    );
    expect(screen.getByRole('button', { name: 'Change profile photo' })).toBeTruthy();
    fireEvent.click(screen.getByText('Remove photo'));
    expect(await screen.findByText('Profile photos are not set up yet')).toBeTruthy();
    expect(setMyAvatar).toHaveBeenCalledWith('u1', null);
    expect(onChange).not.toHaveBeenCalled();
  });
});
