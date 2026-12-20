// Split out of TeamHubRoles.jsx (F81). Area: documents.
// Every top-level declaration here is exported for the other app modules.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, Download, ExternalLink, FileText, Trash2, Upload } from "lucide-react";
import { isLoading, useCollection, useDoc } from "../hooks/useCollection";
import { toast } from "../lib/toast";
import { SkelList } from "../components/Skeleton";
import { BTN_PRIMARY, BTN_SECONDARY, INPUT, Sheet } from "./shared";


/* ─── HOME: team documents + e-sign (coach uploads, everyone signs) ─── */
// File types a coach can attach as a team document. Both MIME types and
// extensions are listed so every browser / OS file picker recognizes them.
export const DOC_ACCEPT = [
  "application/pdf", "image/*", "text/plain", ".txt", ".rtf", ".csv",
  ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx",
  ".pages", ".key", ".numbers", ".odt", ".odp", ".ods",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
].join(",");

// Short type badge (PDF / DOC / PPT / XLS / IMG …) derived from a document's
// filename or MIME type.
export const docTypeLabel = (d) => {
  const src = (d.name || d.path || d.title || "").toLowerCase();
  const ext = (src.match(/\.([a-z0-9]+)(?:\?|$)/) || [])[1] || "";
  const ft = (d.fileType || "").toLowerCase();
  const byExt = {
    pdf: "PDF", doc: "DOC", docx: "DOC", rtf: "DOC", txt: "TXT", odt: "DOC", pages: "DOC",
    ppt: "PPT", pptx: "PPT", key: "KEY", odp: "PPT",
    xls: "XLS", xlsx: "XLS", csv: "CSV", numbers: "XLS", ods: "XLS",
    jpg: "IMG", jpeg: "IMG", png: "IMG", gif: "IMG", webp: "IMG", heic: "IMG", heif: "IMG", svg: "IMG",
  };
  if (byExt[ext]) return byExt[ext];
  if (ft.includes("pdf")) return "PDF";
  if (ft.startsWith("image/")) return "IMG";
  if (ft.includes("word")) return "DOC";
  if (ft.includes("presentation") || ft.includes("powerpoint")) return "PPT";
  if (ft.includes("sheet") || ft.includes("excel")) return "XLS";
  return "FILE";
};

// Folder labels for the Coach Tools documents view (grouped by file type).
export const DOC_FOLDER_LABELS = {
  PDF: "PDFs", DOC: "Word docs", PPT: "Slides", XLS: "Spreadsheets",
  IMG: "Images", TXT: "Text files", CSV: "Data files", KEY: "Keynotes", FILE: "Other files",
};
export const DOC_FOLDER_ORDER = ["PDF", "DOC", "PPT", "XLS", "IMG", "TXT", "CSV", "KEY", "FILE"];

// Upload card shared by the Home documents section and the Coach Tools
// Documents page (same upload flow either way).
export const DocumentUploadCard = ({ onUpload }) => {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const fileRef = useRef(null);
  const doUpload = async () => {
    if (!pendingFile) return;
    setBusy(true);
    try { await onUpload({ title, file: pendingFile }); setTitle(""); setPendingFile(null); }
    catch (e) { toast("Couldn't upload — " + (e.message || "check Storage rules.")); }
    finally { setBusy(false); }
  };
  return (
    <div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-2 mb-4">
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Document title (e.g. Code of Conduct)" aria-label="Document title" className={INPUT} />
      <input ref={fileRef} type="file" accept={DOC_ACCEPT} className="hidden" onChange={(e) => { setPendingFile(e.target.files?.[0] || null); e.target.value = ""; }} />
      <div className="flex gap-2">
        <button onClick={() => fileRef.current?.click()} className={`${BTN_SECONDARY} flex-1 min-w-0 !justify-start border-dashed border-line-strong`}><span className={`truncate ${pendingFile ? "text-white" : "text-zinc-400 font-medium"}`}>{pendingFile ? pendingFile.name : "Choose file (PDF, Word, PowerPoint, Excel, image…)"}</span></button>
        <button onClick={doUpload} disabled={!pendingFile || busy} className={`${BTN_PRIMARY} flex-shrink-0 disabled:opacity-40`}><Upload className="w-4 h-4" /> {busy ? "Uploading…" : "Upload"}</button>
      </div>
    </div>
  );
};

