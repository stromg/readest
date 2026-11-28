import React, { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { pageImageUrl, saveAuthorImage } from '@/services/enrichment/authorPages';

/**
 * A box to paste (image or image address), drop or choose an image into.
 * Calls onChange with the stored path or the address; null removes it.
 */
const ImageDrop: React.FC<{
  value: string | null;
  owner: string;
  onChange: (image: string | null) => void;
  hint: string;
  className: string;
  /** Hand the image file over instead of storing it (e.g. a book cover). */
  onFile?: (file: File) => void;
  /** What to show when there is no value. */
  empty?: React.ReactNode;
}> = ({ value, owner, onChange, hint, className, onFile, empty }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!appService || !value) return setPreview(null);
    let cancelled = false;
    pageImageUrl(appService, value)
      .then((u) => !cancelled && setPreview(u))
      .catch(() => !cancelled && setPreview(null));
    return () => {
      cancelled = true;
    };
  }, [appService, value]);

  const take = async (file?: File | null) => {
    if (!appService || !file?.type.startsWith('image/')) return;
    if (onFile) return onFile(file);
    onChange(await saveAuthorImage(appService, owner, file));
  };

  return (
    <div>
      <div
        tabIndex={0}
        onPaste={(e) => {
          const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
          const text = e.clipboardData.getData('text').trim();
          if (file) void take(file);
          else if (!onFile && /^https?:\/\/\S+$/.test(text)) onChange(text);
          else return;
          e.preventDefault();
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void take(e.dataTransfer.files[0]);
        }}
        className={`eink-bordered bg-base-200 focus:ring-primary flex items-center justify-center overflow-hidden rounded-lg text-center outline-none focus:ring-2 ${className}`}
      >
        {preview ? (
          <img src={preview} alt='' className='h-full w-full object-cover' />
        ) : (
          (empty ?? <span className='text-neutral-content px-2 text-[11px]'>{hint}</span>)
        )}
      </div>
      <div className='mt-1 flex justify-center gap-1'>
        <label className='btn btn-ghost btn-xs'>
          {_('Choose…')}
          <input
            type='file'
            accept='image/*'
            className='hidden'
            onChange={(e) => void take(e.target.files?.[0])}
          />
        </label>
        {value && (
          <button type='button' className='btn btn-ghost btn-xs' onClick={() => onChange(null)}>
            {_('Remove')}
          </button>
        )}
      </div>
    </div>
  );
};

export default ImageDrop;
