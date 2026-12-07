export const BATTLEFIELD_SAVE_KEYS = {
  arathi: 'ab_run_v1',
  canyon: 'canyon_run_v1',
  frostpass: 'frostpass_run_v1',
  duel: 'duel_run_v1',
};

export function readBattleSave(key) {
  try {
    const save = JSON.parse(globalThis.localStorage.getItem(key));
    return save && Number.isFinite(save.wave) && save.wave >= 1 ? save : null;
  } catch {
    return null;
  }
}