// One document row — icon + title + signed status, with the coach's
// who-signed view + delete, and the player's sign flow. Carries its own
// expanded state so it works flat (Home) and grouped (Coach Tools folders).
// ─── E-signatures ──────────────────────────────────────────────────────────
// Each signature is its own immutable record: documents/{id}/signatures/{uid}
// (see firestore.rules). It captures the typed legal name, a drawn
// signature, the signer's verified account email, SERVER time, the exact
// consent wording shown, and the SHA-256 of the file that was signed, so a
// signature always proves who agreed to which version, and when. Coaches
// can read (and export) the log but never edit it.
export const SIGN_CONSENT_VERSION = "v1-2026-11-21";
export const signConsentText = (title) =>
  `I have read "${title}". By typing my name and signing below I agree that this is my electronic signature, `
  + "that it is legally binding to the same extent as a handwritten signature, and that I am signing with my own account.";

// SHA-256 of a File/Blob as hex (Web Crypto). "" when unavailable.
export const sha256Hex = async (blob) => {
  try {
    const buf = await blob.arrayBuffer();
    const hash = await crypto.subtle.digest("SHA-256", buf);
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return ""; }
};

// Finger / mouse signature pad. Calls onChange(dataUrl | "") as you draw.
export const SignaturePad = ({ onChange }) => {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const hasInk = useRef(false);
  useEffect(() => {
    const c = canvasRef.current;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    c.width = w * ratio; c.height = h * ratio;
    const ctx = c.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0F172A";
  }, []);
  const pos = (e) => { const r = canvasRef.current.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e) => {
    e.preventDefault();
    canvasRef.current.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const ctx = canvasRef.current.getContext("2d"); const p = pos(e);
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
  };
  const move = (e) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current.getContext("2d"); const p = pos(e);
    ctx.lineTo(p.x, p.y); ctx.stroke(); hasInk.current = true;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (hasInk.current) onChange(canvasRef.current.toDataURL("image/png"));
  };
  const clear = () => {
    const c = canvasRef.current; c.getContext("2d").clearRect(0, 0, c.width, c.height);
    hasInk.current = false; onChange("");
  };
  return (
    <div>
      <canvas ref={canvasRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
        className="w-full h-36 rounded-xl border-2 border-dashed border-zinc-400 bg-zinc-100 touch-none" aria-label="Draw your signature" />
      <div className="flex items-center justify-between mt-1">
        <span className="text-[13px] text-zinc-400">Sign with your finger or mouse</span>
        <button type="button" onClick={clear} className="press min-h-11 px-2 -mr-2 text-[13px] font-semibold text-zinc-300 hover:text-white">Clear signature</button>
      </div>
    </div>
  );
};

export const SignDocumentModal = ({ user, d, onSign, onClose }) => {
  const [typedName, setTypedName] = useState(user.name || "");
  const [drawing, setDrawing] = useState("");
  const [agree, setAgree] = useState(false);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const consent = signConsentText(d.title);
  const ready = typedName.trim().length >= 2 && drawing && agree && !busy;
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      await onSign(d, { typedName: typedName.trim(), drawing, consentText: consent });
      toast("Signed. A copy of your signature record is saved.", "success");
      onClose();
    } catch (e) {
      toast("Couldn't sign — " + (e?.code === "permission-denied" ? "the document may have changed; reload and try again." : (e.message || "try again.")));
      setBusy(false);
    }
  };
  return (
    <Sheet title={`Sign: ${d.title}`} onClose={onClose}>
      <div className="space-y-4">
        <a href={d.url} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)} className={`press flex items-center gap-2 min-h-12 text-sm font-semibold rounded-xl border px-3 ${opened ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-line bg-ink-800 text-brand-text hover:bg-ink-700"}`}>
          {opened ? <Check className="w-[18px] h-[18px]" /> : <FileText className="w-[18px] h-[18px]" />} {opened ? "Opened — read it before signing" : "Open the document to read it"} <ExternalLink className="w-4 h-4 ml-auto" />
        </a>
        <label className="block">
          <span className="text-[13px] font-semibold text-zinc-400">Full legal name</span>
          <input value={typedName} onChange={(e) => setTypedName(e.target.value)} placeholder="First and last name" className={`${INPUT} mt-1`} />
        </label>
        <div>
          <span className="text-[13px] font-semibold text-zinc-400">Signature</span>
          <div className="mt-1"><SignaturePad onChange={setDrawing} /></div>
        </div>
        <label className="flex items-start gap-3 text-[13px] text-zinc-300 leading-relaxed cursor-pointer">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 w-5 h-5 flex-shrink-0 accent-brand-bright" />
          <span>{consent}</span>
        </label>
        <p className="text-xs text-zinc-400 leading-relaxed">Signing as {user.email}. The date and time come from the server, and the record is tied to this exact file — it can't be edited afterwards.</p>
        <button onClick={submit} disabled={!ready} className={`${BTN_PRIMARY} w-full min-h-12 text-[15px] disabled:opacity-40`}>{busy ? "Signing…" : "Agree and sign"}</button>
      </div>
    </Sheet>
  );
};

