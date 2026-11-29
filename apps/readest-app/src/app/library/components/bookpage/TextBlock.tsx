import React, { useState } from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import type { BookText } from '@/services/enrichment/texts';
import { openExternalUrl } from '@/utils/open';

interface TextBlockProps {
  text: BookText | undefined;
  busy: boolean;
  canWrite: boolean;
  writeLabel: string;
  onWrite: () => void;
  onSave: (text: string) => void;
}

/** Inline [label](url) links as buttons that open the browser; the rest as text. */
const withLinks = (line: string) =>
  line.split(/(\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g).map((part, i) => {
    const m = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    return m ? (
      <button
        key={i}
        type='button'
        className='link link-hover text-base-content/80'
        onClick={() => openExternalUrl(m[2]!)}
      >
        {m[1]}
      </button>
    ) : (
      part
    );
  });

/**
 * fork: a text with "## Heading" lines, "- " observations and [source](url)
 * links, as the book-page prompts write them; plain paragraphs otherwise.
 */
export const RichText: React.FC<{ text: string }> = ({ text }) => {
  const blocks = text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    <div className='flex flex-col gap-3'>
      {blocks.map((block, i) => {
        const lines = block.split('\n');
        const heading = lines[0]!.startsWith('## ') ? lines.shift()!.slice(3) : null;
        const items = lines.every((l) => l.startsWith('- ')) && lines.length > 0;
        return (
          <div key={i}>
            {heading && (
              <h4 className='text-neutral-content mb-1 text-xs font-semibold uppercase tracking-wide'>
                {heading}
              </h4>
            )}
            {items ? (
              <ul className='flex list-disc flex-col gap-2 ps-5'>
                {lines.map((l, j) => (
                  <li key={j}>{withLinks(l.slice(2))}</li>
                ))}
              </ul>
            ) : (
              lines.length > 0 && (
                <p className='whitespace-pre-line'>{withLinks(lines.join('\n'))}</p>
              )
            )}
          </div>
        );
      })}
    </div>
  );
};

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
  // An emptied text shows like no text at all, not as an empty "Edited by you".
  const shown = text?.text.trim() ? text : undefined;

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
      {shown ? (
        <>
          <div className='text-base-content font-serif text-[15px] leading-relaxed'>
            <RichText text={shown.text} />
          </div>
          <p className='text-neutral-content mt-2 text-xs'>
            {shown.edited
              ? _('Edited by you')
              : _('Written by AI ({{model}}) on {{date}}, check before trusting', {
                  model: shown.model ?? '?',
                  date: new Date(shown.updatedAt).toLocaleDateString(),
                })}
          </p>
        </>
      ) : busy ? (
        <p className='text-neutral-content text-sm italic'>{_('Writing…')}</p>
      ) : null}
      <div className='mt-2 flex flex-wrap gap-2'>
        {canWrite && (
          <button type='button' className='btn btn-ghost btn-xs' disabled={busy} onClick={onWrite}>
            {busy ? _('Writing…') : shown ? _('Rewrite') : writeLabel}
          </button>
        )}
        <button
          type='button'
          className='btn btn-ghost btn-xs'
          disabled={busy}
          onClick={() => setDraft(shown?.text ?? '')}
        >
          {shown ? _('Edit') : _('Write yourself')}
        </button>
      </div>
    </div>
  );
};

export default TextBlock;
