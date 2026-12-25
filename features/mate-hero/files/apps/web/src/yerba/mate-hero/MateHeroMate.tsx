import { MateIcon } from "../Mate";

/** The steaming mate above the New thread heading, hidden when the heading gets compact. */
export function MateHeroMate() {
  return (
    <span className="mb-3 flex justify-center [@media(max-height:28rem)]:hidden">
      <MateIcon className="block size-14" />
    </span>
  );
}
