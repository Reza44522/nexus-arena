/* ═══════════════════════════════════════════════════════════════
   BackgroundFX v11 «ORBIT» — static ambient backdrop.
   Zero animations, zero blur filters, zero canvas/rAF cost.
   The atmosphere is painted with two static gradients on a fixed
   layer; everything else comes from the design system tokens.
   ═══════════════════════════════════════════════════════════════ */
export default function BackgroundFX() {
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <div className="nx-bg-ambient absolute inset-0" />
      <div className="nx-bg-grid absolute inset-x-0 top-0 h-[60vh]" />
    </div>
  );
}
