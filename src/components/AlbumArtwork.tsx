import { useState } from 'react';
import { Disc3 } from 'lucide-react';

interface AlbumArtworkProps {
  src: string;
  alt: string;
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

export function AlbumArtwork({ src, alt, className = '', size = 'md' }: AlbumArtworkProps) {
  const [failed, setFailed] = useState(false);

  const iconSizes: Record<NonNullable<AlbumArtworkProps['size']>, number> = {
    xs: 14,
    sm: 18,
    md: 24,
    lg: 36,
    xl: 56,
  };

  if (failed || !src) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-900 to-rose-950/70 text-zinc-400 select-none ${className}`}
        aria-label={alt}
      >
        <Disc3 size={iconSizes[size]} className="opacity-70" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover select-none ${className}`}
    />
  );
}
