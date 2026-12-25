import { MateIcon } from "../Mate";

/**
 * The steaming mate above the New thread heading. The heading grows upwards from the composer, so on
 * windows shorter than 42rem the mate could reach the header behind a two-line phrase and the
 * dictation pill.
 */
export function MateHeroMate() {
  return (
    <span className="mb-3 flex justify-center [@media(max-height:42rem)]:hidden">
      <MateIcon className="block size-14" />
    </span>
  );
}
