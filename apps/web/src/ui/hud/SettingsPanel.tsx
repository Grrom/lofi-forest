import type { ZoomSetting } from '../../systems/StorageManager';
import { TIME_OF_DAY_LABELS, type TimeOfDayPhase, type TimeOfDaySetting } from '../../engine/dayNight';
import { WEATHER_LABELS, type WeatherPhase, type WeatherSetting } from '../../engine/weather';

const ZOOMS: ZoomSetting[] = ['auto', 2, 3, 4];
const TIMES = Object.keys(TIME_OF_DAY_LABELS) as TimeOfDaySetting[];
const WEATHERS: WeatherSetting[] = ['auto', ...(Object.keys(WEATHER_LABELS) as WeatherPhase[])];

function Choice<T extends string | number>({
  label,
  options,
  value,
  name,
  onChange,
  note,
}: {
  label: string;
  options: readonly T[];
  value: T;
  name: (option: T) => string;
  onChange: (option: T) => void;
  note?: string;
}) {
  return (
    <div role="group" aria-label={label}>
      <div className="hud-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <span>{label}</span>
        {note && <span className="hud-muted">{note}</span>}
      </div>
      <div className="hud-wrap">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            className="hud-btn"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
          >
            {name(option)}
          </button>
        ))}
      </div>
    </div>
  );
}

export interface SettingsPanelProps {
  zoom: ZoomSetting;
  timeOfDay: TimeOfDaySetting;
  weather: WeatherSetting;
  /** What "Auto" currently resolves to. */
  autoPhase: TimeOfDayPhase;
  autoWeather: WeatherPhase;
  onZoom: (zoom: ZoomSetting) => void;
  onTimeOfDay: (time: TimeOfDaySetting) => void;
  onWeather: (weather: WeatherSetting) => void;
}

export function SettingsPanel(props: SettingsPanelProps) {
  return (
    <div className="hud-panel hud-column hud-settings-panel">
      <h2 className="hud-title">Settings</h2>
      <Choice
        label="Camera zoom"
        options={ZOOMS}
        value={props.zoom}
        name={(z) => (z === 'auto' ? 'Auto' : `${z}x`)}
        onChange={props.onZoom}
      />
      <Choice
        label="Time of day"
        options={TIMES}
        value={props.timeOfDay}
        name={(t) => TIME_OF_DAY_LABELS[t]}
        onChange={props.onTimeOfDay}
        note={props.timeOfDay === 'auto' ? `Now: ${TIME_OF_DAY_LABELS[props.autoPhase]}` : undefined}
      />
      <Choice
        label="Weather"
        options={WEATHERS}
        value={props.weather}
        name={(w) => (w === 'auto' ? 'Auto' : WEATHER_LABELS[w])}
        onChange={props.onWeather}
        note={props.weather === 'auto' ? `Now: ${WEATHER_LABELS[props.autoWeather]}` : undefined}
      />
    </div>
  );
}
