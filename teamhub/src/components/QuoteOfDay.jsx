import { useState } from "react";
import { Quote, Send, Pencil, X } from "lucide-react";
import { toast } from "../lib/toast";

// Quote of the Day — shows the latest coach-posted quote as a banner on Home.
// Coaches get an inline composer to post a new one; posting writes a `quotes`
// doc, which a Cloud Function fans out as a push notification to the team.
// `colors` supplies the brand palette (primary/accent/accentSoft/bg).
export default function QuoteOfDay({ quote, isAdmin, addQuote, colors }) {
  const C = colors || { primary: "#980000", accent: "#A6192E", accentSoft: "rgba(152,0,0,0.18)" };
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [author, setAuthor] = useState("");
  const [busy, setBusy] = useState(false);

  const post = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await addQuote({ text: text.trim(), author: author.trim() });
      setText(""); setAuthor(""); setOpen(false);
    } catch (e) {
      toast("Couldn't post quote — " + (e.message || "check your permissions."));
    } finally {
      setBusy(false);
    }
  };

  if (!quote && !isAdmin) return null;

  return (
    <section className="relative rounded-2xl bg-ink-850 border border-line p-4 pl-5 overflow-hidden" aria-label="Quote of the day">
      <span className="absolute left-0 top-0 bottom-0 w-1 bg-brand-bright" aria-hidden="true" />
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-zinc-400"><Quote className="w-4 h-4 text-brand-text" aria-hidden="true" />Quote of the day</div>
          {quote ? (
            <>
              <p className="text-[17px] font-medium text-white mt-2 leading-snug">“{quote.text}”</p>
              {quote.author && <p className="text-[13px] text-zinc-400 mt-1.5">— {quote.author}</p>}
            </>
          ) : (
            <p className="text-[15px] text-zinc-400 mt-2">No quote yet. Post one for the team.</p>
          )}
        </div>
        {isAdmin && !open && (
          <button onClick={() => setOpen(true)} aria-label="Post a new quote" className="press flex-shrink-0 w-11 h-11 -mr-1 -mt-1 rounded-full bg-ink-800 border border-line-strong text-zinc-200 hover:text-white flex items-center justify-center">
            <Pencil className="w-4 h-4" />
          </button>
        )}
      </div>

      {isAdmin && open && (
        <div className="mt-4 space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Today's quote…" aria-label="Quote" className="w-full bg-ink-800 border border-line-strong rounded-xl px-4 py-3 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-brand-bright" />
          <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Author (optional)" aria-label="Author" className="w-full min-h-[48px] bg-ink-800 border border-line-strong rounded-xl px-4 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-brand-bright" />
          <div className="flex gap-2">
            <button onClick={() => { setOpen(false); setText(""); setAuthor(""); }} className="press flex-1 min-h-[44px] rounded-xl bg-ink-800 border border-line-strong text-[14px] font-semibold text-zinc-200 flex items-center justify-center gap-1.5"><X className="w-4 h-4" /> Cancel</button>
            <button onClick={post} disabled={busy || !text.trim()} className="press flex-1 min-h-[44px] rounded-xl text-[14px] font-semibold text-white disabled:opacity-50 flex items-center justify-center gap-1.5" style={{ backgroundColor: C.primary }}><Send className="w-4 h-4" /> {busy ? "Posting…" : "Post & notify"}</button>
          </div>
          <p className="text-[12px] text-zinc-400 px-1">Posting sends a push notification to the team.</p>
        </div>
      )}
    </section>
  );
}
