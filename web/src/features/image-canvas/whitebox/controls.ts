import {
  MathUtils,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
  type Object3D,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'

import { maxDistance, minCameraAngle } from './framing'
import { pickedJoint } from './models'
import {
  transform,
  type Item,
  type Selection,
  type Triple,
  type WhiteScene,
} from './scene'
import { createStage, type Direction } from './stage'

function nested(hit: Object3D, root: Object3D) {
  for (let node: Object3D | null = hit; node; node = node.parent) {
    if (node === root) return true
  }
  return false
}

function readTransform(node: Object3D, selection: Selection): Triple {
  if (selection.mode === 'translate') {
    return node.position.clampScalar(-25, 25).toArray()
  }
  if (selection.mode === 'scale') {
    return node.scale.clampScalar(0.05, 8).toArray()
  }
  const r = node.rotation
  return [r.x, r.y, r.z].map((n) =>
    MathUtils.clamp(MathUtils.radToDeg(n), -180, 180)
  ) as Triple
}

export function createDirector(
  host: HTMLDivElement,
  change: (scene: WhiteScene) => void,
  select: (selection: Selection) => void
) {
  const stage = createStage(host)
  const { camera, canvas, rigs, draw } = stage
  let value: WhiteScene
  let selection: Selection
  const transformControl = new TransformControls(camera, canvas)
  transformControl.setSize(0.67)
  const handles = transformControl.getHelper()
  stage.world.add(handles)
  const ray = new Raycaster()
  const plane = new Plane(new Vector3(0, 1, 0))
  const start = new Vector3()
  const point = new Vector3()
  let drag: { index: number; pointer: number } | null = null
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  function setRay(e: PointerEvent) {
    const box = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new Vector2(
        ((e.clientX - box.left) * 2) / box.width - 1,
        1 - ((e.clientY - box.top) * 2) / box.height
      ),
      camera
    )
  }
  function replace(index: number, item: Item) {
    const objects = [...value.objects]
    objects[index] = item
    change({ ...value, objects })
  }
  // Register before OrbitControls so a body drag never also moves the camera.
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (
        !transformControl.enabled ||
        transformControl.dragging ||
        drag ||
        e.button !== 0 ||
        e.shiftKey ||
        e.ctrlKey ||
        e.metaKey
      ) {
        return
      }
      setRay(e)
      const hit = ray.intersectObject(stage.subjects)[0]
      if (!hit) return
      const index = rigs.findIndex((rig) => nested(hit.object, rig.root))
      if (index < 0) return
      const rig = rigs[index]
      const joint = pickedJoint(rig, hit.object)
      let mode = selection.mode
      if (mode === 'pose' && rig.kind !== 'person') mode = 'translate'
      select({ index, mode, joint })
      if (mode === 'translate') {
        orbit.enabled = false
        plane.setFromNormalAndCoplanarPoint(
          camera.getWorldDirection(point),
          hit.point
        )
        start.copy(hit.point).sub(rig.root.position)
        drag = { index, pointer: e.pointerId }
        canvas.setPointerCapture(e.pointerId)
      }
    },
    options
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (drag?.pointer !== e.pointerId) return
      setRay(e)
      if (!ray.ray.intersectPlane(plane, point)) return
      const position = rigs[drag.index].root.position
      position.copy(point.sub(start)).clampScalar(-25, 25)
      draw()
    },
    options
  )
  function endDrag(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return
    const index = drag.index
    drag = null
    orbit.enabled = true
    replace(index, {
      ...value.objects[index],
      position: rigs[index].root.position.toArray(),
    })
  }
  canvas.addEventListener('pointerup', endDrag, options)
  canvas.addEventListener('lostpointercapture', endDrag, options)
  const orbit = new OrbitControls(camera, canvas)
  orbit.minDistance = 0.25
  orbit.maxDistance = maxDistance
  orbit.maxTargetRadius = 50
  orbit.minPolarAngle = minCameraAngle
  orbit.maxPolarAngle = Math.PI / 2 - minCameraAngle
  orbit.addEventListener('change', draw)
  function saveCamera() {
    const target = orbit.target.toArray()
    const position = camera.position.toArray()
    const previous = value.camera
    if (
      previous.fov === camera.fov &&
      position.every(
        (v, i) =>
          Math.abs(v - previous.position[i]) < 1e-6 &&
          Math.abs(target[i] - previous.target[i]) < 1e-6
      )
    ) {
      return
    }
    change({ ...value, camera: { target, position, fov: camera.fov } })
  }
  orbit.addEventListener('end', saveCamera)
  transformControl.addEventListener('change', draw)
  transformControl.addEventListener('dragging-changed', (e) => {
    orbit.enabled = !e.value
  })
  transformControl.addEventListener('mouseUp', () => {
    const node = transformControl.object
    const item = value.objects[selection.index]
    if (!node || !item) return
    replace(
      selection.index,
      transform(item, selection, readTransform(node, selection))
    )
  })

  return {
    ground: stage.ground,
    update(
      scene: WhiteScene,
      current: Selection,
      showGrid: boolean,
      preview: boolean
    ) {
      if (value?.camera !== scene.camera) {
        camera.position.fromArray(scene.camera.position)
        orbit.target.fromArray(scene.camera.target)
        orbit.update()
      }
      value = scene
      selection = current
      stage.update(scene)
      stage.grid.visible = showGrid && !preview
      const rig = rigs[selection.index]
      transformControl.enabled = !preview
      if (preview || !rig) return transformControl.detach()
      const pose = selection.mode === 'pose'
      transformControl.setMode(
        selection.mode === 'pose' ? 'rotate' : selection.mode
      )
      transformControl.setSpace(pose ? 'local' : 'world')
      transformControl.attach(
        pose ? (rig.pivots.get(selection.joint) ?? rig.root) : rig.root
      )
    },
    fit(direction: Direction, selected = false) {
      stage.fit(direction, orbit.target, selected ? selection.index : undefined)
      orbit.update()
      saveCamera()
    },
    render() {
      const visible = handles.visible
      handles.visible = false
      try {
        return stage.render()
      } finally {
        handles.visible = visible
        draw()
      }
    },
    renderAnimation(scene: WhiteScene) {
      return stage.renderAnimation(scene)
    },
    dispose() {
      listeners.abort()
      orbit.dispose()
      transformControl.dispose()
      stage.dispose()
    },
  }
}
