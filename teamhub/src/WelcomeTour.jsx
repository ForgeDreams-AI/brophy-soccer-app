import { useEffect, useRef, useState } from "react";
import { Bell, Calendar, Camera, Check, ClipboardList, Dumbbell, FileText, Home, MessageCircle, Users } from "lucide-react";

// Brand palette (mirrors COLORS in TeamHubRoles so the tour matches the app).
const RED = "#980000";
const ACCENT = "#A6192E";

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
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4"
      role="dialog" aria-modal="true" aria-labelledby="welcome-tour-title"
      style={{ backgroundColor: "rgba(20,39,92,0.72)" }}>
      <div className="w-full max-w-sm rounded-3xl bg-white shadow-2xl overflow-hidden">
        {/* Header band */}
        <div className="px-6 pt-7 pb-5 text-center" style={{ backgroundColor: RED }}>
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-white/15 flex items-center justify-center" aria-hidden="true">
            <StepIcon className="w-7 h-7 text-white" strokeWidth={1.75} />
          </div>
          <h2 id="welcome-tour-title" className="text-white text-lg font-bold">{step.title}</h2>
          <p className="text-white/80 text-xs mt-1 tabular-nums">{i + 1} of {steps.length}</p>
        </div>

        {/* Body */}
        <div className="px-6 py-5 text-center">
          <p className="text-sm text-slate-600 leading-relaxed min-h-[64px]">{step.body}</p>

          {/* Face photo upload (player tour only). Never blocks the tour:
              Next and Skip stay available whether or not a photo is added. */}
          {step.photo && (
            <div className="mb-4">
              {photoUrl ? (
                <div>
                  <img src={photoUrl} alt="Your face photo" className="w-24 h-24 rounded-full object-cover mx-auto border-4" style={{ borderColor: ACCENT }} />
                  <p className="text-xs font-bold mt-2" style={{ color: RED }}>Photo added. You're set for the game-day roster.</p>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoBusy}
                    className="mt-1 min-h-[44px] px-3 text-xs font-bold text-slate-600 underline disabled:opacity-50">
                    {photoBusy ? "Adding photo…" : "Change photo"}
                  </button>
                </div>
              ) : onUploadPhoto ? (
                <div className="flex gap-2 justify-center">
                  <button
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={photoBusy}
                    className="min-h-[44px] px-4 rounded-full text-xs font-bold text-white disabled:opacity-50"
                    style={{ backgroundColor: RED }}>
                    {photoBusy ? "Adding…" : "Take photo"}
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoBusy}
                    className="min-h-[44px] px-4 rounded-full text-xs font-bold disabled:opacity-50"
                    style={{ backgroundColor: "#F1F5F9", color: "#334155" }}>
                    {photoBusy ? "Adding…" : "Upload photo"}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500">You can add your photo later from Settings.</p>
              )}
              <input ref={cameraInputRef} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handlePhotoFile(f); }} />
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handlePhotoFile(f); }} />
              {photoErr && <p className="text-xs text-red-600 leading-snug mt-3">{photoErr}</p>}
            </div>
          )}

          {/* Progress dots */}
          <div className="flex justify-center gap-1.5 my-4" aria-hidden="true">
            {steps.map((_, idx) => (
              <span key={idx} className="h-1.5 rounded-full transition-[width,background-color] motion-reduce:transition-none"
                style={{ width: idx === i ? 18 : 6, backgroundColor: idx === i ? ACCENT : "#E2E8F0" }} />
            ))}
          </div>

          {/* Controls */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setI((n) => Math.max(0, n - 1))}
              disabled={i === 0}
              className="min-h-[44px] px-4 rounded-full text-sm font-bold text-slate-600 disabled:opacity-30">
              Back
            </button>
            <button
              onClick={() => (last ? onClose() : setI((n) => Math.min(steps.length - 1, n + 1)))}
              className="flex-1 min-h-[44px] rounded-full text-sm font-bold text-white"
              style={{ backgroundColor: RED }}>
              {last ? "Done" : "Next"}
            </button>
          </div>

          {!last && (
            <button onClick={onClose} className="mt-1 min-h-[44px] px-4 text-xs font-semibold text-slate-600">
              Skip the tour
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
