import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector2,
  type Object3D,
} from 'three'

import { neutral, type Item, type Joint, type Triple } from './scene'

type Rig = {
  root: Group
  pivots: Map<Joint, Group>
  kind: Item['kind']
}

// Each profile traces the radius of a cross-section from its base to its top.
function form(profile: number[][]) {
  return new LatheGeometry(
    profile.map(([y, radius]) => new Vector2(radius, y)),
    28
  )
}

// Per-editor shared geometry. Disposing a stage releases all figures together.
export function createModels() {
  const white = new MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.76 })
  const hinge = new MeshStandardMaterial({ color: 0xd4d5d6, roughness: 0.85 })
  const shapes = {
    sphere: new SphereGeometry(0.5, 32, 20),
    box: new BoxGeometry(1, 1, 1),
    cylinder: new CylinderGeometry(0.5, 0.5, 1, 48),
    cone: new ConeGeometry(0.5, 1, 48),
    head: form([
      [0, 0],
      [0.012, 0.047],
      [0.046, 0.071],
      [0.115, 0.094],
      [0.16, 0.095],
      [0.19, 0.088],
      [0.215, 0.067],
      [0.231, 0.04],
      [0.237, 0],
    ]),
    chest: form([
      [0.02, 0],
      [0.025, 0.107],
      [0.046, 0.112],
      [0.104, 0.131],
      [0.193, 0.176],
      [0.239, 0.186],
      [0.274, 0.185],
      [0.302, 0.156],
      [0.34, 0.066],
      [0.34, 0],
    ]),
    upperArm: form([
      [-0.31, 0],
      [-0.292, 0.041],
      [-0.195, 0.052],
      [-0.105, 0.058],
      [-0.058, 0.066],
      [0, 0.059],
      [0.028, 0.04],
      [0.038, 0],
    ]),
    lowerArm: form([
      [-0.264, 0],
      [-0.252, 0.03],
      [-0.186, 0.034],
      [-0.097, 0.049],
      [-0.055, 0.051],
      [-0.018, 0.04],
      [0, 0],
    ]),
    thigh: form([
      [-0.43, 0],
      [-0.414, 0.062],
      [-0.31, 0.07],
      [-0.18, 0.09],
      [-0.1, 0.094],
      [-0.026, 0.092],
      [0.024, 0.074],
      [0.049, 0],
    ]),
    shin: form([
      [-0.43, 0],
      [-0.412, 0.037],
      [-0.33, 0.04],
      [-0.216, 0.059],
      [-0.148, 0.069],
      [-0.09, 0.067],
      [-0.025, 0.06],
      [0, 0],
    ]),
  }

  function part(
    parent: Group,
    shape: keyof typeof shapes,
    position: Triple,
    scale: Triple,
    joint = false
  ) {
    const mesh = new Mesh(shapes[shape], joint ? hinge : white)
    mesh.position.set(...position)
    mesh.scale.set(...scale)
    mesh.castShadow = true
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  function build(kind: Item['kind']): Rig {
    const root = new Group()
    const pivots = new Map<Joint, Group>()
    const rig = { root, pivots, kind }
    const unit: Triple = [1, 1, 1]
    if (kind !== 'person') {
      part(root, kind, neutral, unit)
      return rig
    }
    function pivot(
      parent: Group,
      name: Joint,
      position: Triple,
      radius: number
    ) {
      const group = new Group()
      group.position.set(...position)
      parent.add(group)
      pivots.set(name, group)
      const d = radius * 2
      part(group, 'sphere', neutral, [d, d, d], true)
      return group
    }
    part(root, 'sphere', [0, 0.045, 0], [0.36, 0.25, 0.245])
    const torso = pivot(root, 'torso', [0, 0.142, 0], 0.103)
    part(torso, 'chest', neutral, [1, 1, 0.693])
    part(torso, 'cylinder', [0, 0.362, 0], [0.112, 0.091, 0.115])
    const head = pivot(torso, 'head', [0, 0.401, 0], 0.051)
    part(head, 'head', [0, -0.011, 0.013], [1, 1, 1.129])
    part(head, 'sphere', [0, 0.072, 0.104], [0.024, 0.039, 0.032])
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? 1 : -1
      part(head, 'sphere', [sign * 0.092, 0.093, 0], [0.02, 0.047, 0.032])
      const shoulder = pivot(
        torso,
        `${side}Shoulder`,
        [0.202 * sign, 0.27, 0],
        0.073
      )
      part(shoulder, 'upperArm', neutral, unit)
      const elbow = pivot(shoulder, `${side}Elbow`, [0, -0.311, 0], 0.045)
      part(elbow, 'lowerArm', neutral, unit)
      const wrist = pivot(elbow, `${side}Wrist`, [0, -0.264, 0], 0.03)
      part(wrist, 'sphere', [0, -0.078, 0.005], [0.054, 0.169, 0.086])
      part(
        wrist,
        'sphere',
        [-0.013 * sign, -0.059, 0.043],
        [0.027, 0.084, 0.031]
      ).rotation.x = -0.28
      const hip = pivot(root, `${side}Hip`, [0.098 * sign, 0, 0], 0.089)
      part(hip, 'thigh', neutral, [1, 1, 1.12])
      const knee = pivot(hip, `${side}Knee`, [0, -0.43, 0], 0.066)
      part(knee, 'shin', neutral, [1, 1, 1.09])
      const ankle = pivot(knee, `${side}Ankle`, [0, -0.43, 0], 0.044)
      part(ankle, 'sphere', [0, -0.052, 0.067], [0.117, 0.096, 0.257])
      part(
        ankle,
        'sphere',
        [0, -0.022, 0.024],
        [0.106, 0.109, 0.149]
      ).rotation.x = 0.32
    }
    return rig
  }

  return {
    build,
    dispose() {
      for (const geometry of Object.values(shapes)) geometry.dispose()
      white.dispose()
      hinge.dispose()
    },
  }
}

function rotate(target: Group, angles: Triple) {
  target.rotation.set(
    MathUtils.degToRad(angles[0]),
    MathUtils.degToRad(angles[1]),
    MathUtils.degToRad(angles[2])
  )
}

export function applyItem(rig: Rig, item: Item) {
  rig.root.position.set(...item.position)
  rig.root.scale.set(...item.scale)
  rotate(rig.root, item.rotation)
  for (const [joint, pivot] of rig.pivots) {
    rotate(pivot, item.pose[joint] ?? neutral)
  }
}

export function pickedJoint(rig: Rig, hit: Object3D | null): Joint {
  for (
    let parent = hit;
    parent && parent !== rig.root;
    parent = parent.parent
  ) {
    for (const [joint, pivot] of rig.pivots) if (pivot === parent) return joint
  }
  return 'torso'
}
