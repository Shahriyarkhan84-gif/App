import { isTrackReference, LiveKitRoom, RoomAudioRenderer, useLocalParticipant, useParticipants, useConnectionState, useTracks, VideoTrack } from '@livekit/components-react';
import { ConnectionState, Track, VideoPresets } from 'livekit-client';
import { useEffect } from 'react';

import { PartySeats } from './PartySeats';
import type { PartyStageProps } from './PartyStage.types';
import { adaptiveStreamFor, usePreference } from '@/lib/preferences';

/** Web party stage (browser WebRTC); same behaviour as the native stage. */
export function PartyStage({ token, url, mode, layout, seats, publishing, micOn, onSeatPress, onDisconnected, onError }: PartyStageProps) {
  const videoQuality = usePreference('videoQuality');
  return (
    <LiveKitRoom
      serverUrl={url}
      token={token}
      connect
      // Join muted if the mic is off: connecting must never switch a muted mic on.
      audio={publishing && micOn}
      video={publishing && mode === 'video' ? { resolution: VideoPresets.h540.resolution } : false}
      options={{ adaptiveStream: adaptiveStreamFor(videoQuality, false), dynacast: true }}
      onDisconnected={onDisconnected}
      onError={onError}
    >
      <Seats mode={mode} layout={layout} seats={seats} publishing={publishing} micOn={micOn} onSeatPress={onSeatPress} />
      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}

function Seats({ mode, layout, seats, publishing, micOn, onSeatPress }: Pick<PartyStageProps, 'mode' | 'layout' | 'seats' | 'publishing' | 'micOn' | 'onSeatPress'>) {
  const participants = useParticipants();
  const tracks = useTracks([Track.Source.Camera]);
  const { localParticipant } = useLocalParticipant();

  // Re-apply once connected too (a reconnect or remount must keep a muted mic muted).
  const connection = useConnectionState();
  useEffect(() => {
    if (publishing && connection === ConnectionState.Connected) void localParticipant.setMicrophoneEnabled(micOn);
  }, [publishing, micOn, localParticipant, connection]);

  const speaking = new Set(participants.filter((p) => p.isSpeaking).map((p) => p.identity));
  return (
    <PartySeats
      mode={mode}
      layout={layout}
      seats={seats}
      speaking={speaking}
      onSeatPress={onSeatPress}
      renderVideo={(userId) => {
        const ref = tracks.find((t) => isTrackReference(t) && t.participant.identity === userId);
        return ref && isTrackReference(ref) ? <VideoTrack trackRef={ref} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : null;
      }}
    />
  );
}
