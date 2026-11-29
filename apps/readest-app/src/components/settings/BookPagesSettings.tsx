import React, { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';
import { eventDispatcher } from '@/utils/event';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import {
  ModelPrice,
  activeModel,
  fetchOpenRouterPrices,
  isExpensive,
  priceFor,
  runCost,
} from '@/services/enrichment/modelCost';
import { useBookPageActions } from '@/app/library/hooks/useBookPageActions';
import { BoxedList, SettingsRow } from './primitives';

const usd = (n: number) => (n < 0.01 ? '< $0.01' : `$${n.toFixed(2)}`);

/**
 * fork: whole-library runs for the book pages, at the end of Settings → AI.
 * Each row names the model it writes with and roughly what a run costs, so an
 * expensive model is not used by accident.
 */
const BookPagesSettings: React.FC = () => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const actions = useBookPageActions();
  const { settings, setSettingsDialogOpen } = useSettingsStore();
  const books = useLibraryStore((s) => s.library.filter((b) => !b.deletedAt).length);
  const ai = settings.aiSettings;
  const model = ai?.enabled ? activeModel(ai) : null;
  const [price, setPrice] = useState<ModelPrice | null>(null);

  useEffect(() => {
    if (!appService || !model || model.local || ai?.provider !== 'openrouter') {
      return setPrice(null);
    }
    let cancelled = false;
    fetchOpenRouterPrices(appService, getAIFetch())
      .then((prices) => !cancelled && setPrice(priceFor(prices, model.id)))
      .catch(() => !cancelled && setPrice(null));
    return () => {
      cancelled = true;
    };
  }, [appService, model?.id, model?.local, ai?.provider]);

  // Up to the model picker on this page, to pick a cheaper one.
  const changeModel = () => {
    const field = document.querySelector('[data-setting-id="settings.ai.llmModel"]');
    field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    field?.querySelector<HTMLElement>('select, input')?.focus({ preventScroll: true });
  };

  // A run reports through toasts, so Settings closes to let them be seen.
  const run = (action: () => void) => () => {
    setSettingsDialogOpen(false);
    action();
  };

  const expensive = !!price && isExpensive(price);
  // Who does the work: the model with its rough cost for `share` of the library.
  const aiNote = (share = 1) =>
    !model
      ? _('AI is off')
      : model.local
        ? `${model.id} · ${_('local, free')}`
        : price
          ? `${model.id} · ≈ ${usd(runCost(price, Math.round(books * share)))}`
          : model.id;

  const row = (
    label: string,
    description: string,
    note: string,
    onClick: () => void,
    enabled = true,
    warn = false,
  ) => (
    <SettingsRow
      label={label}
      description={
        <>
          {description}
          <br />
          <span className={warn ? 'text-error font-semibold' : 'text-base-content/80'}>
            {note}
            {warn && ` · ${_('Expensive model')}`}
          </span>
        </>
      }
    >
      <div className='flex gap-2'>
        {warn && (
          <button type='button' className='btn btn-ghost btn-sm text-error' onClick={changeModel}>
            {_('Change model')}
          </button>
        )}
        <button
          type='button'
          className='btn btn-ghost btn-sm eink-bordered'
          disabled={!enabled}
          onClick={run(onClick)}
        >
          {_('Run')}
        </button>
      </div>
    </SettingsRow>
  );

  return (
    <BoxedList title={_('Book pages')}>
      {row(
        _('Fill in missing texts'),
        _('Ratings and AI texts for books that have none yet'),
        actions.canRate ? `Hardcover + ${aiNote()}` : aiNote(),
        () => void actions.enrichLibrary(),
        actions.canRate || actions.canWrite,
        expensive,
      )}
      {row(
        _('Rewrite AI texts with this model'),
        _('Texts written by another model; your own edits are kept'),
        aiNote(),
        () => void actions.enrichLibrary('rewrite'),
        actions.canWrite,
        expensive,
      )}
      {row(
        _('Rewrite all AI texts'),
        _('Every AI text again, from fresh sources; your own edits are kept'),
        aiNote(),
        () => void actions.enrichLibrary('force'),
        actions.canWrite,
        expensive,
      )}
      {row(
        _('Sort into categories'),
        _('Genre tags and a shelf per category'),
        aiNote(0.25),
        () => void actions.categorize(),
        actions.canWrite,
        expensive,
      )}
      {actions.canRate &&
        row(
          _('Fetch ratings'),
          _('Hardcover ratings for the whole library'),
          _('Hardcover, no AI'),
          () => void actions.rateLibrary(),
        )}
      {row(
        _('Fix file-name titles'),
        _('Review a better title for each file name'),
        `Open Library + ${aiNote(0.05)}`,
        () => eventDispatcher.dispatch('show-title-fixes'),
        true,
        expensive,
      )}
    </BoxedList>
  );
};

export default BookPagesSettings;
