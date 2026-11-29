import { useTranslation } from '@/hooks/useTranslation';
import TickRuler from './TickRuler';

export const SPEED_MIN = 0.5;
export const SPEED_MAX = 3.0;
export const SPEED_STEP = 0.05;

const SPEED_MARKS = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0];

export const formatRate = (rate: number) => `${parseFloat(rate.toFixed(2))}×`;

const formatSpeedMark = (mark: number) => mark.toFixed(1);

type SpeedRulerProps = {
  rate: number;
  onSelect: (rate: number) => void;
};

// Speed configuration of the tick ruler (lives in the sheet's Speed
// sub-view): 0.5× to 3× in 0.05 steps keeps every legacy preset (0.75,
// 1.25, 1.75) reachable.
const SpeedRuler = ({ rate, onSelect }: SpeedRulerProps) => {
  const _ = useTranslation();
  return (
    <TickRuler
      min={SPEED_MIN}
      max={SPEED_MAX}
      step={SPEED_STEP}
      marks={SPEED_MARKS}
      value={rate}
      ariaLabel={_('Speed')}
      formatValue={formatRate}
      formatMark={formatSpeedMark}
      onSelect={onSelect}
    />
  );
};

/** fork: the common speeds, one tap each (the ruler still sets any speed). */
export const SPEED_PRESETS = [0.75, 1, 1.25, 1.5, 2];

export const SpeedPresets = ({ rate, onSelect }: SpeedRulerProps) => {
  const _ = useTranslation();
  return (
    <div className='flex flex-wrap justify-center gap-2' role='group' aria-label={_('Speed')}>
      {SPEED_PRESETS.map((preset) => (
        <button
          key={preset}
          type='button'
          aria-pressed={Math.abs(rate - preset) < 0.01}
          className={`btn btn-sm min-w-14 rounded-full ${
            Math.abs(rate - preset) < 0.01 ? 'btn-contrast' : 'btn-ghost eink-bordered'
          }`}
          onClick={() => onSelect(preset)}
        >
          {formatRate(preset)}
        </button>
      ))}
    </div>
  );
};

export default SpeedRuler;
