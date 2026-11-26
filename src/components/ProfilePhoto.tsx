import { useRef, useState } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { avatarUrl, makeAvatar, setMyAvatar } from "../lib/avatar";

// The signed-in account's photo in User Account: the photo they set (or the one from their
// Google sign-in, or the first letter), with a camera button to change it and Remove photo.

/** My photo, else the sign-in provider's, else the first letter on green */
export const AccountAvatar = ({
  avatarPath,
  providerUrl,
  letter,
  className,
  ringClassName = "ring-2 ring-gold-300",
}: {
  avatarPath: string | null;
  providerUrl?: string | null;
  letter: string;
  className: string;
  ringClassName?: string;
}) => {
  const src = avatarPath ? avatarUrl(avatarPath) : providerUrl || null;
  return src ? (
    <img src={src} alt="Profile photo" className={`${className} ${ringClassName} rounded-full object-cover bg-sand-100`} />
  ) : (
    <div className={`${className} ${ringClassName} rounded-full bg-forest-800 flex items-center justify-center font-bold text-white`}>
      {letter.charAt(0).toUpperCase() || "?"}
    </div>
  );
};

export const ProfilePhotoEditor = ({
  userId,
  avatarPath,
  onChange,
  children,
}: {
  userId: string;
  avatarPath: string | null;
  onChange: (path: string | null) => void;
  /** The avatar as shown */
  children: React.ReactNode;
}) => {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (photo: Blob | null | (() => Promise<Blob>)) => {
    setBusy(true);
    setError(null);
    try {
      const blob = typeof photo === "function" ? await photo() : photo;
      onChange(await setMyAvatar(userId, blob));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="shrink-0 flex flex-col items-center gap-1">
      <div className="relative">
        {children}
        {busy && (
          <span className="absolute inset-0 rounded-full bg-ink/40 flex items-center justify-center text-white">
            <Loader2 size={22} className="animate-spin" />
          </span>
        )}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) run(() => makeAvatar(file));
          }}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className="cursor-pointer absolute -bottom-0.5 -right-0.5 w-8 h-8 rounded-full bg-white border border-sand-200 shadow-md flex items-center justify-center text-forest-700 hover:bg-sand-50 disabled:opacity-60"
          aria-label={avatarPath ? "Change profile photo" : "Add a profile photo"}
          title={avatarPath ? "Change profile photo" : "Add a profile photo"}
        >
          <Camera size={15} />
        </button>
      </div>
      {avatarPath && !busy && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm("Remove your profile photo?")) run(null);
          }}
          className="cursor-pointer inline-flex items-center gap-1 text-[10px] font-bold text-sand-500 hover:text-brick-600"
        >
          <Trash2 size={10} /> Remove photo
        </button>
      )}
      {error && <p className="max-w-[10rem] text-center text-[10px] text-brick-600">{error}</p>}
    </div>
  );
};
