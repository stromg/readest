import React, { useState } from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import type { BookText } from '@/services/enrichment/texts';

interface TextBlockProps {
  text: BookText | undefined;
  busy: boolean;
  canWrite: boolean;
  writeLabel: string;
  onWrite: () => void;
  onSave: (text: string) => void;
}

/** An AI-written, editable text: write once, rewrite, or edit by hand. */
const TextBlock: React.FC<TextBlockProps> = ({
  text,
  busy,
  canWrite,
  writeLabel,
  onWrite,
  onSave,
}) => {
  const _ = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);

  if (draft !== null) {
    return (
      <div className='flex flex-col gap-2'>
        <textarea
          className='textarea textarea-bordered eink-bordered min-h-40 text-sm leading-relaxed'
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className='flex gap-2'>
          <button
            type='button'
            className='btn btn-contrast btn-xs'
            onClick={() => {
              onSave(draft.trim());
              setDraft(null);
            }}
          >
            {_('Save')}
          </button>
          <button type='button' className='btn btn-ghost btn-xs' onClick={() => setDraft(null)}>
            {_('Cancel')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {text ? (
        <>
          <p className='text-base-content whitespace-pre-line font-serif text-[15px] leading-relaxed'>
            {text.text}
          </p>
          <p className='text-neutral-content mt-2 text-xs'>
            {text.edited
              ? _('Edited by you')
              : _('Written by AI ({{model}}), check before trusting', { model: text.model ?? '?' })}
          </p>
        </>
      ) : busy ? (
        <p className='text-neutral-content text-sm italic'>{_('Writing…')}</p>
      ) : null}
      <div className='mt-2 flex flex-wrap gap-2'>
        {canWrite && (
          <button type='button' className='btn btn-ghost btn-xs' disabled={busy} onClick={onWrite}>
            {busy ? _('Writing…') : text ? _('Rewrite') : writeLabel}
          </button>
        )}
        <button
          type='button'
          className='btn btn-ghost btn-xs'
          disabled={busy}
          onClick={() => setDraft(text?.text ?? '')}
        >
          {text ? _('Edit') : _('Write yourself')}
        </button>
      </div>
    </div>
  );
};

export default TextBlock;
