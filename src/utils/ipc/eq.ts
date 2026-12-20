import { invoke } from '@tauri-apps/api/core';

export async function eqGetBands(): Promise<number[]> {
  return invoke('eq_get_bands');
}

export async function eqSetBand(band: number, gainDb: number): Promise<void> {
  return invoke('eq_set_band', { band, gainDb });
}

export async function eqGetPreamp(): Promise<number> {
  return invoke('eq_get_preamp');
}

export async function eqSetPreamp(gainDb: number): Promise<void> {
  return invoke('eq_set_preamp', { gainDb });
}

export async function eqReset(): Promise<void> {
  return invoke('eq_reset');
}

// ――― EQ user profiles (阶段 4.1, persisted to eq_profiles.json) ―――

export interface EqProfile {
  name: string;
  bands: number[];
  preamp: number;
}

/** Save the current live EQ state as a named profile (upsert by name). */
export async function eqSaveProfile(name: string): Promise<void> {
  return invoke('eq_save_profile', { name });
}

/** List user-saved EQ profiles. */
export async function eqListProfiles(): Promise<EqProfile[]> {
  return invoke('eq_list_profiles');
}

/** Apply a saved profile to the live EQ. */
export async function eqLoadProfile(name: string): Promise<void> {
  return invoke('eq_load_profile', { name });
}

/** Delete a saved profile by name. */
export async function eqDeleteProfile(name: string): Promise<void> {
  return invoke('eq_delete_profile', { name });
}
