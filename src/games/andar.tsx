/** «الأندر أغلى» — STUB (to be written): the screen and the lobby settings. */
import type { AndarView } from '@/shared/games/andar';
import type { RoomView } from '@/shared/protocol';
import { Txt } from '@/ui/txt';

export function AndarGame(_props: { room: RoomView; view: AndarView }) {
  return <Txt center>قريباً</Txt>;
}

export function AndarSettings(_props: { room: RoomView; editable: boolean }) {
  return null;
}
