import type { PartyLayout, PartyMode, Seat } from './PartySeats';

export type PartyStageProps = {
  token: string;
  url: string;
  mode: PartyMode;
  /** Voice party seat layout chosen by the host. */
  layout?: PartyLayout;
  seats: Seat[];
  /** Publish your mic (host or seated guest); video parties also publish your camera. */
  publishing: boolean;
  micOn: boolean;
  onSeatPress?: (seat: Seat) => void;
  onDisconnected?: () => void;
  onError?: (error: Error) => void;
};
