import { MathUtils, Vector3, type Box3, type PerspectiveCamera } from 'three'

export type Direction = 'front' | 'side' | 'top' | 'fit'
export const maxDistance = 145
export const minCameraAngle = 0.01

// Preserve the shot direction while fitting all eight bounds corners to the
// actual output aspect. Use the same polar limits as the interactive orbit.
export function frameCamera(
  camera: PerspectiveCamera,
  target: Vector3,
  bounds: Box3,
  view: Direction
) {
  if (bounds.isEmpty()) return
  const offset = camera.position.clone().sub(target)
  if (view === 'front' || offset.lengthSq() < 1e-8) offset.set(0, 0.03, 1)
  if (view === 'side') offset.set(1, 0.03, 0)
  if (view === 'top') offset.set(0, 1, 0.01)
  const limit = Math.tan(minCameraAngle)
  if (offset.x === 0 && offset.z === 0) offset.z = Math.abs(offset.y) * limit
  const horizontal = Math.hypot(offset.x, offset.z)
  offset.y = MathUtils.clamp(offset.y, horizontal * limit, horizontal / limit)
  offset.normalize()
  bounds.getCenter(target)
  camera.position.copy(target).add(offset)
  camera.lookAt(target)
  const inverse = camera.quaternion.clone().invert()
  const tan = Math.tan(MathUtils.degToRad(camera.fov / 2))
  let distance = 0.25
  let requiredTan = 0
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const p = new Vector3(x, y, z).sub(target).applyQuaternion(inverse)
        const extent =
          1.16 * Math.max(Math.abs(p.y), Math.abs(p.x) / camera.aspect)
        distance = Math.max(distance, p.z + extent / tan)
        requiredTan = Math.max(requiredTan, extent / (maxDistance - p.z))
      }
    }
  }
  // Widen the lens only when the distance limit would otherwise crop a very
  // wide layout, most often when converting a horizontal shot to portrait.
  if (distance > maxDistance) {
    camera.fov = Math.min(85, MathUtils.radToDeg(2 * Math.atan(requiredTan)))
    camera.updateProjectionMatrix()
  }
  camera.position
    .copy(target)
    .addScaledVector(offset, Math.min(maxDistance, distance))
}
