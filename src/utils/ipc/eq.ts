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
