import { recommendAngle } from './metrics-optimizer';

export async function selectAngle(input: { brandId: string; platform: string; rotationIndex?: number }) {
  return recommendAngle(input.brandId, input.platform, input.rotationIndex || 0);
}
