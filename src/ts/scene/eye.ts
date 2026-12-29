import { CAMERA } from '../config';

/**
 * The height of the camera over the road under it, meters: the driver's in the car, higher on the
 * motorcycle and lower as it leans. A uniform shared by what works out the road's height from the
 * camera's (the rain, the reflections on wet asphalt).
 */
export const eye = { value: CAMERA.eyeHeight };
