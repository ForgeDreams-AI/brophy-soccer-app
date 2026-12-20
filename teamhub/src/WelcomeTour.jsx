import { useEffect, useRef, useState } from "react";
import { Bell, Calendar, Camera, Check, ClipboardList, Dumbbell, FileText, Home, ImageUp, MessageCircle, Users } from "lucide-react";


// Role-aware welcome walkthrough. Self-contained: a centered card carousel that
// steps through the app's features with Back / Next / Skip. Shown automatically
// on first login (caller tracks "seen" in localStorage) and replayable anytime
// from Settings. No DOM anchoring, so it can't break the live layout.
// Each step's icon matches the tab it describes in the bottom bar.

const COACH_STEPS = [
  { icon: Home, title: "Welcome, Coach", body: "A quick look at what's where. You can replay this tour from Settings." },
  { icon: Home, title: "Home", body: "Today's session, who checked in for wellness, and the team's announcements." },
  { icon: ClipboardList, title: "Coach", body: "Practice plans, the drill library, game-day line-ups, Game Stats, the roster and documents." },
  { icon: Calendar, title: "Schedule", body: "Games, practices and events. Choose who sees each one: everyone, a group, or specific players." },
  { icon: Dumbbell, title: "Train", body: "Workouts, nutrition, videos and team documents. Make and share training content here." },
  { icon: MessageCircle, title: "Chat", body: "Team channels and direct messages with players. A channel can be limited to one group, and posts can be pinned." },
  { icon: Users, title: "Roster", body: "Invite players by email or link, set positions, and see each player's daily wellness check-in." },
  { icon: Bell, title: "Notifications", body: "Turn them on in Settings. Players get a push for each announcement, event and message." },
  { icon: Check, title: "That's the app", body: "Replay this tour any time from Settings." },
];

const PLAYER_STEPS = [
  { icon: Home, title: "Welcome to Brophy Soccer", body: "A quick look at what's where. You can replay this tour from Settings." },
  { icon: Camera, title: "Add your face photo", body: "Your coach uses it to put you on the game-day roster.", photo: true },
  { icon: Home, title: "Today", body: "Today's session, your wellness check-in, and announcements from your coach." },
  { icon: Calendar, title: "Schedule", body: "Games, practices and events. Tap one for the details and to say if you're coming." },
  { icon: Dumbbell, title: "Train", body: "Workouts, nutrition and videos. Log your meals and water here." },
  { icon: MessageCircle, title: "Chat", body: "Team channels and a direct line to your coach." },
  { icon: FileText, title: "Documents", body: "Sign the forms your coach sends. They show up on Today until they're done." },
  { icon: Bell, title: "Notifications", body: "Turn them on in Settings so you don't miss an announcement, event or message." },
  { icon: Check, title: "You're set", body: "Replay this tour any time from Settings." },
];