// CSV of a document's signature log (coach export).
export const downloadSignatureLog = (d, sigs) => {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const when = (ts) => (ts?.toDate ? ts.toDate().toISOString() : (ts || ""));
  const rows = [["Document", "Typed name", "Account email", "Signed at (UTC)", "File SHA-256", "Consent version", "Drawn signature", "Device"]];
  sigs.forEach((s) => rows.push([d.title, s.typedName || s.name, s.email || "", when(s.signedAt || s.ts), s.sha256 || "", s.consentVersion || "legacy (typed name only)", s.drawing ? "yes" : "no", s.userAgent || ""]));
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${(d.title || "document").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "document"}-signatures.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
};

export const DocumentRow = ({ user, d, isAdmin, rosterCount = 0, roster = [], onRemind, onDelete, onSign }) => {
  const [whoOpen, setWhoOpen] = useState(false);
  const [signOpen, setSignOpen] = useState(false);
  // Coach: the signature log (private records). Player: only their own.
  const sigDocs = useCollection(isAdmin ? `documents/${d.id}/signatures` : null);
  const mySig = useDoc(!isAdmin ? `documents/${d.id}/signatures/${user.uid}` : null);
  // Legacy typed-name signatures (before the redesign) still count, unless
  // that person has since signed with the new record.
  const legacy = (d.signatures || []).filter((s) => !sigDocs.some((x) => x.id === s.uid));
  const sigs = [...sigDocs, ...legacy];
  // Players on the team who haven't signed yet (coach view).
  const signedUids = new Set(sigs.map((s) => s.uid || s.id));
  const missing = isAdmin ? roster.filter((p) => !signedUids.has(p.id)) : [];
  const [reminded, setReminded] = useState(false);
  const remind = async () => {
    if (!confirm(`Send a reminder to the ${missing.length} player${missing.length === 1 ? "" : "s"} who haven't signed "${d.title}"?`)) return;
    try { await onRemind(d, missing.map((p) => p.id)); setReminded(true); toast("Reminder sent.", "success"); }
    catch (e) { toast("Couldn't send — " + (e.message || "")); }
  };
  const mine = Boolean(mySig) || (d.signatures || []).some((s) => s.uid === user.uid);
  const fmtWhen = (s) => {
    const t = s.signedAt?.toDate ? s.signedAt.toDate() : (s.ts ? new Date(s.ts) : null);
    return t ? t.toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  };
  return (
    <li className="bg-ink-850 rounded-2xl border border-line overflow-hidden">
      <div className="pl-3 pr-2 py-3 flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl flex flex-col items-center justify-center flex-shrink-0 gap-0.5 bg-ink-800 border border-line"><FileText className="w-4 h-4 text-brand-text" /><span className="text-[9px] font-bold leading-none text-zinc-300">{docTypeLabel(d)}</span></div>
        <a href={d.url} target="_blank" rel="noopener noreferrer" className="flex-1 min-w-0 py-0.5">
          <div className="text-[15px] font-semibold text-white truncate">{d.title}</div>
          <div className={`text-[13px] tabular-nums ${!isAdmin && mine ? "text-emerald-400" : "text-zinc-400"}`}>{isAdmin ? `${sigs.length}${rosterCount ? `/${rosterCount}` : ""} signed` : (mine ? `You signed${mySig ? ` · ${fmtWhen(mySig)}` : ""}` : "Tap to read")}</div>
          {isAdmin && rosterCount > 0 && (
            <div className="mt-1.5 h-1 rounded-full bg-ink-700 overflow-hidden" aria-hidden="true">
              <div className={`h-full rounded-full ${sigs.length >= rosterCount ? "bg-emerald-400" : "bg-brand-bright"}`} style={{ width: `${Math.min(100, Math.round((sigs.length / rosterCount) * 100))}%` }} />
            </div>
          )}
        </a>
        {isAdmin ? (
          <div className="flex items-center gap-1 flex-shrink-0">
            <button onClick={() => setWhoOpen(!whoOpen)} aria-expanded={whoOpen} aria-label={`${whoOpen ? "Hide" : "Show"} who signed ${d.title || "this document"}`} className="press min-h-11 px-2 text-[13px] font-semibold text-brand-text flex items-center gap-0.5">{whoOpen ? "Hide" : "Who signed"}{whoOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</button>
            <button onClick={async () => { if (confirm(`Delete "${d.title}"? Players will no longer see it. Its signature records are kept on file (Firebase console).`)) { try { await onDelete(d.id); } catch (e) { toast("Couldn't delete — " + (e.message || "")); } } }} aria-label={`Delete ${d.title || "document"}`} className="press w-11 h-11 rounded-xl flex items-center justify-center text-zinc-400 hover:text-red-400 hover:bg-ink-800"><Trash2 className="w-[18px] h-[18px]" /></button>
          </div>
        ) : (
          mine
            ? <span className="text-[13px] font-semibold flex items-center gap-1 flex-shrink-0 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 mr-1"><Check className="w-4 h-4" /> Signed</span>
            : <button onClick={() => setSignOpen(true)} className={`${BTN_PRIMARY} flex-shrink-0 mr-1`}>Sign</button>
        )}
      </div>
      {isAdmin && whoOpen && (
        <div className="px-4 pb-3 border-t border-line pt-3 space-y-3 animate-rise-in">
          {roster.length > 0 && (
            <div>
              <div className="flex items-baseline gap-2 mb-1.5">
                <span className={`font-display text-[26px] tabular-nums ${missing.length ? "text-brand-text" : "text-emerald-300"}`}>{missing.length}</span>
                <span className="text-sm font-semibold text-white">Not signed yet</span>
              </div>
              {missing.length === 0 ? <p className="text-[13px] text-emerald-300 font-medium">Everyone on the roster has signed.</p> : (
                <>
                  <ul className="flex flex-wrap gap-1.5">{missing.map((p) => <li key={p.id} className="text-[13px] text-zinc-200 bg-ink-800 border border-line rounded-full px-2.5 py-1">{p.name || p.email || "Player"}</li>)}</ul>
                  {onRemind && <button onClick={remind} disabled={reminded} className={`${BTN_PRIMARY} mt-3 disabled:opacity-50`}>{reminded ? "Reminder sent" : `Remind ${missing.length === 1 ? "them" : `all ${missing.length}`}`}</button>}
                </>
              )}
            </div>
          )}
          <div className={roster.length > 0 ? "pt-3 border-t border-line" : ""}>
            <div className="text-sm font-semibold text-white mb-1.5">Signed <span className="text-zinc-400 tabular-nums">· {sigs.length}</span></div>
            {sigs.length === 0 ? <p className="text-[13px] text-zinc-400">No signatures yet.</p> : (
              <ul className="divide-y divide-line">{sigs.map((s, i) => (
                <li key={s.id || s.uid || i} className="text-[13px] text-zinc-300 flex items-center gap-2.5 py-2">
                  <Check className="w-4 h-4 flex-shrink-0 text-emerald-400" />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold text-white">{s.typedName || s.name}</span>
                    {s.email ? <span className="text-zinc-400"> · {s.email}</span> : null}
                    <span className="block text-xs text-zinc-400">{fmtWhen(s)}{s.consentVersion ? "" : " · legacy (typed name only)"}</span>
                  </span>
                  {s.drawing && <img src={s.drawing} alt={`Signature of ${s.typedName || s.name || "signer"}`} className="h-9 w-24 object-contain bg-zinc-100 rounded-md" />}
                </li>
              ))}</ul>
            )}
          </div>
          {sigs.length > 0 && <button onClick={() => downloadSignatureLog(d, sigs)} className="press min-h-11 text-[13px] font-semibold text-zinc-300 hover:text-white flex items-center gap-1.5"><Download className="w-4 h-4" /> Download signature log (CSV)</button>}
        </div>
      )}
      {!isAdmin && signOpen && !mine && <SignDocumentModal user={user} d={d} onSign={onSign} onClose={() => setSignOpen(false)} />}
    </li>
  );
};

export const DocumentsSection = ({ user, documents = [], isAdmin, rosterCount = 0, roster = [], onRemind, onUpload, onDelete, onSign, defaultCollapsed = false, groupByType = false, hideHeader = false }) => {
  const [open, setOpen] = useState(!defaultCollapsed || hideHeader);
  const [closedFolders, setClosedFolders] = useState({});
  // Folder grouping (Coach Tools view): by file type, in a fixed order.
  const grouped = useMemo(() => {
    const map = {};
    (documents || []).forEach((d) => {
      const k = docTypeLabel(d);
      (map[k] = map[k] || []).push(d);
    });
    return map;
  }, [documents]);
  const folders = DOC_FOLDER_ORDER.filter((k) => grouped[k]?.length);

  return (
    <section>
      {!hideHeader && (
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="w-full min-h-11 flex items-center justify-between mb-3">
          <h3 className="font-display text-[22px] text-white">Team Documents <span className="text-zinc-500 tabular-nums">{documents.length}</span></h3>
          {open ? <ChevronUp className="w-5 h-5 text-zinc-400" /> : <ChevronDown className="w-5 h-5 text-zinc-400" />}
        </button>
      )}
      {!open ? null : (<>
      {isAdmin && <DocumentUploadCard onUpload={onUpload} />}
      {isLoading(documents) ? <SkelList rows={3} avatar={false} /> : documents.length === 0 ? (
        <p className="text-sm text-zinc-400 bg-ink-850 border border-line rounded-2xl px-4 py-6 text-center">{isAdmin ? "No documents yet — upload one for the team to sign." : "No documents to sign right now."}</p>
      ) : groupByType ? (
        <div className="space-y-4">
          {folders.map((k) => (
            <div key={k}>
              <button onClick={() => setClosedFolders((p) => ({ ...p, [k]: !p[k] }))} aria-expanded={!closedFolders[k]} className="press w-full min-h-11 flex items-center justify-between py-1 mb-1">
                <h4 className="text-[15px] font-semibold text-white">{DOC_FOLDER_LABELS[k] || k} <span className="text-zinc-400 font-normal tabular-nums">· {grouped[k].length}</span></h4>
                {closedFolders[k] ? <ChevronDown className="w-5 h-5 text-zinc-400" /> : <ChevronUp className="w-5 h-5 text-zinc-400" />}
              </button>
              {!closedFolders[k] && (
                <ul className="space-y-2">
                  {grouped[k].map((d) => <DocumentRow key={d.id} user={user} d={d} isAdmin={isAdmin} rosterCount={rosterCount} roster={roster} onRemind={onRemind} onDelete={onDelete} onSign={onSign} />)}
                </ul>
              )}
            </div>
          ))}
        </div>
      ) : (
        <ul className="space-y-2">
          {documents.map((d) => <DocumentRow key={d.id} user={user} d={d} isAdmin={isAdmin} rosterCount={rosterCount} roster={roster} onRemind={onRemind} onDelete={onDelete} onSign={onSign} />)}
        </ul>
      )}
      </>)}
    </section>
  );
};
