import { expect, test } from 'vitest';
import { vehicleInAddress } from './choice';

test('the address may say the vehicle, if it is one', () => {
  expect(vehicleInAddress(new URLSearchParams('vehicle=car'))).toBe('car');
  expect(vehicleInAddress(new URLSearchParams('vehicle=motorcycle'))).toBe('motorcycle');
  expect(vehicleInAddress(new URLSearchParams(''))).toBeNull();
  expect(vehicleInAddress(new URLSearchParams('vehicle=toString'))).toBeNull();
});
