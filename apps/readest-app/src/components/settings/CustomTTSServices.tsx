import React, { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { ensureCustomTTSServicesLoaded, useCustomTTSStore } from '@/store/customTTSStore';
import { BoxedList, NavigationRow } from './primitives';
import { AddButton } from './CustomTranslators';
import SubPageHeader from './SubPageHeader';
import CustomTTSServiceEditor from './CustomTTSServiceEditor';
import { isLocalTTSService } from '@/services/tts/localTTS';

// undefined: the list; null: a new service; a string: that service.
type Editing = string | null | undefined;

/** `localOnly` (fork): the Local TTS page, for speech servers on your own network. */
const CustomTTSServices: React.FC<{ onBack: () => void; localOnly?: boolean }> = ({
  onBack,
  localOnly = false,
}) => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const [editing, setEditing] = useState<Editing>(undefined);
  const services = useCustomTTSStore((s) => s.services).filter(
    (s) => !s.deletedAt && (!localOnly || isLocalTTSService(s)),
  );
  const backToList = () => setEditing(undefined);

  useEffect(() => {
    ensureCustomTTSServicesLoaded(envConfig);
  }, [envConfig]);

  if (editing !== undefined) {
    return (
      <CustomTTSServiceEditor
        key={editing ?? 'new'}
        service={services.find((s) => s.id === editing)}
        requireLocal={localOnly}
        onBack={backToList}
      />
    );
  }

  return (
    <div className='my-4 w-full space-y-6'>
      <SubPageHeader
        parentLabel={_('TTS')}
        currentLabel={localOnly ? _('Local TTS') : _('Custom TTS Services')}
        description={
          localOnly
            ? _(
                'Read aloud with an OpenAI-compatible speech server on this computer or your own network, such as Kokoro. Its voices appear in the voice list for every book.',
              )
            : _(
                'Read aloud with your own OpenAI-compatible speech service, such as OpenAI or a self-hosted Kokoro server. Its voices appear in the voice list for every book.',
              )
        }
        onBack={onBack}
      />
      <div className='space-y-2'>
        {services.length > 0 && (
          <BoxedList cardClassName='overflow-hidden'>
            {services.map((s) => (
              <NavigationRow
                key={s.id}
                title={s.name}
                status={[s.model, s.disabled ? _('Disabled') : ''].filter(Boolean).join(' · ')}
                onClick={() => setEditing(s.id)}
              />
            ))}
          </BoxedList>
        )}
        <div className='grid grid-cols-1'>
          <AddButton label={_('Add TTS Service')} onClick={() => setEditing(null)} />
        </div>
      </div>
    </div>
  );
};

export default CustomTTSServices;
