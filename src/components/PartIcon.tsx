import { partEmoji, partBattery } from "@/lib/shopLook";

/**
 * The icon for a shop part category. Phones draw emojis in their own colours, which cannot be
 * changed, so battery types get a drawn full battery in their own colour instead (light blue
 * lithium, green AGM, red gel and other batteries); everything else keeps its emoji.
 */
export function PartIcon({ part }: { part: string }) {
  const battery = partBattery(part);
  if (!battery) return <span className="part-icon" aria-hidden="true">{partEmoji(part)}</span>;
  return (
    <svg className="part-icon part-battery" viewBox="0 0 24 24" width="1.15em" height="1.15em" aria-hidden="true" focusable="false">
      {/* Terminal, then the body filled right up: a full battery. */}
      <rect x="9" y="1.5" width="6" height="3" rx="1" fill={battery.edge} />
      <rect x="5" y="4" width="14" height="18.5" rx="3" fill={battery.fill} stroke={battery.edge} strokeWidth="1.5" />
      <rect x="7.5" y="6.5" width="2.5" height="13.5" rx="1.25" fill="#ffffff" opacity="0.45" />
    </svg>
  );
}
