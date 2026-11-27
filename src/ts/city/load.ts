import type { CityData } from '../types';

/** Fetches a city's data. Paths are relative to the site root (`data/<city>/city.json`). */
export async function loadCity(city: string): Promise<CityData> {
  const res = await fetch(`data/${city}/city.json`);
  if (!res.ok) throw new Error(`city.json for ${city}: HTTP ${res.status}`);
  return (await res.json()) as CityData;
}
