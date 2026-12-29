import { type VehicleName, VEHICLES } from '../config';

const KEY = 'chill-night-drive.vehicle';

const known = (name: string | null): VehicleName | null => (name !== null && Object.prototype.hasOwnProperty.call(VEHICLES, name) ? (name as VehicleName) : null);

/** The vehicle to start in: the one in the address (`?vehicle=motorcycle`), else the last one driven, else the car. */
export function startingVehicle(params: URLSearchParams, storage: () => Pick<Storage, 'getItem'> = () => localStorage): VehicleName {
  let last: string | null = null;
  try {
    last = storage().getItem(KEY);
  } catch {
    // no storage (a private window, blocked cookies): nothing is remembered
  }
  return known(params.get('vehicle')) ?? known(last) ?? 'car';
}

/** Remembers the vehicle for the next visit, if the browser lets it. */
export function rememberVehicle(name: VehicleName, storage: () => Pick<Storage, 'setItem'> = () => localStorage) {
  try {
    storage().setItem(KEY, name);
  } catch {
    // as above
  }
}
