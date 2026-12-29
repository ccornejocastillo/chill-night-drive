import { expect, test } from 'vitest';
import { rememberVehicle, startingVehicle } from './choice';

const store = (value: string | null) => () => ({ getItem: () => value });
const blocked = () => {
  throw new Error('blocked');
};

test('the address decides, then the last vehicle, then the car', () => {
  expect(startingVehicle(new URLSearchParams(''), store(null))).toBe('car');
  expect(startingVehicle(new URLSearchParams(''), store('motorcycle'))).toBe('motorcycle');
  expect(startingVehicle(new URLSearchParams('vehicle=car'), store('motorcycle'))).toBe('car');
});

test('a name it does not know, or a browser with no storage, is the car', () => {
  expect(startingVehicle(new URLSearchParams('vehicle=toString'), store('boat'))).toBe('car');
  expect(startingVehicle(new URLSearchParams(''), blocked)).toBe('car');
  expect(() => rememberVehicle('motorcycle', blocked)).not.toThrow();
});
