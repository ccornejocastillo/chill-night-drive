import { type VehicleName, VEHICLES } from '../config';

/** The vehicle the question at the start points at first. */
export const FIRST_CHOICE: VehicleName = 'motorcycle';

/** The vehicle the address asks for (`?vehicle=car`), if it is one: then the player is not asked. */
export function vehicleInAddress(params: URLSearchParams): VehicleName | null {
  const name = params.get('vehicle');
  // own keys only: `in` would also accept names inherited from Object, like toString
  return name !== null && Object.prototype.hasOwnProperty.call(VEHICLES, name) ? (name as VehicleName) : null;
}
