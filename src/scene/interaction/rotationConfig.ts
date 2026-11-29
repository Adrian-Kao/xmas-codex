export type RotationProfileName = 'legacy' | 'antigravity' | 'responsive';
export interface RotationProfile {
  name: RotationProfileName;
  radiansPerPixel: number;
  dragDamping: number;
  releaseDamping: number;
  minSampleSeconds: number;
  inertia: 'velocity-decay' | 'target-impulse';
  velocityDecay: number;
  maxVelocity: number;
  impulseFactor: number;
  maxImpulse: number;
  minReleaseVelocity: number;
  velocitySmoothingSeconds: number;
}

export const rotationProfiles: Record<RotationProfileName, RotationProfile> = {
  legacy: { name: 'legacy', radiansPerPixel: .008, dragDamping: 15, releaseDamping: 15, minSampleSeconds: .016, inertia: 'velocity-decay', velocityDecay: 7, maxVelocity: 3, impulseFactor: 0, maxImpulse: 0, minReleaseVelocity: 0, velocitySmoothingSeconds: 0 },
  antigravity: { name: 'antigravity', radiansPerPixel: .0082, dragDamping: 11, releaseDamping: 11, minSampleSeconds: .004, inertia: 'target-impulse', velocityDecay: 0, maxVelocity: Infinity, impulseFactor: .18, maxImpulse: 1.05, minReleaseVelocity: .25, velocitySmoothingSeconds: 0 },
  responsive: { name: 'responsive', radiansPerPixel: .0082, dragDamping: 30, releaseDamping: 11, minSampleSeconds: .004, inertia: 'target-impulse', velocityDecay: 0, maxVelocity: 12, impulseFactor: .18, maxImpulse: 1.05, minReleaseVelocity: .25, velocitySmoothingSeconds: .035 },
};

export function getRotationProfile(search: string): RotationProfile {
  const name = new URLSearchParams(search).get('rotation');
  return rotationProfiles[name === 'legacy' || name === 'antigravity' ? name : 'responsive'];
}
