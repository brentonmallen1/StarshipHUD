import { useAudioPlayer } from '../contexts/AudioPlayerContext';
import './SoundControl.css';

/** Names the sound this screen is playing and stops it. Shows nothing in silence. */
export function SoundControl() {
  const { state, stop } = useAudioPlayer();
  if (!state.isPlaying) return null;

  return (
    <div className="sound-control">
      <span aria-hidden="true">♪</span>
      <span className="sound-control__name" title={state.currentName ?? undefined}>{state.currentName}</span>
      {state.isLooping && <span role="img" aria-label="Looping" title="Looping">⟳</span>}
      <button type="button" className="sound-control__stop" onClick={stop} aria-label={`Stop ${state.currentName}`}>
        ■ Stop
      </button>
    </div>
  );
}