export default function WelcomeTour({ open, role, onClose, user, onUploadPhoto }) {
  const steps = role === "admin" ? COACH_STEPS : PLAYER_STEPS;
  const [i, setI] = useState(0);
  // Face photo for this player (local state: the parent's user object is only
  // loaded once at sign-in, so it does not refresh after an upload).
  const [photoUrl, setPhotoUrl] = useState(user?.photoURL || "");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const cameraInputRef = useRef(null);
  const fileInputRef = useRef(null);

  // Starts at step 0 each time it opens: the parent re-mounts it via `key`.

  // Escape closes it, like any dialog.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const step = steps[i];
  const StepIcon = step.icon;
  const last = i === steps.length - 1;

  const handlePhotoFile = async (file) => {
    if (!file || !onUploadPhoto) return;
    setPhotoBusy(true);
    setPhotoErr("");
    try {
      const url = await onUploadPhoto(file);
      if (url) setPhotoUrl(url);
    } catch (e) {
      setPhotoErr(e.message || "Couldn't add photo. Try again.");
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-4 pb-[calc(16px+env(safe-area-inset-bottom))]"
      role="dialog" aria-modal="true" aria-labelledby="welcome-tour-title">
      <div className="absolute inset-0 bg-black/75 animate-fade-in" aria-hidden="true" />
      <div className="relative w-full max-w-sm rounded-2xl bg-ink-900 border border-line-strong overflow-hidden animate-sheet-up">
        {/* Header band: night red with a diagonal slash, like the intro */}
        <div className="relative px-6 pt-6 pb-5 overflow-hidden" style={{ background: "linear-gradient(140deg, #5c0000 0%, #2a0306 55%, #0e0e10 100%)" }}>
          <span className="absolute -right-8 top-0 bottom-0 w-20 bg-brand-bright/10 -skew-x-[18deg]" aria-hidden="true" />
          <span className="absolute right-16 top-0 bottom-0 w-[2px] bg-brand-bright/50 -skew-x-[18deg]" aria-hidden="true" />
          <div className="relative flex items-center justify-between">
            <div className="w-12 h-12 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center" aria-hidden="true">
              <StepIcon className="w-6 h-6 text-white" strokeWidth={1.75} />
            </div>
            <p className="text-white/70 text-[13px] font-medium tabular-nums">{i + 1} of {steps.length}</p>
          </div>
          <h2 id="welcome-tour-title" key={i} className="relative font-display text-[36px] text-white mt-4 animate-rise-in">{step.title}</h2>
        </div>

        {/* Body */}
        <div className="px-6 pt-4 pb-5">
          <p className="text-[15px] text-zinc-300 leading-relaxed min-h-[72px]">{step.body}</p>

          {/* Face photo upload (player tour only). Never blocks the tour:
              Next and Skip stay available whether or not a photo is added. */}
          {step.photo && (
            <div className="mt-2 mb-2 text-center">
              {photoUrl ? (
                <div>
                  <img src={photoUrl} alt="Your face photo" className="w-24 h-24 rounded-full object-cover mx-auto border-2 border-brand-bright" />
                  <p className="text-[13px] font-semibold mt-3 text-emerald-400">Photo added. You're set for the game-day roster.</p>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoBusy}
                    className="mt-1 min-h-[44px] px-3 text-[13px] font-semibold text-zinc-300 underline disabled:opacity-50">
                    {photoBusy ? "Adding photo…" : "Change photo"}
                  </button>
                </div>
              ) : onUploadPhoto ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={photoBusy}
                    className="press min-h-[48px] px-3 rounded-xl bg-ink-800 border border-line-strong text-[14px] font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50">
                    <Camera className="w-[18px] h-[18px] text-brand-text" aria-hidden="true" />{photoBusy ? "Adding…" : "Take photo"}
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoBusy}
                    className="press min-h-[48px] px-3 rounded-xl bg-ink-800 border border-line-strong text-[14px] font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50">
                    <ImageUp className="w-[18px] h-[18px] text-zinc-400" aria-hidden="true" />{photoBusy ? "Adding…" : "Upload photo"}
                  </button>
                </div>
              ) : (
                <p className="text-[13px] text-zinc-400">You can add your photo later from Settings.</p>
              )}
              <input ref={cameraInputRef} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handlePhotoFile(f); }} />
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handlePhotoFile(f); }} />
              {photoErr && <p className="text-[13px] text-red-400 leading-snug mt-3">{photoErr}</p>}
            </div>
          )}

          {/* Progress */}
          <div className="flex gap-1 my-5" aria-hidden="true">
            {steps.map((_, idx) => (
              <span key={idx} className={`h-1 flex-1 rounded-full transition-colors motion-reduce:transition-none ${idx <= i ? "bg-brand-bright" : "bg-ink-600"}`} />
            ))}
          </div>

          {/* Controls */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setI((n) => Math.max(0, n - 1))}
              disabled={i === 0}
              className="press min-h-[48px] px-5 rounded-xl bg-ink-800 border border-line-strong text-[15px] font-semibold text-zinc-200 disabled:opacity-30">
              Back
            </button>
            <button
              onClick={() => (last ? onClose() : setI((n) => Math.min(steps.length - 1, n + 1)))}
              className="press flex-1 min-h-[48px] rounded-xl bg-brand text-[15px] font-semibold text-white hover:bg-[#a30000]">
              {last ? "Done" : "Next"}
            </button>
          </div>

          {!last && (
            <button onClick={onClose} className="mt-2 w-full min-h-[44px] text-[14px] font-semibold text-zinc-400 hover:text-white">
              Skip the tour
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
