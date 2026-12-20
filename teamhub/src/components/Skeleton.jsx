// Loading placeholders shaped like the content that is coming, so a screen
// never flashes "Loading…" text or jumps when the data arrives. Use the
// piece that matches the layout; all of them hold still under reduce motion.
export const SkelLine = ({ w = "100%", h = 12, className = "" }) => (
  <div className={`skel ${className}`} style={{ width: w, height: h }} aria-hidden="true" />
);

// One list row: a round avatar or icon, two lines of text, optional value.
export const SkelRow = ({ avatar = true, value = false }) => (
  <div className="flex items-center gap-3 py-3" aria-hidden="true">
    {avatar && <div className="skel w-10 h-10 rounded-full shrink-0" />}
    <div className="flex-1 space-y-2"><SkelLine w="58%" h={12} /><SkelLine w="36%" h={10} /></div>
    {value && <SkelLine w={36} h={18} />}
  </div>
);

// A card the size of a typical card on Home or a list page.
export const SkelCard = ({ lines = 3, title = true, className = "" }) => (
  <div className={`rounded-2xl bg-ink-850 border border-line p-4 ${className}`} aria-hidden="true">
    {title && <SkelLine w="40%" h={14} className="mb-4" />}
    <div className="space-y-2.5">{Array.from({ length: lines }, (_, i) => <SkelLine key={i} w={i === lines - 1 ? "70%" : "100%"} />)}</div>
  </div>
);

// A list of rows inside a card.
export const SkelList = ({ rows = 5, avatar = true, value = false, className = "" }) => (
  <div className={`rounded-2xl bg-ink-850 border border-line px-4 divide-y divide-line ${className}`} aria-hidden="true">
    {Array.from({ length: rows }, (_, i) => <SkelRow key={i} avatar={avatar} value={value} />)}
  </div>
);

// A whole page: title, a big card, then a list. Announces loading once.
export const SkelPage = ({ label = "Loading", rows = 4 }) => (
  <div className="p-4 space-y-3" role="status" aria-label={label}>
    <SkelLine w="45%" h={28} className="mb-2" />
    <SkelCard lines={2} />
    <SkelList rows={rows} />
  </div>
);
