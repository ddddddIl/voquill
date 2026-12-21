import { listify } from "@voquill/utilities";
import { getMemberRepo } from "../repos";
import { getAppState, produceAppState } from "../store";
import { registerMembers } from "../utils/app.utils";
import { getIsPureModeActive } from "../utils/pure-mode.utils";

export async function refreshMember(): Promise<void> {
  if (getIsPureModeActive()) {
    return;
  }

  const state = getAppState();
  const userId = state.auth?.uid;
  if (!userId) {
    return;
  }

  try {
    const member = await getMemberRepo().getMyMember();
    produceAppState((draft) => {
      registerMembers(draft, listify(member));
    });
  } catch {
    // No-op on failure
  }
}
