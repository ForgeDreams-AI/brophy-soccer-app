// Coach Hub (v2.3) five-tab staff layout. On by default; turn it off for a
// build with VITE_COACH_HUB=0, or on one device with
// localStorage.setItem("coachHub", "off") (then reload).
export const coachHubEnabled = () => {
  if (import.meta.env?.VITE_COACH_HUB === "0") return false;
  try { return localStorage.getItem("coachHub") !== "off"; } catch { return true; }
};
