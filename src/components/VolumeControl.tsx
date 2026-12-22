import { Volume2, VolumeX } from 'lucide-react';
import { setAmbientVolume, toggleAmbient, useAmbient } from '../lib/ambient';
import './VolumeControl.css';

export function VolumeControl() {
  const { on, volume } = useAmbient();
  const level = on ? volume : 0;
  return (
    <div className="flex items-center text-ash hover:text-bone">
      <button type="button" aria-label={on ? 'Mute' : 'Unmute'} onClick={toggleAmbient} className="grid size-11 place-items-center">
        {on ? <Volume2 size={18} /> : <VolumeX size={18} />}
      </button>
      <input
        type="range"
        min={0}
        max={100}
        value={level}
        aria-label="Sound volume"
        aria-valuetext={on ? `${volume}%` : 'off'}
        onChange={(event) => setAmbientVolume(event.target.valueAsNumber)}
        style={{ '--level': `${level}%` } as React.CSSProperties}
        className="sound-level"
      />
    </div>
  );
}
