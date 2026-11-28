import React, { useState } from 'react';
import { useTranslation } from '@/hooks/useTranslation';

export interface ListChanges {
  add: string[];
  remove: string[];
  /** A new list to create with the selected books. */
  created: string | null;
}

/**
 * The selected books' reading lists: tick or untick a list to add or remove
 * them, or name a new one. Enter saves, Escape cancels.
 */
const ListNameModal: React.FC<{
  count: number;
  lists: string[];
  /** Lists every selected book is on already. */
  onAll: string[];
  onCancel: () => void;
  onConfirm: (changes: ListChanges) => void;
}> = ({ count, lists, onAll, onCancel, onConfirm }) => {
  const _ = useTranslation();
  const [checked, setChecked] = useState(() => new Set(onAll));
  const [name, setName] = useState('');
  const created = name.trim() && !lists.includes(name.trim()) ? name.trim() : null;
  const add = lists.filter((l) => checked.has(l) && !onAll.includes(l));
  if (name.trim() && lists.includes(name.trim()) && !add.includes(name.trim()))
    add.push(name.trim());
  const remove = onAll.filter((l) => !checked.has(l));
  const changed = !!created || add.length > 0 || remove.length > 0;
  const save = () => changed && onConfirm({ add, remove, created });
  const toggle = (l: string) =>
    setChecked((c) => {
      const next = new Set(c);
      if (next.has(l)) next.delete(l);
      else next.add(l);
      return next;
    });

  return (
    <div className='modal modal-open' role='dialog'>
      <div className='modal-box bg-base-100 max-w-sm rounded-2xl'>
        <h3 className='text-base-content mb-1 font-serif text-lg font-semibold'>
          {_('Reading lists')}
        </h3>
        <p className='text-neutral-content mb-3 text-xs'>
          {_('{{count}} books selected. Lists show at the top of your library.', { count })}
        </p>
        {lists.length > 0 && (
          <ul className='mb-3 flex flex-col gap-1'>
            {lists.map((l) => (
              <li key={l}>
                <label className='flex cursor-pointer items-center gap-3 py-1 text-sm'>
                  <input
                    type='checkbox'
                    className='checkbox checkbox-sm'
                    checked={checked.has(l)}
                    onChange={() => toggle(l)}
                  />
                  {l}
                </label>
              </li>
            ))}
          </ul>
        )}
        <input
          autoFocus
          className='input input-bordered eink-bordered input-sm w-full'
          value={name}
          placeholder={_('New list, e.g. Reading now')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
            if (e.key === 'Escape') onCancel();
          }}
        />
        <div className='modal-action'>
          <button type='button' className='btn btn-ghost btn-sm' onClick={onCancel}>
            {_('Cancel')}
          </button>
          <button
            type='button'
            className='btn btn-contrast btn-sm'
            disabled={!changed}
            onClick={save}
          >
            {_('Save')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ListNameModal;
