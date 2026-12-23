// The team's games and taps, with stats recorded before this player joined
// the app (under their sheet name) counted as theirs. Shared by the latest
// game card and the player's Performance tab and profile.
import { useMemo } from "react";
import { where, orderBy } from "firebase/firestore";
import { useCollection, isLoading } from "./useCollection";
import { applyAliases } from "../lib/gameStats";
import { groupByPosition, sheetAliases } from "../data/rosterPositions";

export function useMyGames(user, activeTeamId) {
  const gamesRaw = useCollection(activeTeamId ? "games" : null, where("teamId", "==", activeTeamId), orderBy("date", "desc"));
  const allEventsRaw = useCollection(activeTeamId ? "gameEvents" : null, where("teamId", "==", activeTeamId));
  const uid = user?.uid, uname = user?.name, uemail = user?.email;
  const myAlias = useMemo(() => (uid ? sheetAliases(groupByPosition([{ id: uid, name: uname, email: uemail }], activeTeamId).groups) : {}), [uid, uname, uemail, activeTeamId]);
  const out = useMemo(() => applyAliases(gamesRaw, allEventsRaw, myAlias), [gamesRaw, allEventsRaw, myAlias]);
  return { ...out, loading: isLoading(gamesRaw) || isLoading(allEventsRaw) };
}
